package com.erezlon.muse.autocorrect

/** The autocorrect settings the user can change. */
data class AutocorrectSettings(
    val enabled: Boolean = true,
    /** Replace words automatically when a space or punctuation is typed; off means suggestions only. */
    val autoApply: Boolean = true,
    val learn: Boolean = true,
    val aggressiveness: Aggressiveness = Aggressiveness.BALANCED,
)

/** A correction the engine just applied, kept so one backspace can undo it. */
data class AppliedCorrection(
    val start: Int,
    val original: String,
    val replacement: String,
) {
    val end: Int get() = start + replacement.length
}

/** The text and cursor after the engine changed something. */
data class EngineResult(val text: String, val cursor: Int, val applied: AppliedCorrection?, val reverted: AppliedCorrection?)

enum class StripMode { NONE, COMPLETE, PREDICT }

/** What the suggestion strip above the keyboard should show. */
data class StripState(
    val mode: StripMode = StripMode.NONE,
    val items: List<String> = emptyList(),
    /** The partial word the suggestions would replace (COMPLETE mode). */
    val prefix: String = "",
    val prefixStart: Int = 0,
    val pending: AppliedCorrection? = null,
) {
    companion object { val EMPTY = StripState() }
}

/**
 * Watches edits to a text field and decides when to correct, when to undo,
 * what to suggest and what to learn. It works on plain text and a cursor so
 * it can be tested without Android.
 */
