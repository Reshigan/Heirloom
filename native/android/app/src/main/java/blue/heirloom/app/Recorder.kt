package blue.heirloom.app

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.io.File
import java.io.FileInputStream
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** One recording that has not been sent. Held in memory only. */
class Take(val bytes: ByteArray, val levels: List<Double>?, val seconds: Int) {
    val type get() = "audio/mp4"
    val id = "take-${++made}"
    private companion object { var made = 0 }
}

/** A place for one recording: for a question, or for a reply. */
class Slot {
    var take by mutableStateOf<Take?>(null)
    /** What went wrong, or what the person should know about the take. */
    var note by mutableStateOf<String?>(null)
    var denied by mutableStateOf(false)
    fun clear() { take = null; note = null; denied = false }
}

/**
 * Records one voice, on the main thread, one at a time. The clock follows real
 * time, and leaving the app keeps what was said so far.
 */
class Recorder(private val context: Context, private val scope: CoroutineScope) {
    /** Where the voice being recorded will go. Null when nothing is being recorded. */
    var into by mutableStateOf<Slot?>(null); private set
    var seconds by mutableIntStateOf(0); private set
    /** Nothing loud enough to be speech for the last eight seconds. */
    var quiet by mutableStateOf(false); private set
    /** Loudness, ten times a second. Drawn as it grows. */
    val samples = ArrayList<Double>()

    private var recorder: MediaRecorder? = null
    private var file: ParcelFileDescriptor? = null
    private var ear: Job? = null
    private var began = 0L

    fun start(slot: Slot, maxSeconds: Int) {
        if (into != null) return
        slot.clear()
        samples.clear()
        seconds = 0
        quiet = false
        try {
            // The recorder needs a file. This one loses its name before the first word is
            // recorded: only the open handle reaches it, and it is gone when that closes,
            // even if the app is killed. The voice is never left lying on the phone.
            val path = File.createTempFile("voice", null, context.cacheDir)
            val fd = try { ParcelFileDescriptor.open(path, ParcelFileDescriptor.MODE_READ_WRITE) } finally { path.delete() }
            file = fd
            @Suppress("DEPRECATION")
            recorder = (if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else MediaRecorder()).apply {
                setAudioSource(MediaRecorder.AudioSource.MIC)
                // AAC in MP4: the one format every phone and browser can play.
                setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                setAudioChannels(1)
                setAudioSamplingRate(44_100)
                setAudioEncodingBitRate(48_000)
                setOutputFile(fd.fileDescriptor)
                prepare()
                start()
            }
        } catch (e: Exception) {
            drop()
            slot.note = "The microphone could not be started. Please try again, or write it instead."
            return
        }
        began = SystemClock.elapsedRealtime()
        into = slot
        ear = scope.launch {
            while (true) {
                delay(100)
                samples.add((recorder ?: break).maxAmplitude / 32768.0 / PEAK_OVER_MEAN)
                seconds = ((SystemClock.elapsedRealtime() - began) / 1000).toInt().coerceAtMost(maxSeconds)
                quiet = samples.size >= 80 && samples.subList(samples.size - 80, samples.size).max() < 0.008
                if (seconds >= maxSeconds) { stop(); break }
            }
        }
    }

    /** Ends the recording and keeps it. [byPhone] when the person did not ask for that. */
    fun stop(byPhone: Boolean = false) {
        val slot = into ?: return
        val took = try {
            recorder!!.stop()
            FileInputStream(file!!.fileDescriptor).run { channel.position(0); readBytes() }
        } catch (e: Exception) {
            ByteArray(0) // stopped before a single sound was written
        }
        if (took.isEmpty()) slot.note = "Nothing was recorded that time. Please try once more, or write it instead."
        else {
            slot.take = Take(took, toLevels(samples), ((SystemClock.elapsedRealtime() - began + 500) / 1000).toInt().coerceAtLeast(1))
            if (byPhone) slot.note = "The recording stopped by itself. What you said up to then is kept. Listen to it, then send it or record again."
        }
        drop()
    }

