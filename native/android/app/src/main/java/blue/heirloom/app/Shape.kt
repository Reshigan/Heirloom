package blue.heirloom.app

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.animation.core.withInfiniteAnimationFrameMillis
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import java.util.Locale
import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt
import kotlinx.coroutines.delay

/**
 * The voice shape: what a voice does to still water. The numbers here are those
 * of cloudflare/frontend/src/lib/voiceShape.ts, so an answer looks the same on
 * the web, on both phones and on paper. ShapeTest holds them to the web's own.
 */

const val LEVELS = 64
const val RINGS = 9

/** Still water: the shape of someone who has not spoken yet. */
val STILL: List<Double> = List(LEVELS) { 0.0 }

/** Any number of loudness samples, as 64 levels between 0 and 1. Null when there was only silence. */
fun toLevels(samples: List<Double>): List<Double>? {
    val peak = samples.maxOrNull() ?: return null
    if (peak < 0.01) return null
    val means = List(LEVELS) { i ->
        val from = i * samples.size / LEVELS
        val to = max(from + 1, (i + 1) * samples.size / LEVELS)
        var sum = 0.0
        for (j in from until to) sum += samples[j]
        // The root lifts quiet speech: loudness is not heard in a straight line.
        sqrt(sum / (to - from) / peak)
    }
    // A long recording averages flat. Stretching its own range keeps it a shape.
    val low = means.min()
    val span = means.max() - low
    return means.map { if (span < 0.05) it * 0.5 else (it - low) / span }
}

fun encodeShape(levels: List<Double>): String =
    levels.joinToString("") { (it.coerceIn(0.0, 1.0) * 15).roundToInt().toString(16) }

private val SHAPE = Regex("^[0-9a-f]{64}$")
fun decodeShape(s: String?): List<Double>? =
    if (s != null && SHAPE.matches(s)) s.map { it.digitToInt(16) / 15.0 } else null

/**
 * The level at a turn of the circle (0 to 1), with no seam at the top. Catmull-Rom through four
 * neighbours, so there is no corner at each level. The same line as voiceShape.ts, VoiceShape.swift and brand/mark/make.mjs.
 */
private fun levelAt(levels: List<Double>, turn: Double): Double {
    val x = ((turn % 1) + 1) % 1 * LEVELS
    val i = floor(x).toInt()
    val f = x - i
    val p0 = levels[(i + LEVELS - 1) % LEVELS]; val p1 = levels[i % LEVELS]; val p2 = levels[(i + 1) % LEVELS]; val p3 = levels[(i + 2) % LEVELS]
    return max(0.0, 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f))
}

/** The radius of one ring at one turn, where 1 is the edge of the drawing. */
fun ringRadius(levels: List<Double>, ring: Double, turn: Double): Double {
    val out = ring / (RINGS - 1) // 0 innermost, 1 outermost
    val late = turn - (1 - out) * 0.02
    // Three close readings, so the outline flows and does not spike.
    val l = (levelAt(levels, late - 0.012) + 2 * levelAt(levels, late) + levelAt(levels, late + 0.012)) / 4
    return 0.2 + out * 0.36 + l * (0.06 + out * 0.38)
}

/** One ring as an SVG path in a box from -100 to 100, for the printed book. */
fun ringPath(levels: List<Double>, ring: Int): String = buildString {
    val steps = 192
    for (i in 0 until steps) {
        val a = i.toDouble() / steps * PI * 2 - PI / 2
        val r = ringRadius(levels, ring.toDouble(), i.toDouble() / steps) * 100
        append(if (i == 0) 'M' else 'L').append(String.format(Locale.ROOT, "%.1f %.1f", cos(a) * r, sin(a) * r))
    }
    append('Z')
}

private class Water { var flow = 0.0; var swell = 0.0; var before = 0L }

/** A saved voice with no levels, or only silence, has no shape: it is drawn as its dot alone, never as plain circles. */
fun shaped(levels: List<Double>?): List<Double>? = levels?.takeIf { l -> l.any { it > 0 } }

/**
 * A voice as ripples. Still when nobody is speaking. While a voice is live or
 * [moving], rings leave the centre and open outwards, and the part already
 * heard is lit. A screen reader passes over it: the words beside it always say
 * what is happening.
 *
 * [progress] and [live] are read as each frame is drawn, so nothing recomposes.
 */
