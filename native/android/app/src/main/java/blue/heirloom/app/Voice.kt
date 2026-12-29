package blue.heirloom.app

import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaDataSource
import android.media.MediaExtractor
import android.media.MediaFormat
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.unit.dp
import java.nio.ByteOrder
import java.nio.ShortBuffer
import kotlin.math.abs

/**
 * The voice line: a spoken answer drawn from its own sound. The recording is
 * measured once, off the main thread, into [BARS] loudness values that live in
 * memory only. Nothing here logs or writes.
 */

const val BARS = 64

/** How loud each slice of a recording was, 0..1 against its loudest, and how long it ran. */
class Voice(val peaks: FloatArray, val durationMs: Int)

/** Folds any number of loudness readings into [n] bars, each the loudest of its slice, scaled so the loudest is 1. */
fun squash(levels: List<Float>, n: Int = BARS): FloatArray {
    val out = FloatArray(n)
    if (levels.isEmpty()) return out
    levels.forEachIndexed { i, v ->
        val bar = (i.toLong() * n / levels.size).toInt()
        if (v > out[bar]) out[bar] = v
    }
    // A short recording has fewer readings than bars: each bar takes the reading it falls in.
    if (levels.size < n) for (bar in 0 until n) out[bar] = levels[bar * levels.size / n]
    val top = out.max()
    if (top > 0f) for (bar in 0 until n) out[bar] /= top
    return out
}

/** Copies what [all] holds from [position] on into [buffer]: how many bytes, or -1 past the end. */
fun readAt(all: ByteArray, position: Long, buffer: ByteArray, offset: Int, size: Int): Int {
    if (position >= all.size) return -1
    val n = minOf(size, (all.size - position).toInt())
    System.arraycopy(all, position.toInt(), buffer, offset, n)
    return n
}

/** A decrypted recording, played and measured straight from memory. It is never written anywhere. */
class Recorded(private val all: ByteArray) : MediaDataSource() {
    override fun readAt(position: Long, buffer: ByteArray, offset: Int, size: Int) = readAt(all, position, buffer, offset, size)
    override fun getSize() = all.size.toLong()
    override fun close() {}
}

/**
 * Blocking. Decodes the recording in [source], handing each run of 16-bit
 * samples to [each] with its sample rate and channel count. Returns the length
 * in microseconds. Null when this device cannot decode it, when it holds no
 * sound, or when [alive] turns false part way.
 */
fun decode(source: MediaDataSource, alive: () -> Boolean, each: (ShortBuffer, Int, Int) -> Unit): Long? {
    val extractor = MediaExtractor()
    var codec: MediaCodec? = null
    try {
        extractor.setDataSource(source)
        val track = (0 until extractor.trackCount).firstOrNull {
            extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME).orEmpty().startsWith("audio/")
        } ?: return null
        val format = extractor.getTrackFormat(track)
        extractor.selectTrack(track)
        codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!)
        codec.configure(format, null, null, 0)
        codec.start()

        val info = MediaCodec.BufferInfo()
        var fed = false
        var heard = false
        var lastUs = 0L
        var stalls = 0
        while (alive()) {
            if (!fed) {
                val i = codec.dequeueInputBuffer(10_000)
                if (i >= 0) {
                    val size = extractor.readSampleData(codec.getInputBuffer(i)!!, 0)
                    if (size < 0) {
                        codec.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                        fed = true
                    } else {
                        codec.queueInputBuffer(i, 0, size, extractor.sampleTime, 0)
                        extractor.advance()
                    }
                }
            }
            val o = codec.dequeueOutputBuffer(info, 10_000)
            if (o < 0) {
                // A decoder that stops answering after the last input is treated as finished.
                if (fed && o == MediaCodec.INFO_TRY_AGAIN_LATER && ++stalls > 200) break
                continue
            }
            stalls = 0
            if (info.size > 0) {
                // Only 16-bit output is read, which is what decoders give unless asked otherwise.
                val out = codec.getOutputFormat(o)
                val encoding = if (out.containsKey(MediaFormat.KEY_PCM_ENCODING)) out.getInteger(MediaFormat.KEY_PCM_ENCODING) else AudioFormat.ENCODING_PCM_16BIT
                if (encoding != AudioFormat.ENCODING_PCM_16BIT) return null
                val samples = codec.getOutputBuffer(o)!!.apply { position(info.offset); limit(info.offset + info.size) }
                    .order(ByteOrder.nativeOrder()).asShortBuffer()
                each(samples, out.getInteger(MediaFormat.KEY_SAMPLE_RATE), out.getInteger(MediaFormat.KEY_CHANNEL_COUNT))
                heard = true
                lastUs = maxOf(lastUs, info.presentationTimeUs)
            }
            codec.releaseOutputBuffer(o, false)
            if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
        }
        if (!alive() || !heard) return null
        val saidUs = if (format.containsKey(MediaFormat.KEY_DURATION)) format.getLong(MediaFormat.KEY_DURATION) else 0L
        return maxOf(saidUs, lastUs)
    } catch (e: Exception) {
        return null
    } finally {
        runCatching { codec?.stop() }
        codec?.release()
        extractor.release()
    }
}

/** Blocking. Measures the recording in [source]. Null when [decode] gives nothing. */
// ponytail: decodes the whole recording once, about a second per several minutes of speech.
// Fine for answers of a few minutes; measure while playing if hour-long recordings arrive.
fun measure(source: MediaDataSource, alive: () -> Boolean): Voice? {
    val levels = ArrayList<Float>()
    val us = decode(source, alive) { samples, _, _ ->
        var peak = 0
        while (samples.hasRemaining()) peak = maxOf(peak, abs(samples.get().toInt()))
        levels.add(peak / 32768f)
    } ?: return null
    return Voice(squash(levels), (us / 1000).toInt())
}

/**
 * The bars, or a plain thin line when the recording could not be measured.
 * The played part is warm. A tap, or a drag along it, calls [onSeek] with 0..1.
 * A drag up or down is left to the page, which scrolls.
 */
@Composable
fun VoiceLine(peaks: FloatArray?, progress: Float, modifier: Modifier = Modifier, onSeek: (Float) -> Unit) {
    val seek by rememberUpdatedState(onSeek)
    Canvas(
        modifier.fillMaxWidth().height(64.dp)
            .semantics {
                contentDescription = "Position in the recording"
                progressBarRangeInfo = ProgressBarRangeInfo(progress, 0f..1f)
                setProgress { seek(it); true }
            }
            .pointerInput(Unit) { detectTapGestures { seek((it.x / size.width).coerceIn(0f, 1f)) } }
            .pointerInput(Unit) {
                detectHorizontalDragGestures { change, _ ->
                    change.consume()
                    seek((change.position.x / size.width).coerceIn(0f, 1f))
                }
            },
    ) {
        val rest = Bone.copy(alpha = 0.4f)
        val mid = size.height / 2
        if (peaks == null) {
            val thick = 2.dp.toPx()
            drawRect(rest, Offset(0f, mid - thick / 2), Size(size.width, thick))
            drawRect(Warm, Offset(0f, mid - thick / 2), Size(size.width * progress, thick))
            return@Canvas
        }
        val step = size.width / peaks.size
        val thick = (step * 0.45f).coerceAtLeast(1.dp.toPx())
        peaks.forEachIndexed { i, peak ->
            val tall = (peak * size.height).coerceAtLeast(3.dp.toPx())
            drawRect(
                if ((i + 0.5f) / peaks.size <= progress) Warm else rest,
                Offset(i * step + (step - thick) / 2, mid - tall / 2), Size(thick, tall),
            )
        }
    }
}
