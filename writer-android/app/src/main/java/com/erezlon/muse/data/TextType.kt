package com.erezlon.muse.data

/** The kinds of writing the app helps with. Each one changes the AI's guidance and quick actions. */
enum class TextType(
    val label: String,
    val description: String,
    val guidance: String,
    /** How much a "Continue" should add. */
    val continueAmount: String,
    val variants: List<String> = emptyList(),
    val hasLines: Boolean = false,
) {
    POEM(
        "Poem", "Verse of any form",
        "Poems live on image, rhythm and line breaks. Keep the line length, metre and rhyme scheme the piece already uses; if it rhymes, rhyme well, without forcing it. Prefer concrete images to abstractions. Never explain the poem.",
        "two to six more lines",
        variants = listOf("Free verse", "Rhymed", "Sonnet", "Haiku", "Limerick", "Ballad", "Prose poem"),
        hasLines = true,
    ),
    LYRICS(
        "Song lyrics", "Verses, choruses, hooks",
        "Lyrics are sung: keep lines short and singable, with a steady stress pattern, repetition and a hook. Mark sections like [Verse], [Chorus] and [Bridge] only if the piece already does.",
        "the next verse or chorus",
        variants = listOf("Pop", "Folk", "Rock", "Hip-hop", "Country", "Ballad", "Children's"),
        hasLines = true,
    ),
    STORY(
        "Short story", "Fiction and flash fiction",
        "Fiction: stay in the established point of view and tense, show rather than tell, keep the voice and pacing, and move the scene forward with concrete action and dialogue.",
        "one or two paragraphs",
    ),
    LETTER(
        "Letter", "Personal or formal letters",
        "A letter speaks to one person. Keep the greeting, register and warmth of the draft, say things plainly, and end with a natural close.",
        "the next paragraph",
    ),
    EMAIL(
        "Email", "Short, clear, to the point",
        "Emails are read quickly: lead with the point, keep paragraphs short, be polite without padding, and make any request or next step explicit.",
        "the next sentence or two",
    ),
    ESSAY(
        "Essay", "Arguments, reflections, articles",
        "Essays argue or reflect: keep one clear line of thought, make each paragraph do one job, support claims with examples, and keep the author's register.",
        "the next paragraph",
    ),
    SPEECH(
        "Speech or toast", "Spoken aloud to a room",
        "This will be read aloud: write for the ear with short sentences, rhythm, pauses and a memorable line or two. Keep it warm and personal.",
        "the next few sentences",
    ),
    SOCIAL(
        "Social post", "Captions and short posts",
        "Social posts are short and punchy: a hook in the first line, plain language, and at most a few hashtags only if the draft uses them.",
        "a sentence or two",
    ),
    JOURNAL(
        "Journal", "Private reflections",
        "A private journal entry: first person, honest, unpolished is fine. Follow the writer's train of thought rather than tidying it.",
        "a few more sentences",
    ),
    NOTE(
        "Note", "Anything else",
        "Plain, useful text in the writer's own words.",
        "a sentence or two",
    );

    companion object {
        fun of(name: String?): TextType = entries.firstOrNull { it.name == name } ?: NOTE
    }
}
