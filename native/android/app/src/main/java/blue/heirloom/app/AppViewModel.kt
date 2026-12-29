package blue.heirloom.app

import android.app.Application
import android.content.Context
import android.media.MediaPlayer
import android.os.Build
import androidx.compose.foundation.ScrollState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import java.security.GeneralSecurityException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** One of the member's asks. key, question and toName are null when this device cannot open it. */
data class MyAsk(
    val id: String,
    val token: String,
    val key: String?,
    val question: String?,
    val toName: String?,
    val answeredAt: String?,
    val createdAt: String,
    val replies: Int,
    val hasAudio: Boolean = false,
    /** Its spoken answer has been written down. The words themselves are opened with the answer. */
    val written: Boolean = false,
) {
    val share: Share? get() = if (key != null && question != null && toName != null) Share(AskCrypto.link(token, key), toName, question) else null
}

data class Share(val url: String, val toName: String, val question: String) {
    val text: String get() = "$toName, I have a question for you: \"$question\" Tap the link and just talk. I would love to hear your answer. $url"
    /** For passing an answer on to the family. The link carries the key, which is the point. */
    val family: String get() = "Listen to $toName: $question $url"
}

data class Reply(val name: String, val body: String)

data class OpenAsk(
    val question: String,
    val toName: String,
    val fromName: String,
    val answered: Boolean,
    val answerText: String?,
    val hasAudio: Boolean,
    val audioType: String?,
    val replies: List<Reply>,
    /** The words of a spoken answer, written down on a member's phone. */
    val transcript: String? = null,
)

/** One answered question in the book. */
data class BookPage(val ask: MyAsk, val open: OpenAsk)

enum class Audio { None, Loading, Ready, Failed }

// org.json's optString turns a JSON null into the text "null".
private fun JSONObject.str(name: String): String? = if (isNull(name)) null else getString(name)
private fun <T> JSONArray.mapObjects(f: (JSONObject) -> T): List<T> = (0 until length()).map { f(getJSONObject(it)) }

/** True when [e] is what opening sealed text or bytes with the wrong key, or none, throws. Anything else is a failure to load. */
internal fun cannotDecrypt(e: Exception) = e is GeneralSecurityException || e is IllegalArgumentException

class AppViewModel(app: Application) : AndroidViewModel(app) {
    private val store = Store.of(app)
    private val api = Api(store) { viewModelScope.launch(Dispatchers.Main) { clearSession() } }
    // Which answers have been heard on this phone. Plain preferences, not the sealed Store:
    // ask ids are not secret, and a Store that cannot be opened must not take this with it.
    // ponytail: ids of removed asks stay in the set. A few bytes each; prune if it ever matters.
    private val local = app.getSharedPreferences("heirloom-local", Context.MODE_PRIVATE)

    private suspend fun <T> io(block: () -> T): T = withContext(Dispatchers.IO) { block() }
    private fun said(e: Exception, fallback: String): String =
        (e as? ApiException)?.message?.takeIf { it.isNotBlank() } ?: fallback

    init {
        // Builds up to 2.0 kept the open recording in a file here. Recordings now stay in memory.
        // ponytail: looks on every start; drop this once no 2.0 installs remain.
        app.cacheDir.listFiles { f -> f.name.startsWith("answer-audio") }?.forEach { it.delete() }
    }

    /** The saved session and keys could not be opened. They are kept as they are, and nothing else is shown. */
    val storeBroken: Boolean get() = store.broken

    // ── session ─────────────────────────────────────────────────────────────

    var signedIn by mutableStateOf(store.token != null); private set
    var authBusy by mutableStateOf(false); private set
    var authError by mutableStateOf<String?>(null)
    /** Set while sign-in is waiting for a two-factor code. */
    var tempToken by mutableStateOf<String?>(null)
    /** One line on the sign-in screen, after the account is deleted. */
    var notice by mutableStateOf<String?>(null); private set

