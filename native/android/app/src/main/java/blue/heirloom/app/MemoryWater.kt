package blue.heirloom.app

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.sin

/**
 * The water made of someone's answers: cloudflare/frontend/src/lib/memoryWater.ts,
 * with the same numbers. Each answer is one current. Its place and turn come from
 * its link, its colour from the person who spoke, its light from the loudness of
 * the recording. Worked out on this device and never sent.
 */
data class Current(val x: Double, val y: Double, val swirl: Double, val colour: List<Double>, val levels: List<Double>?, val start: Double)

data class MemoryWater(val seedX: Double = 0.0, val seedY: Double = 0.0, val full: Double = 0.0, val currents: List<Current> = emptyList())

const val CURRENTS = 8
private val COLOURS = listOf(
    listOf(0.20, 0.66, 0.68), listOf(0.50, 0.40, 0.80), listOf(0.26, 0.68, 0.46),
    listOf(0.76, 0.36, 0.50), listOf(0.84, 0.58, 0.30), listOf(0.30, 0.52, 0.90),
)

/** FNV-1a, 32 bits. */
fun hash32(s: String): UInt = s.fold(0x811c9dc5u) { h, c -> (h xor c.code.toUInt()) * 0x01000193u }
private fun part(h: UInt, i: Int) = ((h shr (i * 8)) and 255u).toDouble() / 255

/** [asks] newest first. */
fun memoryWater(asks: List<MyAsk>): MemoryWater {
    val mine = asks.filter { it.toName != null }
    val answered = mine.filter { it.answeredAt != null }
    if (answered.isEmpty()) return MemoryWater()
    val first = mine.associate { nameKey(it.toName!!) to it.token } // the last one wins: a person's oldest link gives them their colour
    val s = hash32(mine.last().token)
    return MemoryWater(
        part(s, 0) * 24 + part(s, 1), part(s, 2) * 24 + part(s, 3), 1 - exp(-answered.size / 6.0),
        answered.take(CURRENTS).map { a ->
            val h = hash32(a.token)
            val turn = part(h, 2)
            Current(
                0.1 + part(h, 0) * 0.8, 0.12 + part(h, 1) * 0.76, (if (turn < 0.5) -1 else 1) * (0.9 + turn * 1.3),
                COLOURS[(hash32(first.getValue(nameKey(a.toName!!))) % COLOURS.size.toUInt()).toInt()], a.levels, part(h, 3) * 64,
            )
        },
    )
}

/** How bright a current is now, 0 to 1. Eased, so it breathes and never flickers. */
fun breath(c: Current, seconds: Double): Double {
    val levels = c.levels?.takeIf { it.size == 64 } ?: return 0.45 + 0.2 * sin(seconds * 0.5 + c.start)
    val x = c.start + seconds * 1.6
    return (-2..2).sumOf { i ->
        val y = x + i
        val n = floor(y)
        val f = y - n
        val k = n.toInt().mod(64)
        (3 - abs(i)) * (levels[k] * (1 - f) + levels[(k + 1) % 64] * f)
    } / 9
}
