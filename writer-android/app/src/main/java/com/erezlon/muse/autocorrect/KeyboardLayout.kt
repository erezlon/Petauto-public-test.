package com.erezlon.muse.autocorrect

import kotlin.math.abs

/**
 * Where letters sit on a QWERTY keyboard, so that hitting a neighbouring key
 * counts as a cheaper mistake than hitting a key across the board.
 */
object KeyboardLayout {
    private val rows = listOf("qwertyuiop", "asdfghjkl", "zxcvbnm")
    private val position = HashMap<Char, Pair<Int, Double>>()

    init {
        rows.forEachIndexed { row, keys ->
            // Each row is shifted about half a key to the right of the one above.
            keys.forEachIndexed { col, ch -> position[ch] = row to (col + 0.5 * row) }
        }
    }

    fun adjacent(a: Char, b: Char): Boolean {
        if (a == b) return false
        val pa = position[a] ?: return false
        val pb = position[b] ?: return false
        return abs(pa.first - pb.first) <= 1 && abs(pa.second - pb.second) <= 1.0
    }
}
