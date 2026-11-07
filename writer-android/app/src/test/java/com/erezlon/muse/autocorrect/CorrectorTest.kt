package com.erezlon.muse.autocorrect

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.BeforeClass
import org.junit.Test
import java.io.File

class CorrectorTest {
    companion object {
        lateinit var lexicon: Lexicon

        @BeforeClass @JvmStatic
        fun load() {
            val file = listOf("src/main/assets/words_en.txt", "app/src/main/assets/words_en.txt").map(::File).first { it.exists() }
            lexicon = file.inputStream().use { Lexicon.load(it) }
        }
    }

    private fun corrector(personal: PersonalModel = PersonalModel(), level: Aggressiveness = Aggressiveness.BALANCED) =
        Corrector(lexicon, personal, level)

    @Test
    fun `common typos are fixed`() {
        val c = corrector()
        val cases = mapOf(
            "teh" to "the", "recieve" to "receive", "definately" to "definitely", "seperate" to "separate",
            "tomorow" to "tomorrow", "untill" to "until", "dont" to "don't", "becuase" to "because",
            "freind" to "friend", "wierd" to "weird", "i" to "I", "im" to "I'm", "Teh" to "The", "thier" to "their",
        )
        for ((typo, fix) in cases) assertEquals("for $typo", fix, c.autocorrect(typo, null))
    }

    @Test
    fun `dictionary words, names the user uses, shouting and very short words are left alone`() {
        val personal = PersonalModel()
        val c = corrector(personal)
        assertNull(c.autocorrect("the", null))
        assertNull(c.autocorrect("colour", null))
        assertNull(c.autocorrect("NASA", null))
        assertNull(c.autocorrect("ok", null))
        assertNull(c.autocorrect("don't", null))
        assertNull(c.autocorrect("it's", null))
        assertNull(c.autocorrect("cat's", null))
        personal.recordTyped("dana", null)
        personal.recordTyped("dana", null)
        assertNull(c.autocorrect("Dana", null))
        personal.addWord("zyxx")
        assertNull(c.autocorrect("zyxx", null))
    }

    @Test
    fun `an undone correction is never repeated and the word becomes known`() {
        val personal = PersonalModel()
        val c = corrector(personal)
        assertEquals("the", c.autocorrect("teh", null))
        personal.recordRejected("teh", "the")
        assertNull(c.autocorrect("teh", null))
        personal.recordRejected("teh", "the")
        assertTrue(personal.isNever("teh"))
        assertTrue(c.isKnown("teh"))
    }

    @Test
    fun `an accepted correction is trusted next time even with a weak margin`() {
        val personal = PersonalModel()
        val c = corrector(personal, Aggressiveness.CONSERVATIVE)
        personal.recordAccepted("thx", "thanks")
        personal.recordAccepted("thx", "thanks")
        assertEquals("thanks", c.autocorrect("thx", null))
    }

    @Test
    fun `completions and next word predictions come from the user's own writing`() {
        val personal = PersonalModel()
        val c = corrector(personal)
        repeat(2) { personal.recordTyped("morning", "good") }
        assertEquals(listOf("morning"), c.predictions("good"))
        assertTrue(c.completions("tomor", null).map { it.word }.contains("tomorrow"))
        personal.recordTyped("marigold", "the"); personal.recordTyped("marigold", "the")
        assertEquals("marigold", c.completions("marig", "the").first().word)
        assertTrue(c.suggestions("teh", null).map { it.word }.contains("the"))
    }

    @Test
    fun `a rare dictionary word one slip from a common one is treated as a typo`() {
        // A synthetic dictionary: "the" is common, "hte" is a rare entry (rank 25,000).
        val words = ArrayList<String>()
        words.add("the")
        for (i in 0 until 25_000) words.add("filler$i")
        words.add("hte")
        val lex = Lexicon(words)
        val c = Corrector(lex, PersonalModel())
        assertTrue(lex.contains("hte"))
        assertEquals("the", c.autocorrect("hte", null))
        // A rare word that is a full edit away is left as typed.
        words.add("tha")
        val lex2 = Lexicon(words)
        assertNull(Corrector(lex2, PersonalModel()).autocorrect("tha", null))
    }

    @Test
    fun `conservative mode fixes fewer words than eager`() {
        val conservative = corrector(level = Aggressiveness.CONSERVATIVE)
        val eager = corrector(level = Aggressiveness.EAGER)
        assertNull(conservative.autocorrect("acomodate", null))
        assertEquals("accommodate", eager.autocorrect("acomodate", null))
        assertEquals("the", conservative.autocorrect("teh", null))
    }

    @Test
    fun `weighted distance prefers real typing slips`() {
        assertTrue(EditDistance.weighted("teh", "the", 2.0) < EditDistance.weighted("tah", "the", 2.0))
        assertTrue(EditDistance.weighted("untill", "until", 2.0) < EditDistance.weighted("untilx", "until", 2.0))
        assertTrue(EditDistance.weighted("cst", "cat", 2.0) < EditDistance.weighted("cpt", "cat", 2.0))
        assertEquals(Double.MAX_VALUE, EditDistance.weighted("abcdef", "uvwxyz", 2.0), 0.0)
        assertFalse(KeyboardLayout.adjacent('q', 'p'))
        assertTrue(KeyboardLayout.adjacent('q', 'a'))
    }

    @Test
    fun `personal model survives a round trip through json`() {
        val m = PersonalModel()
        m.recordTyped("hello", null)
        m.recordTyped("world", "hello")
        m.recordAccepted("teh", "the")
        m.recordRejected("alot", "a lot")
        m.addWord("dana")
        val back = PersonalModel.fromJson(m.toJson())
        assertEquals(1, back.typedCount("hello"))
        assertEquals(mapOf("world" to 1), back.nextWords("hello"))
        assertEquals(1, back.acceptedCount("teh", "the"))
        assertEquals(1, back.rejectedCount("alot", "a lot"))
        assertTrue(back.isNever("dana"))
        assertFalse(back.dirty)
    }
}
