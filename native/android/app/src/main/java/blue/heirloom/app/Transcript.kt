package blue.heirloom.app

import android.content.Context
import android.content.Intent
import android.media.AudioFormat
import android.media.MediaDataSource
import android.os.Build
import android.os.Bundle
import android.os.ParcelFileDescriptor
import android.speech.RecognitionListener
import android.speech.RecognitionSupport
import android.speech.RecognitionSupportCallback
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.annotation.RequiresApi
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.ShortBuffer
import java.util.Locale
import kotlin.concurrent.thread
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Writing a spoken answer down, on this phone. The recording is decoded here
 * and handed to the platform's on-device recogniser through a pipe, never the
 * microphone and never a network recogniser. Nothing here logs or writes a file.
 */

/** The server's limit on the words, counted as it counts them: UTF-16 units. */
const val MAX_TRANSCRIPT = 6000

/** What the recogniser is fed: 16 kHz, mono, 16-bit. */
const val RATE = 16_000

/**
 * How many times faster than it was spoken the recording is fed to the recogniser.
 * Fed all at once, the recogniser drops whole sentences without saying so.
 */
// ponytail: twice as fast held every word on the emulator, and so did four times; a slow
// phone may need 1. Lower this if words go missing, at the cost of a longer wait.
const val SPEED = 2

/** Trims, and cuts to [max] UTF-16 units without leaving half a character at the end. */
fun capWords(s: String, max: Int = MAX_TRANSCRIPT): String {
    val t = s.trim()
    if (t.length <= max) return t
    return t.substring(0, if (t[max - 1].isHighSurrogate()) max - 1 else max).trimEnd()
}

/** The installed language pack to use for the [device] language: its own, else another of the same language. */
fun packFor(device: String, installed: List<String>): String? =
    installed.firstOrNull { it.equals(device, ignoreCase = true) }
        ?: installed.firstOrNull { it.substringBefore('-').equals(device.substringBefore('-'), ignoreCase = true) }

/** Folds 16-bit samples of any rate and channel count into 16 kHz mono, a run at a time. */
// ponytail: averages or repeats whole samples, with no filter. Enough for a speech
// recogniser; use a real resampler if the words come out worse than the recording sounds.
class Pcm16k {
    private var out = ShortArray(RATE * 60)
    private var n = 0
    private var sum = 0
    private var count = 0
    private var due = 0

    fun add(samples: ShortBuffer, rate: Int, channels: Int) {
        while (samples.remaining() >= channels) {
            var frame = 0
            repeat(channels) { frame += samples.get() }
            sum += frame / channels
            count++
            due += RATE
            if (due < rate) continue
            val s = (sum / count).toShort()
            while (due >= rate) {
                if (n == out.size) out = out.copyOf(n * 2)
                out[n++] = s
                due -= rate
            }
            sum = 0
            count = 0
        }
    }

    fun samples(): ShortArray = out.copyOf(n)
}

/** Blocking. The recording in [source] as 16 kHz mono, or null when [decode] gives nothing. */
// ponytail: the whole recording is held as samples, about 2 MB a minute. Fine for
// answers of a few minutes; decode into the pipe as it goes if hour-long ones arrive.
fun pcm16k(source: MediaDataSource, alive: () -> Boolean): ShortArray? {
    val pcm = Pcm16k()
    decode(source, alive, pcm::add) ?: return null
    return pcm.samples()
}

private fun listenTo(language: String) = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
    .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
    .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
    .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)

/**
 * Main thread. The language this phone can write down by itself, or null: the
 * phone is too old to be fed a recording, has no on-device recogniser, or has
 * no language pack for the device language.
 */
suspend fun onDeviceLanguage(context: Context): String? {
    if (Build.VERSION.SDK_INT < 33 || !SpeechRecognizer.isOnDeviceRecognitionAvailable(context)) return null
    val device = Locale.getDefault().toLanguageTag()
    return withTimeoutOrNull(5_000) {
        suspendCancellableCoroutine { c ->
            val r = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
            c.invokeOnCancellation { r.destroy() }
            r.checkRecognitionSupport(listenTo(device), context.mainExecutor, object : RecognitionSupportCallback {
                override fun onSupportResult(support: RecognitionSupport) {
                    r.destroy()
                    if (c.isActive) c.resume(packFor(device, support.installedOnDeviceLanguages))
                }
                override fun onError(error: Int) {
                    r.destroy()
                    if (c.isActive) c.resume(null)
                }
            })
        }
    }
}

/**
 * Main thread. The words spoken in [pcm] (16 kHz mono), from the on-device
 * recogniser only. Null when it hears no words or gives up.
 */
@RequiresApi(33)
suspend fun recognise(context: Context, pcm: ShortArray, language: String): String? {
    val (read, write) = ParcelFileDescriptor.createPipe()
    // Runs until the recogniser has been fed it all, or the pipe is closed under it.
    thread {
        try {
            val bytes = ByteBuffer.allocate(pcm.size * 2).order(ByteOrder.LITTLE_ENDIAN).apply { asShortBuffer().put(pcm) }.array()
            ParcelFileDescriptor.AutoCloseOutputStream(write).use {
                // A tenth of a second at a time.
                for (at in bytes.indices step RATE / 5) {
                    it.write(bytes, at, minOf(RATE / 5, bytes.size - at))
                    it.flush()
                    Thread.sleep(100L / SPEED)
                }
            }
        } catch (e: IOException) { /* the recogniser stopped reading */ }
    }
    val said = ArrayList<String>()
    try {
        // Gives up half a minute after the recording would have ended at its own speed, keeping what was heard.
        withTimeoutOrNull(pcm.size / RATE * 1000L + 30_000) {
            suspendCancellableCoroutine { c ->
                val r = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
                c.invokeOnCancellation { r.destroy() }
                fun done() {
                    r.destroy()
                    if (c.isActive) c.resume(Unit)
                }
                fun take(results: Bundle?) {
                    results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.takeIf { it.isNotBlank() }?.let { said.add(it.trim()) }
                }
                r.setRecognitionListener(object : RecognitionListener {
                    // A long answer comes a sentence or so at a time.
                    override fun onSegmentResults(results: Bundle) = take(results)
                    override fun onEndOfSegmentedSession() = done()
                    override fun onResults(results: Bundle?) { take(results); done() }
                    override fun onError(error: Int) = done()
                    override fun onReadyForSpeech(params: Bundle?) {}
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {}
                    override fun onPartialResults(partialResults: Bundle?) {}
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })
                r.startListening(
                    listenTo(language)
                        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, read)
                        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
                        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, RATE)
                        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
                        .putExtra(RecognizerIntent.EXTRA_ENABLE_FORMATTING, RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY)
                        // Without this the recogniser stops at the first pause.
                        .putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_AUDIO_SOURCE),
                )
            }
        }
    } finally {
        read.close()
    }
    return said.joinToString(" ").ifEmpty { null }
}
