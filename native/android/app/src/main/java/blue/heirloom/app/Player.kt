package blue.heirloom.app

import android.media.AudioAttributes
import android.media.MediaPlayer
import android.net.Uri
import android.provider.DocumentsContract
import android.util.LruCache
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** One recording. [load] blocks; it fetches and opens the bytes, just before they are needed. */
class Track(val id: String, val levels: List<Double>?, val load: () -> ByteArray)

enum class Sound { None, Loading, Ready, Failed }

fun clock(s: Int) = "${s / 60}:${(s % 60).toString().padStart(2, '0')}"

/**
 * The one player of the app, so two voices are never heard at once. It holds a
 * recording, or several in a row, in memory only. The first sound always
 * follows a tap.
 */
class Deck(private val scope: CoroutineScope, private val onOver: (id: String, heard: Boolean) -> Unit) {
    /** The recordings on the deck. A screen asks whether they are its own by their ids. */
    private var tracks by mutableStateOf<List<Track>>(emptyList())
    var index by mutableIntStateOf(0); private set
    var sound by mutableStateOf(Sound.None); private set
    var playing by mutableStateOf(false); private set
    /** Tapped before the recording was ready: it plays as soon as it is. */
    var wanted by mutableStateOf(false); private set
    /** Playing has begun, and has not reached the end. */
    private var midway by mutableStateOf(false)
    val measured = mutableStateMapOf<String, Measured>()

    private var player: MediaPlayer? = null
    // Bumped on every load and stop, so work started for a recording that has
    // since been put away can tell, and throw its result away.
    private var turn = 0
    // Opened recordings, so hearing one again does not fetch it again.
    private val opened = object : LruCache<String, ByteArray>(24 shl 20) {
        override fun sizeOf(key: String, value: ByteArray) = value.size
    }

    fun has(list: List<Track>) = tracks.isNotEmpty() && tracks.size == list.size && tracks[0].id == list[0].id
    fun bytes(id: String): ByteArray? = opened[id]

    /** The one control: plays [list], or pauses it, or goes on. */
    fun tap(list: List<Track>) {
        if (!has(list)) {
            wanted = true
            return put(list)
        }
        when (sound) {
            Sound.Ready -> toggle()
            Sound.Loading -> wanted = !wanted
            else -> { wanted = true; load(index) }
        }
    }

    /** Fetches [list] ahead of the tap. */
    fun put(list: List<Track>) {
        letGo()
        tracks = list
        load(0)
    }

    private fun load(at: Int) {
        letGo()
        index = at
        val track = tracks[at]
        val mine = ++turn
        sound = Sound.Loading
        scope.launch {
            val ready = try {
                withContext(Dispatchers.IO) {
                    val bytes = opened[track.id] ?: track.load()
                    val mp = MediaPlayer()
                    try {
                        mp.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                        mp.setDataSource(Recorded(bytes))
                        mp.prepare()
                        bytes to mp
                    } catch (e: Exception) {
                        mp.release()
                        throw e
                    }
                }
            } catch (e: Exception) {
                null
            }
            if (mine != turn) {
                ready?.second?.release()
                return@launch
            }
            if (ready == null) {
                sound = Sound.Failed
                wanted = false
                over(heard = false) // nothing to wait for: let the rest of the screen through
                return@launch
            }
            val (bytes, mp) = ready
            opened.put(track.id, bytes)
            player = mp
            // Playing again starts from the beginning by itself. No seek back: a recording
            // that cannot seek (fragmented MP4) answers it with an error, and an unhandled
            // error calls this listener again, without end.
            mp.setOnCompletionListener { ended() }
            mp.setOnErrorListener { _, _, _ -> playing = false; midway = false; sound = Sound.Failed; over(heard = false); true }
            sound = Sound.Ready
            if (wanted) toggle()
            if (track.id !in measured && (track.levels == null || mp.duration <= 0)) {
                withContext(Dispatchers.Default) { measure(Recorded(bytes)) { isActive && mine == turn } }
                    // One that cannot be measured is known too: it is its dot, and is not tried again.
                    .let { if (isActive && mine == turn) measured[track.id] = it ?: Measured(null, 0) }
            }
        }
    }

    private fun toggle() {
        val p = player ?: return
        wanted = false
        if (playing) {
            p.pause()
            playing = false
            over(heard = false) // stopped part way is not the same as heard
        } else {
            p.start()
            playing = true
            midway = true
        }
    }

    private fun ended() {
        playing = false
        midway = false
        if (index + 1 < tracks.size) {
            wanted = true
            return load(index + 1)
        }
        over()
        if (tracks.size > 1) load(0)
    }

    /** The voice finished, was stopped, or cannot be played. Nobody is ever left waiting. */
    private fun over(heard: Boolean = true) = onOver(tracks[index].id, heard)

    fun pause() {
        wanted = false
        if (playing) toggle()
    }

    private fun letGo() {
        turn++
        player?.release()
        player = null
        playing = false
        midway = false
    }

    /** Puts the recording away. */
    fun stop() {
        letGo()
        wanted = false
        tracks = emptyList()
        index = 0
        sound = Sound.None
    }