    fun signIn(email: String, password: String) = auth("Invalid email or password.") {
        api.call("POST", "/auth/login", JSONObject().put("email", email.trim()).put("password", password))
    }

    fun verifyCode(code: String) = auth("That code did not work. Please try again.") {
        api.call("POST", "/auth/verify-2fa", JSONObject().put("tempToken", tempToken).put("code", code.trim()))
    }

    fun signUp(email: String, password: String, firstName: String, lastName: String) = auth("Your account could not be created. Please try again.") {
        api.call(
            "POST", "/auth/register",
            JSONObject().put("email", email.trim()).put("password", password)
                .put("firstName", firstName.trim()).put("lastName", lastName.trim())
                .put("acceptedTerms", true).put("source", "android"),
        )
    }

    private fun auth(fallback: String, request: () -> JSONObject) {
        if (authBusy) return
        authBusy = true
        authError = null
        notice = null
        viewModelScope.launch {
            try {
                val r = io {
                    request().also {
                        if (!it.optBoolean("requiresTwoFactor")) {
                            store.setSession(it.getString("token"), it.getString("refreshToken"), it.optJSONObject("user")?.str("firstName"))
                        }
                    }
                }
                if (r.optBoolean("requiresTwoFactor")) {
                    tempToken = r.getString("tempToken")
                } else {
                    tempToken = null
                    signedIn = true
                    loadAsks()
                }
            } catch (e: Exception) {
                authError = said(e, if (e is ApiException) fallback else OFFLINE)
            } finally {
                authBusy = false
            }
        }
    }

    /** The member's own first name, as their relative will see it. */
    val firstName: String get() = store.firstName.orEmpty()

    fun signOut() {
        forgetReminders()
        val token = store.token
        store.signOut()
        clearSession()
        if (token != null) viewModelScope.launch { io { api.logout(token) } }
    }

    var deleting by mutableStateOf(false)
    var deleteBusy by mutableStateOf(false); private set
    var deleteError by mutableStateOf<String?>(null)

    /** Deletes the account for good. On success this device forgets the session and every ask key. */
    fun deleteAccount(password: String) {
        if (deleteBusy) return
        deleteBusy = true
        deleteError = null
        val mine = session
        viewModelScope.launch {
            try {
                io {
                    api.deleteAccount(password)
                    store.clear()
                }
                forgetReminders()
                local.edit().clear().apply()
                heard = emptySet()
                clearSession()
                notice = "Your account has been deleted."
            } catch (e: Exception) {
                // A session that had really lapsed has already returned to sign-in.
                if (mine == session) deleteError = said(e, if (e is ApiException) "Your account could not be deleted. Please try again." else OFFLINE)
            } finally {
                deleteBusy = false
            }
        }
    }

    // Bumped whenever the session ends, so work started for one member can tell,
    // and never shows its result to whoever signs in next.
    private var session = 0

    private fun clearSession() {
        session++
        closeAnswer()
        closeBook()
        deleting = false
        deleteError = null
        removeFailed = null
        signedIn = false
        asks = null
        fresh = null
        toName = ""
        question = ""
        replyName = ""
    }

    // ── heard, and the reminder ─────────────────────────────────────────────

    var heard by mutableStateOf(local.getStringSet("heard", null).orEmpty().toSet()); private set
    /** Whether the open answer had been heard before this visit. */
    var heardBefore by mutableStateOf(false); private set

    /** The open answer is being heard, or read. The first time, the reminder to ask again is set. */
    private fun markHeard() {
        val ask = current ?: return
        if (ask.id in heard) return
        heard = heard + ask.id
        local.edit().putStringSet("heard", heard).apply()
        AnswerCheck.heard(getApplication(), ask.id)
        ask.toName?.let { Reminder.set(getApplication(), it) }
    }

    private fun forgetReminders() {
        AnswerCheck.stop(getApplication())
        asks.orEmpty().mapNotNull { it.toName }.distinct().forEach { Reminder.cancel(getApplication(), it) }
    }