@Composable
fun VoiceShape(
    levels: List<Double>?, modifier: Modifier = Modifier, small: Boolean = false,
    moving: Boolean = false, progress: () -> Double? = { null }, live: List<Double>? = null,
    ink: Boolean = false, // on the book's paper: every line in solid ink, the dot brown
    pending: Boolean = false, // its levels are still being measured: the dot keeps the whole box until that is over, so nothing under it moves twice
) {
    val still = reducedMotion()
    val water = remember { Water() }
    var now by remember { mutableLongStateOf(0L) }
    val awake = moving || live != null
    // Only a recording under way rests as still rings. A saved voice that left no levels is its dot and nothing else.
    val bare = live == null && shaped(levels) == null
    LaunchedEffect(awake, still) {
        if (!awake) return@LaunchedEffect
        // With animations removed nothing flows, but the lit part still keeps up.
        while (true) if (still) { delay(500); now++ } else withInfiniteAnimationFrameMillis { now = it }
    }
    Canvas(
        modifier.then(if (small) Modifier.size(84.dp) else if (bare && !pending) Modifier.size(48.dp) else Modifier.widthIn(max = 340.dp).fillMaxWidth().aspectRatio(1f))
            .clearAndSetSemantics {},
    ) {
        val dt = (now - water.before).coerceIn(0, 64)
        water.before = now
        val at = progress()
        val shown = (if (live != null) live.takeIf { it.size > 5 }?.let(::toLevels) else levels) ?: STILL
        val loud = when {
            live != null -> min(1.0, (live.lastOrNull() ?: 0.0) * 8)
            at != null && moving -> shown[min(LEVELS - 1, (at * LEVELS).toInt())]
            else -> 0.0
        }
        val flows = awake && !still
        water.swell += (loud - water.swell) * min(1.0, dt / 120.0)
        // Louder speech sends the ripples out faster, as a heavier drop would.
        water.flow = if (flows) (water.flow + dt / 1000.0 * (0.35 + water.swell * 0.5)) % 1 else 0.0
        if (!bare) ripples(shown, water.flow, at, if (flows) water.swell else 0.0, small, ink)
        // On the book's paper the dot is brown (ink only in print). Alone, with no rings, it is 10dp across.
        // On the cover it is 3 of a 200 box, as the web's cover and the iPhone's draw it.
        drawCircle(if (ink) Brown else Warm, if (small) 3.dp.toPx() else if (bare) 5.dp.toPx() else if (ink) size.minDimension * 3 / 200 else (6 + (if (!flows) 0.0 else water.swell) * 4).dp.toPx(), center)
    }
}

private fun DrawScope.ripples(levels: List<Double>, flow: Double, at: Double?, swell: Double, small: Boolean, ink: Boolean) {
    val mid = size.minDimension / 2.0
    val reach = mid * 0.98 * (0.94 + swell * 0.06)
    val steps = 180 // small too, as the web: at 72 the 64 levels showed as facets
    val rings = if (small) 5 else RINGS
    for (k in 0 until rings) {
        // Each ring travels one place outwards per turn of the flow, born and gone faint.
        val ring = (k + flow) * (RINGS - 1) / (rings - if (flow > 0) 0 else 1)
        val out = ring / (RINGS - 1)
        if (out > 1) continue
        val edge = if (flow > 0) min(1.0, out * 5) * min(1.0, (1 - out) * 4) else 1.0
        // Still, the outermost ring is 0.62. Nothing that moves goes under 0.46: 3 to 1 on the ground and on paper.
        val base = if (flow > 0) max(0.46, (0.92 - out * 0.30) * edge) else 0.92 - out * 0.30
        // Never thinner than 1.5dp, whatever the size it is drawn at.
        // On the cover: the print's own weights, 1.0 - k * 0.04 of a 200 box, and never under 1dp.
        val width = if (ink) max(1.dp.toPx(), ((1.0 - k * 0.04) * size.minDimension / 200).toFloat()) else (if (small) 1.5 else 2.0 - out * 0.5).dp.toPx()
        val stroke = Stroke(width, cap = StrokeCap.Round, join = StrokeJoin.Round)
        // A whole ring is a closed path: no seam where it starts, at the top. A part of one, the arc already heard, ends round.
        // The points are joined by curves through the middle of each step, as VoiceShape.swift joins them: a crest is round at any size.
        fun outline(to: Double) = Path().apply {
            val whole = to >= 1
            fun point(turn: Double): Offset {
                val a = turn * PI * 2 - PI / 2
                val r = ringRadius(levels, ring, turn) * reach
                return Offset((mid + cos(a) * r).toFloat(), (mid + sin(a) * r).toFloat())
            }
            val p = List(if (whole) steps else ceil(to * steps).toInt() + 1) { i -> point(min(to, i.toDouble() / steps)) }
            fun curve(i: Int) = ((p[i] + p[(i + 1) % p.size]) / 2f).let { quadraticTo(p[i].x, p[i].y, it.x, it.y) }
            if (p.size <= 2) return@apply p.forEachIndexed { i, o -> if (i == 0) moveTo(o.x, o.y) else lineTo(o.x, o.y) }
            if (whole) {
                ((p.last() + p[0]) / 2f).let { moveTo(it.x, it.y) }
                for (i in p.indices) curve(i)
                close()
            } else {
                // It starts where the whole ring starts, half a step before the top, so the heard part lies on the ring under it.
                ((point((steps - 1.0) / steps) + p[0]) / 2f).let { moveTo(it.x, it.y) }
                for (i in 0 until p.size - 1) curve(i)
                lineTo(p.last().x, p.last().y)
            }
        }
        // Every line is bone (ink on paper). Amber is only what has been heard, and the dot.
        // On paper every ring is solid ink: a tinted hairline reads as grey.
        if (ink) drawPath(outline(1.0), Ground, style = stroke)
        else drawPath(outline(1.0), Bone.copy(alpha = (if (at == null) base else 0.46).toFloat()), style = stroke)
        if (at != null && at > 0) drawPath(outline(min(1.0, at)), Warm, style = stroke)
    }
}
