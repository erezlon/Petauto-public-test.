package com.erezlon.muse.autocorrect

import kotlin.math.min

/**
 * A weighted Damerau-Levenshtein distance (optimal string alignment). Typing
 * mistakes that people actually make cost less than a full edit:
 * a neighbouring key, a doubled or un-doubled letter, two letters swapped.
 */
object EditDistance {
    const val SUBSTITUTE = 1.0
    const val ADJACENT_KEY = 0.6
    const val INSERT_OR_DELETE = 1.0
    const val DOUBLED_LETTER = 0.55
    const val TRANSPOSE = 0.7
    const val VOWEL_SWAP = 0.8

    private const val VOWELS = "aeiou"

    /** Returns the distance, or [Double.MAX_VALUE] when it is known to exceed [max]. */
    fun weighted(a: String, b: String, max: Double): Double {
        val n = a.length
        val m = b.length
        if (n == 0) return if (m <= max) m.toDouble() else Double.MAX_VALUE
        if (m == 0) return if (n <= max) n.toDouble() else Double.MAX_VALUE
        if (kotlin.math.abs(n - m) * DOUBLED_LETTER > max) return Double.MAX_VALUE

        var prev2: DoubleArray? = null
        var prev = DoubleArray(m + 1) { it * INSERT_OR_DELETE }
        var cur = DoubleArray(m + 1)
        for (i in 1..n) {
            cur[0] = i * INSERT_OR_DELETE
            var rowMin = cur[0]
            val ca = a[i - 1]
            for (j in 1..m) {
                val cb = b[j - 1]
                // delete a[i-1]
                var best = prev[j] + deleteCost(a, i - 1)
                // insert b[j-1]
                val ins = cur[j - 1] + insertCost(b, j - 1)
                if (ins < best) best = ins
                // substitute
                val sub = prev[j - 1] + if (ca == cb) 0.0 else substituteCost(ca, cb)
                if (sub < best) best = sub
                // transpose
                if (i > 1 && j > 1 && ca == b[j - 2] && a[i - 2] == cb && ca != cb) {
                    val tr = prev2!![j - 2] + TRANSPOSE
                    if (tr < best) best = tr
                }
                cur[j] = best
                if (best < rowMin) rowMin = best
            }
            if (rowMin > max) return Double.MAX_VALUE
            val t = prev2 ?: DoubleArray(m + 1)
            prev2 = prev
            prev = cur
            cur = t
        }
        val d = prev[m]
        return if (d <= max) d else Double.MAX_VALUE
    }

    private fun substituteCost(a: Char, b: Char): Double = when {
        KeyboardLayout.adjacent(a, b) -> ADJACENT_KEY
        a in VOWELS && b in VOWELS -> VOWEL_SWAP
        else -> SUBSTITUTE
    }

    /** Deleting a letter that doubles its neighbour ("untill" -> "until") is a cheap fix. */
    private fun deleteCost(s: String, i: Int): Double {
        val c = s[i]
        return if ((i > 0 && s[i - 1] == c) || (i + 1 < s.length && s[i + 1] == c)) DOUBLED_LETTER else INSERT_OR_DELETE
    }

    /** Inserting a letter that doubles its neighbour ("tomorow" -> "tomorrow") is a cheap fix. */
    private fun insertCost(s: String, j: Int): Double {
        val c = s[j]
        return if ((j > 0 && s[j - 1] == c) || (j + 1 < s.length && s[j + 1] == c)) DOUBLED_LETTER else INSERT_OR_DELETE
    }

    fun min3(a: Double, b: Double, c: Double) = min(a, min(b, c))
}