    /** Back to the ask form with [name] filled in: from an answer, or from the reminder. */
    fun askAgain(name: String) {
        closeAnswer()
        closeBook()
        deleting = false
        fresh = null
        toName = name.trim().take(MAX_NAME)
        viewModelScope.launch { homeScroll.scrollTo(0) }
        loadAsks()
    }

    // ── asking ──────────────────────────────────────────────────────────────

    val homeScroll = ScrollState(0)
    var toName by mutableStateOf("")
    var question by mutableStateOf("")
    var sending by mutableStateOf(false); private set
    var askError by mutableStateOf<String?>(null); private set
    var fresh by mutableStateOf<Share?>(null)
    var prompts by mutableStateOf<List<String>>(emptyList()); private set

    var asks by mutableStateOf<List<MyAsk>?>(null); private set
    var asksLoading by mutableStateOf(false); private set
    var asksFailed by mutableStateOf(false); private set

    fun loadPrompts() {
        if (prompts.isNotEmpty()) return
        viewModelScope.launch {
            try {
                prompts = io {
                    api.call("GET", "/threads/starter-prompts?audience=parent", auth = true).getJSONArray("prompts")
                        .mapObjects { it.getString("prompt_text") }.take(4)
                }
            } catch (e: Exception) { /* the form works without them */ }
        }
    }

    // A reload asked for while one is in flight runs once that one lands: the
    // one in flight may have read the list before the change that asked.
    private var asksAgain = false

    fun loadAsks() {
        if (!signedIn) return
        if (asksLoading) {
            asksAgain = true
            return
        }
        asksLoading = true
        val mine = session
        viewModelScope.launch {
            try {
                val loaded = io {
                    api.call("GET", "/asks", auth = true).getJSONArray("asks").mapObjects { a ->
                        val id = a.getString("id")
                        val locked = MyAsk(id, a.getString("token"), null, null, null, a.str("answeredAt"), a.getString("createdAt"), a.optInt("replies"), a.optBoolean("hasAudio"), !a.isNull("transcript"))
                        val key = store.askKey(id) ?: return@mapObjects locked
                        try {
                            locked.copy(key = key, question = AskCrypto.openText(key, a.getString("question")), toName = AskCrypto.openText(key, a.getString("toName")))
                        } catch (e: Exception) {
                            locked
                        }
                    }
                }
                if (mine == session) {
                    asks = loaded
                    AnswerCheck.seen(getApplication(), loaded)
                    asksFailed = false
                }
            } catch (e: Exception) {
                if (mine == session) asksFailed = true
            } finally {
                asksLoading = false
                if (asksAgain) {
                    asksAgain = false
                    loadAsks()
                }
            }
        }
    }

    fun create() {
        val plainQuestion = question.trim().take(MAX_QUESTION)
        val plainName = toName.trim().take(MAX_NAME)
        if (sending || plainQuestion.isEmpty() || plainName.isEmpty()) return
        sending = true
        askError = null
        val mine = session
        viewModelScope.launch {
            try {
                val made = io {
                    val key = AskCrypto.newKey()
                    val ask = api.call(
                        "POST", "/asks",
                        JSONObject().put("question", AskCrypto.sealText(key, plainQuestion)).put("toName", AskCrypto.sealText(key, plainName)),
                        auth = true,
                    ).getJSONObject("ask")
                    store.rememberAskKey(ask.getString("id"), key)
                    Share(AskCrypto.link(ask.getString("token"), key), plainName, plainQuestion)
                }
                // Asked again before the reminder: it is no longer wanted.
                Reminder.cancel(getApplication(), plainName)
                if (mine == session) {
                    fresh = made
                    question = ""
                    homeScroll.scrollTo(0) // "Ready for …", the card and the send button, from the top
                    loadAsks()
                }
            } catch (e: Exception) {
                if (mine == session) askError = said(e, "That did not save. Please try again.")
            } finally {
                sending = false
            }
        }
    }

    /** The id of an ask whose removal did not go through. */
    var removeFailed by mutableStateOf<String?>(null); private set

