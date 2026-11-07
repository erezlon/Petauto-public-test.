package com.erezlon.muse.ai

import com.erezlon.muse.data.Document
import com.erezlon.muse.data.TextType

/** What the user asked the AI to do with the piece. */
sealed class AiAction(val title: String, val list: Boolean = false) {
    /** Keep writing from the cursor. */
    data object Continue : AiAction("Continue")
    /** Several options for the next line (poems, lyrics). */
    data object NextLines : AiAction("Next line", list = true)
    data class Rhymes(val word: String) : AiAction("Rhymes with “$word”", list = true)
    data class Rewrite(val style: String) : AiAction("Rewrite: $style")
    data class Draft(val brief: String) : AiAction("Draft")
    data object Titles : AiAction("Title ideas", list = true)
    data object Proofread : AiAction("Proofread")
    data class Ask(val instruction: String) : AiAction("Ask")

    /** Whether the result replaces text (true) or is inserted at the cursor (false). */
    val replaces: Boolean get() = this is Rewrite || this is Proofread || this is Ask || this is Draft
}

val REWRITE_STYLES = listOf(
    "clearer", "more vivid", "shorter", "longer", "more formal", "more casual",
    "more emotional", "simpler words", "funnier", "more polished",
)

data class AiRequest(
    val system: String,
    val user: String,
    /** Short interactive asks run at low effort; drafts and rewrites get more thought. */
    val quick: Boolean,
)

/** Builds the prompts. The user's own writing is quoted, never paraphrased, and the model is told to answer with text only. */
object Prompts {
    fun build(
        action: AiAction,
        doc: Document,
        before: String,
        after: String,
        selection: String?,
        examples: List<String>,
        voiceNotes: String,
    ): AiRequest {
        val type = doc.textType
        val system = buildString {
            append("You are a writing partner inside Muse, a phone app for writing poems and other text quickly. ")
            append("The user is writing a ${type.label.lowercase()}")
            if (doc.variant != null) append(" (${doc.variant.lowercase()})")
            append(". ")
            append(type.guidance)
            append("\n\nWrite in the user's own voice: match their tone, vocabulary, sentence and line length, punctuation habits and formatting. ")
            append("Never add a preamble, explanation, title, quotation marks or markdown around the text; the app pastes your answer straight into the piece. ")
            append("If the user's text is in a language other than English, answer in that language.")
            if (voiceNotes.isNotBlank()) {
                append("\n\nHow the user describes their writing:\n")
                append(voiceNotes.trim())
            }
            if (examples.isNotEmpty()) {
                append("\n\nEarlier pieces by the same user, for voice only (do not reuse their content):")
                examples.forEachIndexed { i, ex -> append("\n<example index=\"${i + 1}\">\n").append(ex).append("\n</example>") }
            }
        }
        val piece = buildString {
            if (doc.title.isNotBlank()) append("Title: ").append(doc.title.trim()).append("\n")
            append("<piece>\n").append(before).append(after).append("\n</piece>")
        }
        val target = if (selection != null) "<selection>\n$selection\n</selection>" else piece
        val targetWord = if (selection != null) "the selection" else "the whole piece"

        val user: String
        var quick = true
        when (action) {
            AiAction.Continue -> user = buildString {
                append("Here is the piece so far, up to the cursor:\n<before>\n").append(before).append("\n</before>")
                if (after.isNotBlank()) append("\n\nText after the cursor, which must still fit:\n<after>\n").append(after).append("\n</after>")
                append("\n\nContinue from exactly where <before> stops, writing ").append(type.continueAmount)
                append(". Output only the new text to insert at the cursor, starting with a space or line break if one is needed.")
            }
            AiAction.NextLines -> user = buildString {
                append("Here is the piece so far:\n<before>\n").append(before).append("\n</before>")
                if (after.isNotBlank()) append("\n\nText after the cursor:\n<after>\n").append(after).append("\n</after>")
                append("\n\nGive six different options for the next line. One option per line, no numbering, no blank lines, no commentary.")
            }
            is AiAction.Rhymes -> user = buildString {
                append("The piece so far:\n").append(piece)
                append("\n\nList fifteen words or short phrases that rhyme or slant-rhyme with “").append(action.word)
                append("” and suit the mood of the piece. One per line, most useful first, no numbering, no commentary.")
            }
            is AiAction.Rewrite -> { quick = false; user = "Rewrite $targetWord to be ${action.style}. Keep the meaning, the form and the user's voice; change only what the instruction needs. Output only the rewritten text.\n\n$target" }
            is AiAction.Draft -> { quick = false; user = buildString {
                append("Write a complete ${type.label.lowercase()}")
                if (doc.variant != null) append(" in the form: ${doc.variant}")
                append(" from this brief:\n<brief>\n").append(action.brief.trim()).append("\n</brief>")
                if (before.isNotBlank() || after.isNotBlank()) append("\n\nNotes or a draft the user already has, to build on:\n").append(piece)
                append("\n\nOutput only the finished text.")
            } }
            AiAction.Titles -> user = "Suggest eight titles for this piece. One per line, no numbering, no quotation marks, no commentary.\n\n$piece"
            AiAction.Proofread -> user = "Fix spelling, grammar and punctuation in $targetWord. Keep every word choice, line break and quirk of style that is not an error. Output only the corrected text.\n\n$target"
            is AiAction.Ask -> { quick = false; user = "Instruction from the user: ${action.instruction.trim()}\n\nApply it to $targetWord and output only the resulting text.\n\n$target" }
        }
        return AiRequest(system, user, quick)
    }

    /** The word a rhyme should match: the last word of the line the cursor is on. */
    fun rhymeWord(text: String, cursor: Int): String? {
        val lineStart = text.lastIndexOf('\n', (cursor - 1).coerceAtLeast(0)).let { if (it < 0) 0 else it + 1 }
        val lineEnd = text.indexOf('\n', cursor).let { if (it < 0) text.length else it }
        val line = text.substring(lineStart, lineEnd)
        val words = line.split(Regex("[^\\p{L}']+")).filter { it.isNotBlank() }
        return words.lastOrNull()?.trim('\'')
    }

    fun splitList(text: String): List<String> =
        text.lines()
            .map { it.trim().removePrefix("-").removePrefix("•").replace(Regex("^\\d+[.)]\\s*"), "").trim().trim('"', '“', '”') }
            .filter { it.isNotEmpty() }
}
