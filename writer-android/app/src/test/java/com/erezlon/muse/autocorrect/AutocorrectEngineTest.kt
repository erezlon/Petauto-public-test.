package com.erezlon.muse.autocorrect

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.BeforeClass
import org.junit.Test
import java.io.File

/** Drives the engine the way the editor does: one keystroke at a time. */
class AutocorrectEngineTest {
    companion object {
        lateinit var lexicon: Lexicon

        @BeforeClass @JvmStatic
        fun load() {
            val file = listOf("src/main/assets/words_en.txt", "app/src/main/assets/words_en.txt").map(::File).first { it.exists() }
            lexicon = file.inputStream().use { Lexicon.load(it) }
        }
    }

    private class Field(val engine: AutocorrectEngine) {
        var text = ""
        var cursor = 0
        var lastResult: EngineResult? = null

        fun type(s: String) {
            for (ch in s) {
                val old = text
                text = text.substring(0, cursor) + ch + text.substring(cursor)
                cursor++
                apply(engine.onEdit(old, text, cursor))
            }
        }

        fun backspace() {
            if (cursor == 0) return
            val old = text
            text = text.substring(0, cursor - 1) + text.substring(cursor)
            cursor--
            apply(engine.onEdit(old, text, cursor))
        }

        private fun apply(r: EngineResult?) {
            lastResult = r
            if (r != null) { text = r.text; cursor = r.cursor }
        }
    }

    private fun engine(settings: AutocorrectSettings = AutocorrectSettings()): Pair<AutocorrectEngine, PersonalModel> {
        val personal = PersonalModel()
        return AutocorrectEngine(Corrector(lexicon, personal), personal, settings) to personal
    }

    @Test
    fun `a typo is fixed on the space and one backspace brings it back`() {
        val (engine, personal) = engine()
        val f = Field(engine)
        f.type("I saw teh ")
        assertEquals("I saw the ", f.text)
        assertEquals(10, f.cursor)
        assertNotNull(engine.pending)
        f.backspace()
        assertEquals("I saw teh", f.text)
        assertEquals(9, f.cursor)
        assertNotNull(f.lastResult?.reverted)
        assertNull(engine.pending)
        assertEquals(1, personal.rejectedCount("teh", "the"))
        // Not again.
        f.type(" and teh ")
        assertEquals("I saw teh and teh ", f.text)
    }

    @Test
    fun `capitalisation and punctuation are kept`() {
        val (engine, _) = engine()
        val f = Field(engine)
        f.type("Teh end.")
        assertEquals("The end.", f.text)
        f.type(" i ")
        assertEquals("The end. I ", f.text)
    }

    @Test
    fun `words the user keeps typing stop being corrected`() {
        val (engine, personal) = engine()
        val f = Field(engine)
        f.type("Dana ")
        f.type("Dana ")
        assertEquals("Dana Dana ", f.text)
        assertEquals(2, personal.typedCount("dana"))
        assertTrue(engine.corrector.isKnown("dana"))
    }

    @Test
    fun `suggestions only mode never changes the text`() {
        val (engine, _) = engine(AutocorrectSettings(autoApply = false))
        val f = Field(engine)
        f.type("teh ")
        assertEquals("teh ", f.text)
        f.type("te")
        val strip = engine.strip(f.text, f.cursor)
        assertEquals(StripMode.COMPLETE, strip.mode)
        assertTrue(strip.items.isNotEmpty())
    }

    @Test
    fun `the strip completes the current word and predicts the next one`() {
        val (engine, _) = engine()
        val f = Field(engine)
        f.type("good morning ")
        f.type("good morning ")
        f.type("good ")
        val predict = engine.strip(f.text, f.cursor)
        assertEquals(StripMode.PREDICT, predict.mode)
        assertEquals(listOf("morning"), predict.items)
        val r = engine.applySuggestion(f.text, f.cursor, predict, "morning")
        assertEquals("good morning good morning good morning ", r.text)
        assertEquals(r.text.length, r.cursor)

        f.text = r.text; f.cursor = r.cursor
        f.type("tomor")
        val complete = engine.strip(f.text, f.cursor)
        assertEquals(StripMode.COMPLETE, complete.mode)
        assertEquals("tomor", complete.prefix)
        assertTrue(complete.items.contains("tomorrow"))
        val r2 = engine.applySuggestion(f.text, f.cursor, complete, "tomorrow")
        assertTrue(r2.text.endsWith("good morning tomorrow "))
    }

    @Test
    fun `picking a correction from the strip teaches it`() {
        val (engine, personal) = engine()
        val strip = engine.strip("hello thx", 9)
        val r = engine.applySuggestion("hello thx", 9, strip, "thanks")
        assertEquals("hello thanks ", r.text)
        assertEquals(1, personal.acceptedCount("thx", "thanks"))
        assertEquals(1, personal.typedCount("thanks"))
    }

    @Test
    fun `a corrected word can be undone from the strip too`() {
        val (engine, personal) = engine()
        val f = Field(engine)
        f.type("teh cat")
        assertEquals("the cat", f.text)
        val r = engine.undoPending(f.text, f.cursor)!!
        assertEquals("teh cat", r.text)
        assertEquals(7, r.cursor)
        assertEquals(1, personal.rejectedCount("teh", "the"))
    }

    @Test
    fun `edits elsewhere do not trigger corrections`() {
        val (engine, _) = engine()
        assertNull(engine.onEdit("hello world", "hello teh world", 9))
        assertNull(engine.onEdit("abc", "abc teh", 7))
        assertNull(engine.onEdit("teh ", "", 0))
    }
}