    fun remove(id: String) {
        removeFailed = null
        val mine = session
        viewModelScope.launch {
            try {
                io {
                    api.call("DELETE", "/asks/$id", auth = true)
                    store.forgetAskKey(id)
                }
            } catch (e: Exception) {
                if (mine == session) removeFailed = id
            }
            if (mine == session) loadAsks()
        }
    }

    // ── one answer ──────────────────────────────────────────────────────────

    var current by mutableStateOf<MyAsk?>(null); private set
    var open by mutableStateOf<OpenAsk?>(null); private set
    var openFailed by mutableStateOf(false); private set
    var audio by mutableStateOf(Audio.None); private set
    var playing by mutableStateOf(false); private set
    /** Listen was tapped before the recording was ready: it plays as soon as it is. */
    var wantPlay by mutableStateOf(false); private set
    /** Playback has begun at least once on this visit, and has run to its end. */
    var started by mutableStateOf(false); private set
    var ended by mutableStateOf(false); private set
    /** The recording's measured sound. Null while it is measured, and when it cannot be. Memory only. */
    var voice by mutableStateOf<Voice?>(null); private set
    private var measuring: Job? = null
    var replyName by mutableStateOf("")
    var replyBody by mutableStateOf("")
    var replySending by mutableStateOf(false); private set
    var replyError by mutableStateOf<String?>(null); private set

    private var player: MediaPlayer? = null
    // Bumped on every open and close, so work started for an answer that has
    // since been closed can tell, and throw its result away.
    private var visit = 0

    /** Blocking. Fetches one ask and opens it with its key. */
    private fun fetch(token: String, key: String): OpenAsk {
        val s = api.call("GET", "/asks/public/$token")
        return OpenAsk(
            question = AskCrypto.openText(key, s.getString("question")),
            toName = AskCrypto.openText(key, s.getString("toName")),
            fromName = s.optString("fromName"),
            answered = !s.isNull("answeredAt"),
            answerText = s.str("answerText")?.let { AskCrypto.openText(key, it) },
            hasAudio = s.optBoolean("hasAudio"),
            audioType = s.str("audioType"),
            replies = s.getJSONArray("replies").mapObjects {
                Reply(AskCrypto.openText(key, it.getString("name")), AskCrypto.openText(key, it.getString("body")))
            },
            transcript = s.str("transcript")?.let { AskCrypto.openText(key, it) },
        )
    }

    fun openAnswer(ask: MyAsk) {
        if (ask.key == null) return
        closeAnswer()
        current = ask
        heardBefore = ask.id in heard
        if (replyName.isEmpty()) replyName = store.firstName.orEmpty()
        loadAnswer()
    }

    fun loadAnswer() {
        val ask = current ?: return
        val key = ask.key ?: return
        val mine = visit
        openFailed = false
        viewModelScope.launch {
            val loaded = try {
                io { fetch(ask.token, key) }
            } catch (e: Exception) {
                null
            }
            if (mine != visit) return@launch
            if (loaded == null) {
                if (open == null) openFailed = true
                return@launch
            }
            open = loaded
            if (loaded.answered && !loaded.hasAudio) markHeard() // a typed answer is heard when it is read
            if (loaded.hasAudio && canWrite != true) launch {
                val found = onDeviceLanguage(getApplication())
                language = found
                canWrite = found != null
            }
            if (!loaded.hasAudio || audio == Audio.Loading || audio == Audio.Ready) return@launch

            audio = Audio.Loading
            val made = try {
                io {
                    // Held in memory only. The player and the measuring each read it through their own source.
                    val plain = AskCrypto.openBytes(key, api.bytes("/asks/public/${ask.token}/audio"))
                    val mp = MediaPlayer()
                    try {
                        plain to mp.apply { setDataSource(Recorded(plain)); prepare() }
                    } catch (e: Exception) {
                        mp.release()
                        throw e
                    }
                }
            } catch (e: Exception) {
                null
            }
            if (mine != visit) {
                made?.second?.release()
                return@launch
            }
            if (made == null) {
                audio = Audio.Failed
                wantPlay = false
                return@launch
            }
            player = made.second.apply {
                // The line stays full at the end; playing again starts from the beginning by itself.
                // No seek back: a recording that cannot seek (fragmented MP4) answered it with an
                // error, and an unhandled error calls this listener again, without end.
                setOnCompletionListener { playing = false; ended = true }
                setOnErrorListener { _, _, _ -> playing = false; ended = true; true }
            }
            audio = Audio.Ready
            if (wantPlay) togglePlay()
            val plain = made.first
            recording = plain
            measuring = launch {
                val measured = withContext(Dispatchers.Default) { measure(Recorded(plain)) { isActive } }
                if (mine == visit) voice = measured
            }
        }
    }

