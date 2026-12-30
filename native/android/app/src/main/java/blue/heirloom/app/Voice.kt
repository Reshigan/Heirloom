package blue.heirloom.app

import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaDataSource
import android.media.MediaExtractor
import android.media.MediaFormat
import java.nio.ByteOrder
import java.nio.ShortBuffer
import kotlin.math.sqrt

/** Reading a recording from memory: to play it, to measure it, and to write it down. Nothing here logs or writes. */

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

/** The shape of a recording that came without one, and how long it ran. */
class Measured(val levels: List<Double>?, val durationMs: Int)

/** Blocking. Null when [decode] gives nothing. */
// ponytail: decodes the whole recording once, about a second per several minutes of speech.
// Fine for answers of a few minutes; measure while playing if hour-long recordings arrive.
fun measure(source: MediaDataSource, alive: () -> Boolean): Measured? {
    val loud = ArrayList<Double>()
    val us = decode(source, alive) { samples, _, _ ->
        val n = samples.remaining().coerceAtLeast(1)
        var sum = 0.0
        while (samples.hasRemaining()) (samples.get() / 32768.0).let { sum += it * it }
        loud.add(sqrt(sum / n))
    } ?: return null
    return Measured(toLevels(loud), (us / 1000).toInt())
}
