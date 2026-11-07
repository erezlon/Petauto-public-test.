package com.erezlon.muse.autocorrect

import kotlin.math.ln
import kotlin.math.max

/** How eagerly the autocorrect replaces what was typed. */
enum class Aggressiveness { CONSERVATIVE, BALANCED, EAGER }

data class Candidate(
    val word: String,
    val score: Double,
    val distance: Double,
    /** True when the word is a completion of what was typed, not a correction of it. */
    val completion: Boolean = false,
)

/**
 * Finds corrections, completions and next-word predictions by combining the
 * built-in dictionary with what the [PersonalModel] has learned. Scores are
 * log-probabilities: a common word, a cheap edit and a word this user types
 * after this previous word all push a candidate up.
 */
class Corrector(
    private val lexicon: Lexicon,
    private val personal: PersonalModel,
    var aggressiveness: Aggressiveness = Aggressiveness.BALANCED,
) {
    /** A word the app will not try to correct. */
    fun isKnown(word: String): Boolean {
        val w = word.lowercase()
        if (w.isEmpty()) return true
        if (personal.isKnown(w)) return true
        if (lexicon.contains(w)) return true
        // Possessives and simple plurals of known words.
        if (w.endsWith("'s") && w.length > 2 && isBaseKnown(w.dropLast(2))) return true
        if (w.endsWith("s'") && w.length > 2 && isBaseKnown(w.dropLast(1))) return true
        return false
    }

    private fun isBaseKnown(w: String) = personal.isKnown(w) || lexicon.contains(w)

    /**
     * Corrections for a whole typed word, best first. [prev] is the word before
     * it, used for the learned word-pair bonus.
     */
    fun corrections(typed: String, prev: String?, limit: Int = 3): List<Candidate> {
        val t = typed.lowercase()
        if (t.isEmpty() || t.length > Lexicon.MAX_LENGTH) return emptyList()
        val maxDistance = maxSearchDistance(t.length)
        val maxBits = 2 * kotlin.math.ceil(maxDistance).toInt()
        val mask = Lexicon.letterMask(t)
        val found = ArrayList<Candidate>()
        val seen = HashSet<String>()

        fun consider(w: String) {
            if (w == t || !seen.add(w)) return
            val d = EditDistance.weighted(t, w, maxDistance)
            if (d == Double.MAX_VALUE) return
            found.add(Candidate(w, score(w, prev, typed = t, distance = d), d))
        }

        val spread = if (t.length <= 4) 1 else 2
        for (len in max(1, t.length - spread)..(t.length + spread)) {
            val (words, masks) = lexicon.wordsOfLength(len)
            for (i in words.indices) {
                if (Integer.bitCount(masks[i] xor mask) > maxBits) continue
                consider(words[i])
            }
        }
        for (w in personal.words.keys) if (kotlin.math.abs(w.length - t.length) <= spread) consider(w)
        for (w in personal.never) if (kotlin.math.abs(w.length - t.length) <= spread) consider(w)
        // Corrections the user has accepted before are candidates whatever the distance.
        personal.corrections[t]?.keys?.forEach { w ->
            if (w != t && seen.add(w)) {
                val d = EditDistance.weighted(t, w, 99.0)
                found.add(Candidate(w, score(w, prev, typed = t, distance = d), d))
            }
        }

        found.sortByDescending { it.score }
        return if (found.size > limit) found.subList(0, limit) else found
    }

    /** The correction to apply automatically when the user ends a word, or null to leave it. */
    fun autocorrect(typed: String, prev: String?): String? {
        if (typed == "i") return "I"
        val t = typed.lowercase()
        if (!t.all { it.isLetter() || it == '\'' }) return null
        if (typed.length > 1 && typed.all { it.isUpperCase() }) return null // acronyms, shouting
        if (personal.isNever(t) || personal.typedCount(t) >= PersonalModel.KNOWN_AFTER) return null
        CONTRACTIONS[t]?.let { fix -> if (personal.rejectedCount(t, fix) == 0) return matchCase(typed, fix) }
        if (t.length < 3) return null

        val knownRank = lexicon.rankOf(t)
        val candidates = corrections(t, prev, 2)
        val best = candidates.firstOrNull() ?: return null
        if (personal.rejectedCount(t, best.word) > 0) return null
        val learned = personal.acceptedCount(t, best.word)

        if (knownRank >= 0 || personal.typedCount(t) > 0) {
            // A real but rare word that is one slip away from a very common one
            // ("untill", "teh") is still most likely a typo; a learned correction counts too.
            if (learned > 0) return matchCase(typed, best.word)
            if (knownRank < RARE_RANK) return null
            val bestRank = lexicon.rankOf(best.word)
            if (bestRank < 0 || bestRank > knownRank / RARE_RATIO) return null
            if (best.distance > EditDistance.TRANSPOSE) return null
            return matchCase(typed, best.word)
        }

        val limits = autoLimits(t.length)
        if (best.distance > limits.first && learned == 0) return null
        val bestRank = lexicon.rankOf(best.word)
        val trusted = bestRank in 0 until MAX_RANK_FOR_AUTO || personal.isKnown(best.word) || learned > 0
        if (!trusted) return null
        val second = candidates.getOrNull(1)
        if (second != null && best.score - second.score < limits.second && learned == 0) return null
        return matchCase(typed, best.word)
    }

    /** Longer words that start with what has been typed so far. */
    fun completions(prefix: String, prev: String?, limit: Int = 3): List<Candidate> {
        val p = prefix.lowercase()
        if (p.isEmpty()) return emptyList()
        val found = LinkedHashMap<String, Candidate>()
        for ((w, _) in personal.words) {
            if (w.length > p.length && w.startsWith(p)) found[w] = Candidate(w, score(w, prev, typed = p, distance = 0.0, completion = true), 0.0, true)
        }
        for (w in personal.never) {
            if (w.length > p.length && w.startsWith(p) && w !in found) found[w] = Candidate(w, score(w, prev, typed = p, distance = 0.0, completion = true), 0.0, true)
        }
        if (p.length >= 2) {
            for (w in lexicon.withPrefix(p, 12)) if (w !in found) found[w] = Candidate(w, score(w, prev, typed = p, distance = 0.0, completion = true), 0.0, true)
        }
        return found.values.sortedByDescending { it.score }.take(limit)
    }

    /** Suggestions for the word under the cursor: completions and corrections, best first. */
    fun suggestions(typed: String, prev: String?, limit: Int = 3): List<Candidate> {
        val t = typed.lowercase()
        val all = ArrayList<Candidate>()
        all.addAll(completions(t, prev, limit))
        if (t.length >= 2) {
            val known = isKnown(t)
            for (c in corrections(t, prev, limit)) {
                // For a word that is fine as it is, only offer very close alternatives.
                if (known && c.distance > EditDistance.TRANSPOSE) continue
                if (all.none { it.word == c.word }) all.add(c)
            }
        }
        return all.sortedByDescending { it.score }.take(limit)
    }

    /** Words this user tends to type after [prev]. */
    fun predictions(prev: String?, limit: Int = 3): List<String> {
        if (prev == null) return emptyList()
        val p = prev.lowercase()
        return personal.nextWords(p).entries
            .sortedByDescending { it.value }
            .take(limit)
            .map { it.key }
    }

    /** Shows the word the way it should be written ("i" -> "I"), keeping the typed capitalisation. */
    fun matchCase(typed: String, word: String): String {
        val shown = if (word == "i" || word.startsWith("i'")) "I" + word.substring(1) else word
        return when {
            typed.isEmpty() -> shown
            typed.length > 1 && typed.all { !it.isLetter() || it.isUpperCase() } -> shown.uppercase()
            typed[0].isUpperCase() -> shown.replaceFirstChar { it.uppercase() }
            else -> shown
        }
    }

    private fun score(word: String, prev: String?, typed: String, distance: Double, completion: Boolean = false): Double {
        var s = prior(word)
        val p = prev?.lowercase()
        if (p != null) {
            val c = personal.nextWords(p)[word] ?: 0
            if (c > 0) s += kotlin.math.min(3.0, 1.0 + ln(1.0 + c))
        }
        if (completion) {
            s -= 0.35 * (word.length - typed.length)
        } else {
            val accepted = personal.acceptedCount(typed, word)
            if (accepted > 0) {
                // The user has taught this one: the distance no longer matters.
                s += 2.0 + ln(1.0 + accepted)
            } else {
                s -= DISTANCE_WEIGHT * distance
                if (word.isNotEmpty() && typed.isNotEmpty() && word[0] != typed[0]) s -= FIRST_LETTER_PENALTY
            }
            val rejected = personal.rejectedCount(typed, word)
            if (rejected > 0) s -= 3.0 * rejected
        }
        return s
    }

    /** How likely the word is on its own: dictionary rank, lifted by how often this user types it. */
    private fun prior(word: String): Double {
        val rank = lexicon.rankOf(word)
        var s = if (rank >= 0) -ln(rank + 10.0) else -12.0
        val typed = personal.typedCount(word)
        if (typed > 0) s = max(s, -ln(300.0) + ln(1.0 + typed))
        if (personal.isNever(word)) s = max(s, -ln(300.0))
        return s
    }

    private fun maxSearchDistance(length: Int): Double = when {
        length <= 2 -> 0.7
        length <= 4 -> 1.2
        else -> 2.0
    }

    /** (max edit distance, min score margin over the runner-up) for auto-applying. */
    private fun autoLimits(length: Int): Pair<Double, Double> {
        val short = length <= 4
        return when (aggressiveness) {
            Aggressiveness.CONSERVATIVE -> (if (short) 0.7 else 1.0) to 1.5
            Aggressiveness.BALANCED -> (if (short) 1.0 else 1.5) to 0.7
            Aggressiveness.EAGER -> (if (short) 1.2 else 2.0) to 0.3
        }
    }

    companion object {
        /** Missing apostrophes, fixed outright: these spellings are never wanted. */
        val CONTRACTIONS: Map<String, String> = mapOf(
            "im" to "i'm", "ive" to "i've", "dont" to "don't", "cant" to "can't", "wont" to "won't",
            "didnt" to "didn't", "isnt" to "isn't", "doesnt" to "doesn't", "wasnt" to "wasn't", "arent" to "aren't",
            "werent" to "weren't", "hasnt" to "hasn't", "havent" to "haven't", "hadnt" to "hadn't",
            "couldnt" to "couldn't", "wouldnt" to "wouldn't", "shouldnt" to "shouldn't", "youre" to "you're",
            "theyre" to "they're", "theyve" to "they've", "youve" to "you've", "weve" to "we've",
            "thats" to "that's", "whats" to "what's", "theres" to "there's", "heres" to "here's",
        )
        const val DISTANCE_WEIGHT = 5.0
        const val FIRST_LETTER_PENALTY = 1.0
        /** Replacements must be at least this common, unless the user taught them. */
        const val MAX_RANK_FOR_AUTO = 30_000
        /** Dictionary words rarer than this may still be corrected to a much more common neighbour. */
        const val RARE_RANK = 20_000
        const val RARE_RATIO = 100
    }
}