    /** Releases the player, and with it the decrypted recording. */
    fun closeAnswer() {
        visit++
        measuring?.cancel()
        measuring = null
        voice = null
        player?.release()
        player = null
        playing = false
        wantPlay = false
        started = false
        ended = false
        audio = Audio.None
        writer?.cancel()
        writer = null
        recording = null
        writing = false
        words = null
        wordsNote = null
        current = null
        open = null
        openFailed = false
        replyBody = ""
        replyError = null
    }

    /** The one control: plays, pauses, and before the recording is ready asks for it and plays it when it comes. */
    fun listen() {
        when (audio) {
            Audio.Ready -> togglePlay()
            Audio.Failed -> { wantPlay = true; loadAnswer() }
            else -> wantPlay = true
        }
    }

    private fun togglePlay() {
        val p = player ?: return
        wantPlay = false
        if (playing) p.pause() else p.start()
        playing = !playing
        if (playing) {
            started = true
            markHeard()
        }
    }

    fun pausePlayback() {
        if (playing) togglePlay()
    }

    /** Position and length in milliseconds. Length is 0 when neither the recording nor measuring it says. */
    fun playback(): Pair<Int, Int> {
        val p = player ?: return 0 to 0
        return p.currentPosition to (p.duration.takeIf { it > 0 } ?: voice?.durationMs ?: 0)
    }

    /** Moves to [fraction] (0..1) of the way through. Does nothing while the length is unknown. */
    fun seek(fraction: Float) {
        val length = playback().second
        if (length > 0) player?.seekTo((fraction.coerceIn(0f, 1f) * length).toInt())
    }

    fun sendReply() {
        val ask = current ?: return
        val key = ask.key ?: return
        val name = replyName.trim().take(MAX_NAME)
        val body = replyBody.trim().take(MAX_REPLY)
        if (replySending || name.isEmpty() || body.isEmpty()) return
        val mine = visit
        replySending = true
        replyError = null
        viewModelScope.launch {
            try {
                io {
                    api.call(
                        "POST", "/asks/public/${ask.token}/replies",
                        JSONObject().put("name", AskCrypto.sealText(key, name)).put("body", AskCrypto.sealText(key, body)),
                    )
                }
                if (mine == visit) {
                    replyBody = ""
                    loadAnswer()
                }
            } catch (e: Exception) {
                if (mine == visit) replyError = "Your reply did not send. Please try again."
            } finally {
                replySending = false
            }
        }
    }

    // ── writing a spoken answer down ────────────────────────────────────────

    /** Null until known. False when this phone cannot write a recording down by itself. */
    var canWrite by mutableStateOf<Boolean?>(null); private set
    private var language: String? = null
    /** The open answer's decrypted recording, kept for writing it down. Memory only. */
    private var recording: ByteArray? = null
    /** The words being corrected or typed. Null while that editor is closed. */
    var words by mutableStateOf<String?>(null)
    var writing by mutableStateOf(false); private set
    var wordsSaving by mutableStateOf(false); private set
    var wordsNote by mutableStateOf<String?>(null); private set
    private var writer: Job? = null