    /** Puts it away, and forgets every opened recording. */
    fun clear() {
        stop()
        opened.evictAll()
        measured.clear()
    }

    /** The answer playing now and how loud it is at this moment, for the water. Answers are the tracks named "a-" and their link. */
    fun speaking(): Pair<String, Double> {
        val track = tracks.getOrNull(index)?.takeIf { playing && it.id.startsWith("a-") } ?: return "" to 0.0
        return track.id.removePrefix("a-") to (track.levels?.getOrNull(((progress() ?: 0.0) * 64).toInt().coerceAtMost(63)) ?: 0.6)
    }

    /** Position and length in milliseconds. Length is 0 when nothing says. */
    fun position(): Pair<Int, Int> {
        val p = player ?: return 0 to 0
        return (if (midway) p.currentPosition else 0) to (p.duration.takeIf { it > 0 } ?: measured[tracks[index].id]?.durationMs ?: 0)
    }

    /** 0 to 1 while a voice is under way, playing or paused. Null before it and after it. */
    fun progress(): Double? = if (!midway) null else position().let { (at, whole) -> if (whole > 0) (at.toDouble() / whole).coerceIn(0.0, 1.0) else 0.0 }
}

/** Offers the recording as a file, named so, in the format it really is. */
class Save(val name: String, val type: String?)

fun fileName(save: Save): String {
    val ending = when ((save.type ?: "").substringBefore(';')) {
        "audio/mp4", "audio/m4a", "audio/x-m4a" -> "m4a"
        "audio/aac" -> "aac"
        "audio/ogg" -> "ogg"
        "audio/mpeg" -> "mp3"
        "audio/wav", "audio/x-wav" -> "wav"
        else -> "webm"
    }
    return save.name.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "").trim().take(60).trim().ifEmpty { "voice" } + "." + ending
}

/** One voice, or several in a row, with one large button. */
@Composable
fun Player(
    deck: Deck, tracks: List<Track>, play: String, modifier: Modifier = Modifier, pause: String = "Pause",
    primary: Boolean = false, small: Boolean = false, seconds: Int = 0, save: Save? = null,
) {
    val on = deck.has(tracks)
    val track = tracks[if (on) deck.index.coerceAtMost(tracks.lastIndex) else 0]
    val moving = on && deck.playing
    val haptic = LocalHapticFeedback.current
    val shape = @Composable {
        VoiceShape(
            track.levels ?: deck.measured[track.id]?.levels, small = small, moving = moving, progress = { if (on) deck.progress() else null },
            pending = on && track.levels == null && track.id !in deck.measured && deck.sound != Sound.Failed,
        )
    }
    val controls: @Composable (Modifier) -> Unit = { m ->
        Column(m) {
            Btn(if (moving) pause else play, Modifier.fillMaxWidth(), if (primary) Kind.Solid else Kind.Ghost) {
                haptic.performHapticFeedback(HapticFeedbackType.ContextClick)
                deck.tap(tracks)
            }
            if (on && deck.sound == Sound.Failed) Status("The recording could not be opened. Check your connection and try again.")
            else if (on && deck.wanted) {
                ProgressLine()
                BasicText("Getting the recording…", style = Quiet)
            } else if (on || seconds > 0) {
                val at by produceState(0 to 0, on, deck.sound, moving, track.id, deck.measured[track.id]) {
                    value = if (on) deck.position() else 0 to 0
                    while (moving) {
                        delay(200)
                        value = deck.position()
                    }
                }
                val whole = if (at.second > 0) at.second / 1000 else seconds
                BasicText(clock(at.first / 1000) + if (whole > 0) " / ${clock(whole)}" else "", Modifier.padding(top = 10.dp), Quiet.copy(fontFeatureSettings = "tnum"))
            }
            // A recording that did not open offers nothing but the button above, which tries again.
            if (save != null && !(on && deck.sound == Sound.Failed)) SaveFile(deck, track, save)
        }
    }
    if (small) Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        shape()
        controls(Modifier.weight(1f).padding(start = 16.dp))
    } else Column(modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        shape()
        Gap(16)
        controls(Modifier.fillMaxWidth())
    }
}

/** The phone's own "save as". The member chooses the place, and the app needs no permission. */
@Composable
private fun SaveFile(deck: Deck, track: Track, save: Save) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val note = androidx.compose.runtime.remember(track.id) { mutableStateOf<String?>(null) }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument(save.type?.substringBefore(';') ?: "audio/webm")) { to: Uri? ->
        if (to != null) scope.launch {
            note.value = try {
                withContext(Dispatchers.IO) {
                    val bytes = deck.bytes(track.id) ?: track.load()
                    context.contentResolver.openOutputStream(to)!!.use { it.write(bytes) }
                }
                "Saved."
            } catch (e: Exception) {
                // An empty file with this name would pass for the voice.
                withContext(Dispatchers.IO) { runCatching { DocumentsContract.deleteDocument(context.contentResolver, to) } }
                "The recording was not saved. Please try again."
            }
        }
    }
    Btn("Save this recording", kind = Kind.Plain) {
        note.value = null
        runCatching { pick.launch(fileName(save)) }.onFailure { note.value = "This phone has no place to save files." }
    }
    note.value?.let { Status(it) }
}