class AutocorrectEngine(
    val corrector: Corrector,
    val personal: PersonalModel,
    @Volatile var settings: AutocorrectSettings = AutocorrectSettings(),
) {
    var pending: AppliedCorrection? = null
        private set

    /** Called with every change; returns a replacement text and cursor, or null to keep the edit as it is. */
    fun onEdit(oldText: String, newText: String, newCursor: Int): EngineResult? {
        if (oldText == newText) return null
        corrector.aggressiveness = settings.aggressiveness
        var p = 0
        val minLen = minOf(oldText.length, newText.length)
        while (p < minLen && oldText[p] == newText[p]) p++
        var s = 0
        while (s < minLen - p && oldText[oldText.length - 1 - s] == newText[newText.length - 1 - s]) s++
        val inserted = newText.substring(p, newText.length - s)
        val removed = oldText.substring(p, oldText.length - s)
        val wasPending = pending
        // The undo offer stays while the user types onward; any edit before the corrected word clears it.
        if (wasPending != null && p < wasPending.end) pending = null

        // One backspace right after a correction puts the typed word back.
        if (wasPending != null && removed.length == 1 && inserted.isEmpty() && p == wasPending.end &&
            newText.regionMatches(wasPending.start, wasPending.replacement, 0, wasPending.replacement.length)
        ) {
            pending = null
            val text = newText.replaceRange(wasPending.start, wasPending.end, wasPending.original)
            personal.recordRejected(wasPending.original.lowercase(), wasPending.replacement.lowercase())
            return EngineResult(text, wasPending.start + wasPending.original.length, null, wasPending)
        }

        if (inserted.length == 1 && removed.isEmpty() && isBoundary(inserted[0]) && p > 0 && newCursor == p + 1) {
            val wordStart = wordStartBefore(newText, p)
            if (wordStart == p) return null
            val word = newText.substring(wordStart, p)
            if (!word.all { it.isLetter() || it == '\'' }) return null
            val prev = previousWord(newText, wordStart)
            pending = null
            if (settings.enabled && settings.autoApply) {
                val fix = corrector.autocorrect(word, prev)
                if (fix != null && fix != word) {
                    val text = newText.replaceRange(wordStart, p, fix)
                    val applied = AppliedCorrection(wordStart, word, fix)
                    pending = applied
                    if (settings.learn) {
                        personal.recordAccepted(word.lowercase(), fix.lowercase())
                        personal.recordTyped(fix.lowercase(), prev)
                    }
                    return EngineResult(text, newCursor + (fix.length - word.length), applied, null)
                }
            }
            if (settings.learn) personal.recordTyped(word.lowercase(), prev)
        }
        return null
    }

    /** The user tapped "undo" on the strip. */
    fun undoPending(text: String, cursor: Int): EngineResult? {
        val c = pending ?: return null
        pending = null
        if (!text.regionMatches(c.start, c.replacement, 0, c.replacement.length)) return null
        val fixed = text.replaceRange(c.start, c.end, c.original)
        personal.recordRejected(c.original.lowercase(), c.replacement.lowercase())
        val delta = c.original.length - c.replacement.length
        val newCursor = if (cursor >= c.end) cursor + delta else cursor
        return EngineResult(fixed, newCursor, null, c)
    }

    /** What to show above the keyboard for the cursor position. */
    fun strip(text: String, cursor: Int): StripState {
        if (!settings.enabled || cursor < 0 || cursor > text.length) return StripState(pending = pending)
        val before = if (cursor > 0) text[cursor - 1] else ' '
        val after = if (cursor < text.length) text[cursor] else ' '
        if (isWordChar(before) && !isWordChar(after)) {
            val start = wordStartBefore(text, cursor)
            val prefix = text.substring(start, cursor)
            val prev = previousWord(text, start)
            val items = corrector.suggestions(prefix, prev, 3).map { corrector.matchCase(prefix, it.word) }
            return StripState(StripMode.COMPLETE, items, prefix, start, pending)
        }
        if (before == ' ' || before == '\n') {
            val prev = previousWord(text, cursor)
            val items = corrector.predictions(prev, 3).map { corrector.matchCase("", it) }
            return StripState(if (items.isEmpty()) StripMode.NONE else StripMode.PREDICT, items, "", cursor, pending)
        }
        return StripState(pending = pending)
    }

    /** The user tapped a word on the strip. */
    fun applySuggestion(text: String, cursor: Int, strip: StripState, word: String): EngineResult {
        pending = null
        return when (strip.mode) {
            StripMode.COMPLETE -> {
                val start = strip.prefixStart
                val end = start + strip.prefix.length
                val prev = previousWord(text, start)
                if (settings.learn) {
                    if (!word.lowercase().startsWith(strip.prefix.lowercase())) personal.recordAccepted(strip.prefix.lowercase(), word.lowercase())
                    personal.recordTyped(word.lowercase(), prev)
                }
                val replaced = text.replaceRange(start, end, "$word ")
                EngineResult(replaced, start + word.length + 1, null, null)
            }
            else -> {
                val prev = previousWord(text, cursor)
                if (settings.learn) personal.recordTyped(word.lowercase(), prev)
                EngineResult(text.replaceRange(cursor, cursor, "$word "), cursor + word.length + 1, null, null)
            }
        }
    }

    fun clearPending() { pending = null }

    companion object {
        fun isBoundary(c: Char) = c == ' ' || c == '\n' || c == '.' || c == ',' || c == '!' || c == '?' || c == ';' || c == ':' || c == ')' || c == '"'
        fun isWordChar(c: Char) = c.isLetter() || c == '\''

        fun wordStartBefore(text: String, index: Int): Int {
            var i = index
            while (i > 0 && isWordChar(text[i - 1])) i--
            // A leading apostrophe is a quote, not part of the word.
            while (i < index && text[i] == '\'') i++
            return i
        }

        /** The word before position [index], skipping spaces and punctuation, or null at a sentence start. */
        fun previousWord(text: String, index: Int): String? {
            var i = index
            while (i > 0 && (text[i - 1] == ' ' || text[i - 1] == ',' || text[i - 1] == ';' || text[i - 1] == ':' || text[i - 1] == '"' || text[i - 1] == ')')) i--
            if (i == 0) return null
            if (text[i - 1] == '.' || text[i - 1] == '!' || text[i - 1] == '?' || text[i - 1] == '\n') return null
            val start = wordStartBefore(text, i)
            if (start == i) return null
            return text.substring(start, i).lowercase()
        }
    }
}
