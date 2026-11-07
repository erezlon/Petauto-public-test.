package com.erezlon.muse.autocorrect

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * Everything the autocorrect has learned from this user: the words they type,
 * which word tends to follow which, the corrections they accepted, and the
 * ones they undid. Nothing here leaves the phone.
 */
class PersonalModel {
    /** word -> how many times the user typed it and left it. */
    val words = HashMap<String, Int>()
    /** previous word -> next word -> count. */
    val bigrams = HashMap<String, HashMap<String, Int>>()
    /** typed word -> replacement -> how many times the user accepted it. */
    val corrections = HashMap<String, HashMap<String, Int>>()
    /** typed word -> replacement -> how many times the user undid it. */
    val rejections = HashMap<String, HashMap<String, Int>>()
    /** Words the user never wants touched (added by hand, or undone twice). */
    val never = HashSet<String>()

    @Volatile var dirty = false
        private set

    fun recordTyped(word: String, prev: String?) {
        if (!isLearnable(word)) return
        words[word] = (words[word] ?: 0) + 1
        if (prev != null && isLearnable(prev)) {
            val next = bigrams.getOrPut(prev) { HashMap() }
            next[word] = (next[word] ?: 0) + 1
        }
        dirty = true
    }

    fun recordAccepted(typed: String, replacement: String) {
        if (typed == replacement) return
        val m = corrections.getOrPut(typed) { HashMap() }
        m[replacement] = (m[replacement] ?: 0) + 1
        dirty = true
    }

    /** The user undid a correction: forget that it was accepted and remember the refusal. */
    fun recordRejected(typed: String, replacement: String) {
        corrections[typed]?.let { m ->
            val c = (m[replacement] ?: 0) - 1
            if (c <= 0) m.remove(replacement) else m[replacement] = c
            if (m.isEmpty()) corrections.remove(typed)
        }
        val m = rejections.getOrPut(typed) { HashMap() }
        val count = (m[replacement] ?: 0) + 1
        m[replacement] = count
        if (count >= REJECTIONS_TO_KEEP_WORD) never.add(typed)
        // Undoing also means the typed word was wanted.
        words[typed] = (words[typed] ?: 0) + 1
        dirty = true
    }

    fun addWord(word: String) {
        if (word.isBlank()) return
        never.add(word)
        dirty = true
    }

    fun removeWord(word: String) {
        never.remove(word)
        words.remove(word)
        bigrams.remove(word)
        bigrams.values.forEach { it.remove(word) }
        dirty = true
    }

    fun forgetCorrection(typed: String) {
        corrections.remove(typed)
        rejections.remove(typed)
        dirty = true
    }

    fun clear() {
        words.clear(); bigrams.clear(); corrections.clear(); rejections.clear(); never.clear()
        dirty = true
    }

    fun typedCount(word: String): Int = words[word] ?: 0
    fun isNever(word: String): Boolean = never.contains(word)
    fun acceptedCount(typed: String, replacement: String): Int = corrections[typed]?.get(replacement) ?: 0
    fun rejectedCount(typed: String, replacement: String): Int = rejections[typed]?.get(replacement) ?: 0
    fun nextWords(prev: String): Map<String, Int> = bigrams[prev] ?: emptyMap()

    /** Known to this user: added by hand, or typed often enough to trust. */
    fun isKnown(word: String): Boolean = never.contains(word) || typedCount(word) >= KNOWN_AFTER

    fun markSaved() { dirty = false }

    fun toJson(): String = json.encodeToString(Data.serializer(), Data(
        words = words,
        bigrams = bigrams,
        corrections = corrections,
        rejections = rejections,
        never = never.toList(),
    ))

    @Serializable
    private data class Data(
        val words: Map<String, Int> = emptyMap(),
        val bigrams: Map<String, Map<String, Int>> = emptyMap(),
        val corrections: Map<String, Map<String, Int>> = emptyMap(),
        val rejections: Map<String, Map<String, Int>> = emptyMap(),
        val never: List<String> = emptyList(),
    )

    companion object {
        /** Typed this many times, a word is treated as part of the user's vocabulary. */
        const val KNOWN_AFTER = 2
        const val REJECTIONS_TO_KEEP_WORD = 2
        private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

        fun fromJson(text: String): PersonalModel {
            val m = PersonalModel()
            if (text.isBlank()) return m
            val d = json.decodeFromString(Data.serializer(), text)
            m.words.putAll(d.words)
            d.bigrams.forEach { (k, v) -> m.bigrams[k] = HashMap(v) }
            d.corrections.forEach { (k, v) -> m.corrections[k] = HashMap(v) }
            d.rejections.forEach { (k, v) -> m.rejections[k] = HashMap(v) }
            m.never.addAll(d.never)
            return m
        }

        fun isLearnable(word: String): Boolean {
            if (word.length < 2 && word != "a" && word != "i") return false
            if (word.length > Lexicon.MAX_LENGTH) return false
            return word.all { it.isLetter() || it == '\'' }
        }
    }
}
