package com.erezlon.muse.autocorrect

import java.io.InputStream

/**
 * The built-in dictionary: English words ordered by how common they are
 * (rank 0 is the most common). Loaded once from assets/words_en.txt.
 */
class Lexicon(words: List<String>) {
    private val rank = HashMap<String, Int>(words.size * 2)
    private val sorted: Array<String>
    private val byLength: Array<Array<String>>
    private val maskByLength: Array<IntArray>

    val size: Int get() = rank.size

    init {
        words.forEachIndexed { i, w -> if (!rank.containsKey(w)) rank[w] = i }
        sorted = rank.keys.toTypedArray().also { it.sort() }
        val buckets = Array(MAX_LENGTH + 1) { ArrayList<String>() }
        for (w in rank.keys) if (w.length <= MAX_LENGTH) buckets[w.length].add(w)
        byLength = Array(MAX_LENGTH + 1) { buckets[it].toTypedArray() }
        maskByLength = Array(MAX_LENGTH + 1) { len -> IntArray(byLength[len].size) { letterMask(byLength[len][it]) } }
    }

    fun contains(word: String): Boolean = rank.containsKey(word)

    /** Rank of a word (0 = most common), or -1 if it is not in the dictionary. */
    fun rankOf(word: String): Int = rank[word] ?: -1

    /** Words of exactly [length] letters, with a bitmask of the letters each one uses. */
    fun wordsOfLength(length: Int): Pair<Array<String>, IntArray> =
        if (length in 1..MAX_LENGTH) byLength[length] to maskByLength[length] else EMPTY to IntArray(0)

    /** Dictionary words that start with [prefix], most common first. */
    fun withPrefix(prefix: String, limit: Int): List<String> {
        if (prefix.isEmpty()) return emptyList()
        var lo = 0
        var hi = sorted.size
        while (lo < hi) {
            val mid = (lo + hi) ushr 1
            if (sorted[mid] < prefix) lo = mid + 1 else hi = mid
        }
        val found = ArrayList<String>()
        var i = lo
        var scanned = 0
        while (i < sorted.size && scanned < MAX_PREFIX_SCAN) {
            val w = sorted[i]
            if (!w.startsWith(prefix)) break
            if (w.length > prefix.length) found.add(w)
            i++
            scanned++
        }
        found.sortBy { rank[it] }
        return if (found.size > limit) found.subList(0, limit) else found
    }

    companion object {
        const val MAX_LENGTH = 24
        private const val MAX_PREFIX_SCAN = 4000
        private val EMPTY = emptyArray<String>()

        fun load(stream: InputStream): Lexicon =
            stream.bufferedReader().useLines { lines ->
                Lexicon(lines.map { it.trim() }.filter { it.isNotEmpty() }.toList())
            }

        /** One bit per letter a-z (apostrophes and other characters share bit 26). */
        fun letterMask(word: String): Int {
            var m = 0
            for (c in word) {
                val i = c - 'a'
                m = m or (1 shl if (i in 0..25) i else 26)
            }
            return m
        }
    }
}