    /** Opens the editor on the words there are, or empty to type them by hand. */
    fun editWords() {
        wordsNote = null
        words = open?.transcript.orEmpty()
    }

    /** Listens to the recording on this phone and opens the editor on what it heard. */
    fun writeDown() {
        val plain = recording ?: return
        val spoken = language ?: return
        if (writing || Build.VERSION.SDK_INT < 33) return
        // closeAnswer bumps visit, and the end of a session closes the answer.
        val mine = visit
        writing = true
        wordsNote = null
        writer = viewModelScope.launch {
            val heard = try {
                withContext(Dispatchers.Default) { pcm16k(Recorded(plain)) { isActive } }?.let { recognise(getApplication(), it, spoken) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                null
            }
            if (mine != visit) return@launch
            writing = false
            words = capWords(heard.orEmpty())
            if (heard == null) wordsNote = "This phone could not make out the words. You can type them here."
        }
    }

    fun notNow() {
        writer?.cancel()
        writing = false
        words = null
        wordsNote = null
    }

    /** Seals the words and keeps them with the answer. Empty words take a kept transcript away. */
    fun keepWords() {
        val ask = current ?: return
        val key = ask.key ?: return
        val text = capWords(words ?: return)
        if (wordsSaving || (text.isEmpty() && open?.transcript == null)) return
        val mine = visit
        wordsSaving = true
        wordsNote = null
        viewModelScope.launch {
            try {
                io {
                    api.call(
                        "PUT", "/asks/${ask.id}/transcript",
                        JSONObject().put("text", if (text.isEmpty()) JSONObject.NULL else AskCrypto.sealText(key, text)),
                        auth = true,
                    )
                }
                if (mine == visit) {
                    open = open?.copy(transcript = text.ifEmpty { null })
                    words = null
                }
            } catch (e: Exception) {
                if (mine == visit) wordsNote = "The words were not kept. Please check your connection and try again."
            } finally {
                wordsSaving = false
            }
        }
    }

    // ── the book ────────────────────────────────────────────────────────────

    var bookOpen by mutableStateOf(false); private set
    /** Null until loaded. Held in memory only, and dropped when the book closes. */
    var book by mutableStateOf<List<BookPage>?>(null); private set
    /** Answered asks left out because this device cannot open them. */
    var bookLocked by mutableStateOf(0); private set
    var bookFailed by mutableStateOf(false); private set
    private var bookVisit = 0

    fun openBook() {
        bookOpen = true
        loadBook()
    }

    fun loadBook() {
        val mine = ++bookVisit
        bookFailed = false
        // The list comes newest first. A book reads forward.
        val answered = asks.orEmpty().filter { it.answeredAt != null }.reversed()
        viewModelScope.launch {
            var locked = 0
            val pages = try {
                io {
                    // ponytail: one request per answer, one after another. Fine for a family's
                    // dozens; fetch a few at a time if books grow to hundreds.
                    answered.mapNotNull { a ->
                        val key = a.key
                        try {
                            if (key == null) null else BookPage(a, fetch(a.token, key))
                        } catch (e: Exception) {
                            // Only an answer this device cannot decrypt is left out. Offline, or the
                            // server saying no, fails the whole book: a partial one is never printed.
                            if (!cannotDecrypt(e)) throw e
                            null
                        }.also { if (it == null) locked++ }
                    }
                }
            } catch (e: Exception) {
                null
            }
            if (mine != bookVisit) return@launch
            if (pages == null) {
                bookFailed = true
            } else {
                book = pages
                bookLocked = locked
            }
        }
    }

    fun closeBook() {
        bookVisit++
        bookOpen = false
        book = null
        bookLocked = 0
        bookFailed = false
    }

    override fun onCleared() = closeAnswer()

    companion object {
        const val MAX_QUESTION = 300
        const val MAX_NAME = 60
        const val MAX_REPLY = 500
        private const val OFFLINE = "We could not reach Heirloom. Please check your connection and try again."
    }
}