    /** Lets go of the microphone and of what was recorded. */
    fun drop() {
        ear?.cancel()
        ear = null
        recorder?.release()
        recorder = null
        file?.close()
        file = null
        into = null
    }

    private companion object {
        // The recorder reports the peak of each tenth of a second, where the web measures the
        // mean. In speech the peak is about four times the mean, so the same thresholds hold.
        // ponytail: a round figure for every phone; measure the decoded take if shapes ever look off.
        const val PEAK_OVER_MEAN = 4.0
    }
}

/** Say it, hear it, keep it or do it again. Nothing is sent until the screen around it says so. */
@Composable
fun SayIt(vm: AppViewModel, slot: Slot, label: String, maxSeconds: Int, send: @Composable () -> Unit = {}) {
    val context = LocalContext.current
    val allow = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { yes ->
        when {
            !yes -> { slot.clear(); slot.denied = true }
            slot.denied -> slot.denied = false // they tapped to allow it, not to record: the button to record is back
            else -> vm.record(slot, maxSeconds)
        }
    }
    if (vm.recorder.into === slot) return Live(vm.recorder, maxSeconds)
    slot.note?.let { Status(it); Gap(16) }
    val take = slot.take
    if (take != null) {
        Player(vm.deck, remember(take) { listOf(Track(take.id, take.levels) { take.bytes }) }, "Listen to it", seconds = take.seconds)
        send()
        Btn("Record it again", kind = Kind.Plain) { vm.deck.stop(); slot.clear() }
        return
    }
    val granted = { context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED }
    if (slot.denied) {
        Status("The microphone is switched off for Heirloom. Allow it with this button, or go on in writing.")
        Gap(16)
        Btn("Allow the microphone", Modifier.fillMaxWidth(), Kind.Ghost) {
            when {
                granted() -> slot.denied = false // allowed in the settings meanwhile
                // Android asks twice. After that only its settings can allow it.
                (context as? Activity)?.shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO) == true -> allow.launch(Manifest.permission.RECORD_AUDIO)
                else -> runCatching { context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))) }
            }
        }
        return
    }
    val focus = LocalFocusManager.current
    Btn(label, Modifier.fillMaxWidth(), Kind.Ghost) {
        focus.clearFocus() // or the keyboard, left open by the writing above, covers what comes next
        // Asked here and nowhere else: when they tap record.
        if (granted()) vm.record(slot, maxSeconds) else allow.launch(Manifest.permission.RECORD_AUDIO)
    }
}

/** The ripples of the voice being recorded, the clock, and one button. */
@Composable
private fun Live(rec: Recorder, maxSeconds: Int) {
    val view = LocalView.current
    val here = remember { BringIntoViewRequester() }
    DisposableEffect(Unit) {
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = false }
    }
    LaunchedEffect(Unit) { here.bringIntoView() } // the ripples and the way to stop, wherever this opens
    Column(Modifier.bringIntoViewRequester(here), horizontalAlignment = Alignment.CenterHorizontally) {
        // The word and the clock say it is recording. The ripples are not relied on to.
        // As the web's row: a 10dp amber dot (amber is a voice), then the word and the clock in Fraunces 24.
        val row = Title.copy(fontSize = 24.sp, lineHeight = 30.sp)
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(10.dp).background(Warm, CircleShape))
            BasicText("Recording", Modifier.padding(start = 10.dp).weight(1f).semantics { liveRegion = LiveRegionMode.Polite }, row)
            BasicText(clock(rec.seconds), style = row.copy(fontFeatureSettings = "tnum"))
        }
        VoiceShape(null, live = rec.samples)
        if (rec.quiet) Status("I cannot hear you yet. Hold the phone a little closer.")
        else BasicText("The lines move when your phone hears you.", style = Quiet.copy(textAlign = TextAlign.Center))
        if (maxSeconds > 60 && rec.seconds >= maxSeconds - 60) Status("One minute left. Finish what you are saying, then tap the button.")
        Gap(16)
        Btn("I am finished", Modifier.fillMaxWidth()) { rec.stop() }
    }
}
