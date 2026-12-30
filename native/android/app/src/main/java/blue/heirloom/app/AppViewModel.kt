package blue.heirloom.app

import android.app.Application
import android.content.Context
import android.os.Build
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import java.net.URLEncoder
import java.security.GeneralSecurityException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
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
    val levels: List<Double>? = null,
    /** "declined", "taken_back", or nothing. */
    val outcome: String? = null,
    /** The person who answered asked for it to stay between the two of them. */
    val justUs: Boolean = false,
) {
    val share: Share? get() = if (key != null && question != null && toName != null) Share(AskCrypto.link(token, key), toName, question) else null
}

/** Everything that leaves this phone by the member's own hand: the words, and the link that carries the key. */
data class Share(val url: String, val toName: String, val question: String, val spoken: Boolean = false) {
    /** What goes with a question. They can change it first: a message that sounds like them is the best proof it is not a trick. */
    fun message(from: String): String = "${lead(toName)}, it’s $from. May I ask you something? “$question” " + (if (spoken) "I recorded myself asking it. " else "") +
        "You can answer by voice from this link, whenever it suits you. If you are not sure this is from me, phone me first."
    /** Tells them a reply is waiting. The marker only chooses which page greets them. */
    fun told(from: String, how: String) = "${lead(toName)}, it’s $from. I listened to your answer and left you a reply. Tap the link to $how it. ${url.replace("#", "?r=1#")}"
    /** For passing an answer on. */
    fun answer(spoken: Boolean) = "${lead(toName)} answered: “$question” Tap to ${if (spoken) "listen" else "read"}. $url"
}

/** Someone answered back, in words or aloud. [body] is null when there is only a voice. */
data class Reply(
    val name: String, val body: String?, val id: String = "",
    val hasAudio: Boolean = false, val audioType: String? = null, val levels: List<Double>? = null,
)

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
    val levels: List<Double>? = null,
    val justUs: Boolean = false,
)

/** One answered question in the book. */
data class BookPage(val ask: MyAsk, val open: OpenAsk)

/** Where the member is. An open answer lies over any of these, and going back returns to it. */
sealed interface Place {
    data object Home : Place
    data object Asking : Place
    data class One(val name: String) : Place
    data object Everyone : Place
    data object Keep : Place
    data object Book : Place
    data object Deleting : Place
}

/** True when [e] is what opening sealed text or bytes with the wrong key, or none, throws. Anything else is a failure to load. */
internal fun cannotDecrypt(e: Exception) = e is GeneralSecurityException || e is IllegalArgumentException

class AppViewModel(app: Application) : AndroidViewModel(app) {
    private val store = Store.of(app)
    private val api = Api(store) { viewModelScope.launch(Dispatchers.Main) { clearSession() } }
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
                    // A question written before signing in is where they go on from.
                    if (toName.isNotBlank() && question.isNotBlank()) place = Place.Asking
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
    /** How the member is named in a message. */
    val me: String get() = firstName.ifBlank { "me" }

    fun signOut() {
        forgetReminders()
        val token = store.token
        store.signOut()
        clearSession()
        if (token != null) viewModelScope.launch { io { api.logout(token) } }
    }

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
        recorder.drop()
        closeAnswer()
        closeBook()
        place = Place.Home
        kept = Backup(emptyMap(), emptyMap(), emptySet())
        code = null
        elsewhere = null
        codeNote = null
        deleteError = null
        removeFailed = null
        signedIn = false
        asks = null
        unsent = null
        fresh = null
        askAloud.clear()
        toName = ""
        question = ""
        why = ""
    }

    // ── where they are ──────────────────────────────────────────────────────

    var place by mutableStateOf<Place>(Place.Home); private set
    /** The gentle screen before someone who has died has been read, on this visit to them. */
    var pastGentle by mutableStateOf(false)

    fun go(to: Place) {
        recorder.stop(byPhone = true)
        deck.clear()
        if (place == Place.Asking) { fresh = null; askError = null }
        if (place == Place.Book) closeBook()
        if (place == Place.Home) unsent = null
        // Shown on arriving. Not after marking them so just now, nor on coming back from an answer.
        pastGentle = to !is Place.One || personOf(to.name).rest != DIED
        place = to
        if (to == Place.Book) loadBook()
        if (to == Place.Keep) lookForCode()
        if (to == Place.Home) loadAsks()
    }

    // ── voices ──────────────────────────────────────────────────────────────

    val deck = Deck(viewModelScope) { id, heard ->
        val ask = current
        if (ask != null && id == answerTrack(ask.token)) {
            released = true
            // Stopped part way, or never opened, is not heard. It leads the list until it is.
            if (heard) markHeard()
        }
    }
    val recorder = Recorder(app, viewModelScope)

    fun record(slot: Slot, maxSeconds: Int) {
        deck.pause() // or it would be recorded too
        recorder.start(slot, maxSeconds)
    }

    /** The app has left the screen: nothing plays on, and a recording keeps what was said so far. */
    fun leave() {
        deck.pause()
        recorder.stop(byPhone = true)
    }

    private fun answerTrack(token: String) = "a-$token"
    private fun track(id: String, token: String, key: String, which: String, levels: List<Double>?) =
        Track(id, levels) { AskCrypto.openBytes(key, api.bytes("/asks/public/$token/audio$which")) }

    /** The spoken answer to [ask], which this device can open. */
    fun voiceOf(ask: MyAsk) = track(answerTrack(ask.token), ask.token, ask.key!!, "", ask.levels)
    fun voiceOf(ask: MyAsk, reply: Reply) = track("r-${reply.id}", ask.token, ask.key!!, "/reply/${reply.id}", reply.levels)

    /** What the address of a sealed recording says: its real type, its shape, and [more]. */
    private fun aloud(take: Take, key: String, vararg more: Pair<String, String>): String =
        (listOf("type" to take.type) + listOfNotNull(take.levels?.let { "shape" to AskCrypto.sealText(key, encodeShape(it)) }) + more)
            .joinToString("&", "?") { (k, v) -> "$k=${URLEncoder.encode(v, "UTF-8")}" }

    // ── what this phone remembers ───────────────────────────────────────────

    /** The member's keys, people and marks. The Store holds them; this is the copy the screens read. */
    var kept by mutableStateOf(store.kept); private set

    fun marked(kind: String, token: String) = mark(kind, token) in kept.marks
    fun mark(kind: String, ask: MyAsk, on: Boolean = true) {
        store.mark(mark(kind, ask.token), on)
        kept = store.kept
    }

    fun personOf(name: String): Person = kept.people[nameKey(name)] ?: Person()
    fun setPerson(name: String, person: Person) {
        store.setPerson(name, person)
        kept = store.kept
        if (person.rest != null) Reminder.cancel(getApplication(), name)
    }

    val people: List<PersonAsks> get() = byPerson(asks.orEmpty(), kept.people, kept.marks)
    /** Asked from another device, whose keys are not here. */
    val locked: Int get() = asks.orEmpty().count { it.key == null }
    val questions by lazy { Questions.of(app) }

    // ── heard, and the reminder ─────────────────────────────────────────────

    /** The open answer has been heard, or read. The first time, the reminder to ask again is set. */
    private fun markHeard() {
        val ask = current ?: return
        if (marked("heard", ask.token)) return
        mark("heard", ask)
        AnswerCheck.heard(getApplication(), ask.id)
        ask.toName?.let { if (personOf(it).rest == null) Reminder.set(getApplication(), it) }
    }

    /** Hard to hear: nothing more is suggested, here or by a reminder. */
    fun markHard() {
        val ask = current ?: return
        mark("hard", ask)
        ask.toName?.let { Reminder.cancel(getApplication(), it) }
    }

    private fun forgetReminders() {
        AnswerCheck.stop(getApplication())
        asks.orEmpty().mapNotNull { it.toName }.distinct().forEach { Reminder.cancel(getApplication(), it) }
    }

    /** The ask form with [name] filled in: from a person, from an answer, or from the reminder. */
    private val stepped = mutableSetOf<String>()

    /**
     * A step of the loop happened (the link was sent on, the answer was heard).
     * The server keeps the first time only, and no content. [link] is the ask's
     * token or its whole link; the key after the # is never sent.
     */
    fun step(link: String, step: String) {
        val token = link.substringBefore('#').substringAfterLast('/')
        if (token.isEmpty() || !stepped.add("$token:$step")) return
        viewModelScope.launch { try { io { api.call("POST", "/asks/public/$token/step", JSONObject().put("step", step)) } } catch (e: Exception) { /* counting must never break the app */ } }
    }

    fun askAgain(name: String, next: String = "") {
        closeAnswer()
        go(Place.Asking)
        fresh = null
        askAloud.clear()
        toName = name.trim().take(MAX_NAME)
        question = next.take(MAX_QUESTION)
        why = ""
    }

    // ── asking ──────────────────────────────────────────────────────────────

    var toName by mutableStateOf("")
    var question by mutableStateOf("")
    var why by mutableStateOf("")
    val askAloud = Slot()
    var sending by mutableStateOf(false); private set
    var askError by mutableStateOf<String?>(null); private set
    /** The question just asked, on its way to being sent. */
    var fresh by mutableStateOf<Share?>(null)

    var asks by mutableStateOf<List<MyAsk>?>(null); private set
    var asksLoading by mutableStateOf(false); private set
    var asksFailed by mutableStateOf(false); private set

    /** A reply they saved but may not have sent on. Said once more on the home screen, then never again. */
    var unsent by mutableStateOf<MyAsk?>(null)
    fun lookForUnsent() {
        if (unsent != null) return
        unsent = people.filter { it.rest == null }.flatMap { it.asks }.firstOrNull { marked("unsent", it.token) }
        unsent?.let { mark("unsent", it, on = false) }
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
                    // The locked copy first, so another device's questions open here.
                    try { pullCopy() } catch (e: Exception) { /* offline: this phone still has its own */ }
                    val list = api.call("GET", "/asks", auth = true).getJSONArray("asks")
                    store.adopt(list.mapObjects { it.getString("id") })
                    // Up to 2.2 the answers heard here were kept as ids, beside the Store.
                    val heardOnce = local.getStringSet("heard", null).orEmpty()
                    list.mapObjects { a ->
                        val id = a.getString("id")
                        val token = a.getString("token")
                        if (id in heardOnce) store.mark(mark("heard", token))
                        val locked = MyAsk(
                            id, token, null, null, null, a.str("answeredAt"), a.getString("createdAt"), a.optInt("replies"),
                            a.optBoolean("hasAudio"), outcome = a.str("outcome"), justUs = a.optBoolean("justUs"),
                        )
                        val key = store.askKey(id) ?: return@mapObjects locked
                        try {
                            locked.copy(
                                key = key, question = AskCrypto.openText(key, a.getString("question")),
                                toName = AskCrypto.openText(key, a.getString("toName")), levels = shape(key, a.str("shape")),
                            )
                        } catch (e: Exception) {
                            locked
                        }
                    }
                }
                if (mine == session) {
                    kept = store.kept
                    code = store.code
                    asks = loaded
                    if (code == null && place == Place.Keep) lookForCode() // the one shown has just been replaced elsewhere
                    launch { try { io { saveCopy(loaded.map { it.token }.toSet()) } } catch (e: Exception) { /* saved the next time this opens */ } }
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
        val plainWhy = why.trim().take(MAX_WHY)
        val take = askAloud.take
        if (sending || recorder.into != null || plainQuestion.isEmpty() || plainName.isEmpty()) return
        sending = true
        askError = null
        deck.pause()
        val mine = session
        viewModelScope.launch {
            try {
                var unsaid = false
                val made = io {
                    val key = AskCrypto.newKey()
                    val sealed = JSONObject().put("question", AskCrypto.sealText(key, plainQuestion)).put("toName", AskCrypto.sealText(key, plainName))
                    if (plainWhy.isNotEmpty()) sealed.put("why", AskCrypto.sealText(key, plainWhy))
                    val ask = api.call("POST", "/asks", sealed, auth = true).getJSONObject("ask")
                    store.rememberAskKey(ask.getString("id"), key)
                    // The written question is already safe. A voice that will not upload must not lose it.
                    if (take != null) try {
                        api.call("PUT", "/asks/${ask.getString("id")}/question" + aloud(take, key), auth = true, bytes = AskCrypto.sealBytes(key, take.bytes))
                    } catch (e: Exception) {
                        unsaid = true
                    }
                    Share(AskCrypto.link(ask.getString("token"), key), plainName, plainQuestion, spoken = take != null && !unsaid)
                }
                // Asked again before the reminder: it is no longer wanted.
                Reminder.cancel(getApplication(), plainName)
                if (mine == session) {
                    place = Place.Asking // the first question of all is asked from the home screen
                    fresh = made
                    question = ""
                    why = ""
                    askAloud.clear()
                    deck.clear()
                    if (unsaid) askError = "Your voice did not upload, so the link carries the written question only."
                    loadAsks()
                }
            } catch (e: Exception) {
                if (mine == session) askError = said(e, "That did not save. Please try again.")
            } finally {
                sending = false
            }
        }
    }

    // ── the recovery code ───────────────────────────────────────────────────

    var code by mutableStateOf(store.code); private set
    /** A code was already made on another device. Null until known. */
    var elsewhere by mutableStateOf<Boolean?>(null); private set
    var codeBusy by mutableStateOf(false); private set
    var codeNote by mutableStateOf<String?>(null)

    // One at a time: a save that starts while a code is being made would take its place on the
    // server, and the code would then look like one another device had beaten.
    private val copying = Any()
    private class WrongCode : Exception()
    /** The server's locked copy, and the number that says which one it is: 0 when there is none. */
    private class Copy(val blob: String?, val version: Int) {
        fun open(code: String): Backup? = blob?.let { try { Backup.open(code, it) } catch (e: Exception) { throw WrongCode() } }
    }
    private fun lockedCopy() = api.call("GET", "/asks/backup", auth = true).let { Copy(it.str("blob"), it.optInt("version")) }
    /** [seen] is the copy last read. The server answers 409 when another device has saved since. */
    private fun putCopy(code: String, b: Backup, seen: Int) {
        api.call("PUT", "/asks/backup", JSONObject().put("blob", b.seal(code)).put("version", seen), auth = true)
    }
    /** What this member may carry to another device: marks are named by link, and only their own questions' go. */
    private fun outgoing(tokens: Set<String>) = store.kept.let { k ->
        k.copy(marks = k.marks.filter { Backup.MARKS.matches(it) && it.substringAfter(':') in tokens }.toSet())
    }

    /** Blocking. Brings in what other devices added. Nothing at all until there is a code. */
    private fun pullCopy(): Unit = synchronized(copying) {
        // The copy there is still the old one, which a new code is about to replace.
        if (store.replacing) return
        val code = store.code ?: return
        try {
            lockedCopy().open(code)?.let(store::merge)
        } catch (e: WrongCode) {
            // Another device made a new code, so this one is dead paper. Forget it: the
            // app then asks for the new one, and nobody trusts a code that fails.
            store.code = null
        }
    }

    /** Blocking. Reads, merges and saves; once more if another device saved in between. */
    private fun saveCopy(tokens: Set<String>, again: Boolean = true): Unit = synchronized(copying) {
        val code = store.code ?: return
        val copy = lockedCopy()
        if (store.replacing) {
            putCopy(code, outgoing(tokens), copy.version)
            store.replacing = false
            return
        }
        val there = copy.open(code)?.also(store::merge)
        val here = outgoing(tokens)
        if (here == there) return
        try {
            putCopy(code, here, copy.version)
        } catch (e: ApiException) {
            if (e.status != 409 || !again) throw e
            saveCopy(tokens, again = false)
        }
    }

    private fun withCode(work: suspend (Int) -> Unit) {
        if (codeBusy) return
        codeBusy = true
        codeNote = null
        val mine = session
        viewModelScope.launch {
            try {
                work(mine)
            } catch (e: Exception) {
                if (mine == session) codeNote = "That did not work. Please check your connection and try again."
            } finally {
                codeBusy = false
            }
        }
    }

    fun lookForCode() {
        codeNote = null
        if (code != null) return
        viewModelScope.launch {
            val mine = session
            val found = try { io { lockedCopy().blob != null } } catch (e: Exception) { null }
            if (mine != session) return@launch
            elsewhere = found
            if (found == null) codeNote = "This could not be checked. Please look at your connection and try again."
        }
    }

    /**
     * Makes a code. It is kept here before the copy is saved, so an answer lost on
     * the way back can never leave a copy that nobody holds the code to.
     * [replace]: the old code is lost, and stops working.
     */
    fun makeCode(replace: Boolean = false) = withCode { mine ->
        val made = Backup.newCode()
        val tokens = asks.orEmpty().map { it.token }.toSet()
        try {
            io {
                synchronized(copying) {
                    val version = if (replace) lockedCopy().version else 0
                    if (mine != session) return@io
                    store.replacing = replace // before the code, which must never be tried on the old copy
                    store.code = made
                    try {
                        putCopy(made, outgoing(tokens), version)
                    } catch (e: ApiException) {
                        if (e.status == 409) { store.code = null; store.replacing = false } // another device was first
                        throw e
                    }
                    store.replacing = false
                }
            }
        } catch (e: Exception) {
            if (mine != session) return@withCode
            code = store.code
            if (code == null) {
                lookForCode()
                throw e
            }
            codeNote = "The connection dropped. Write the code down; it will start working the next time you open the app with a signal."
        }
        if (mine == session) code = store.code
    }

    fun openWith(typed: String) = withCode { mine ->
        val tidy = Backup.tidy(typed)
        val fits = io {
            val there = try { lockedCopy().open(tidy) } catch (e: WrongCode) { null }
            if (there == null || mine != session) return@io false
            store.merge(there)
            store.code = tidy
            store.replacing = false
            true
        }
        if (mine != session) return@withCode
        if (!fits) { codeNote = "That code did not open your voices. Check each letter and try again."; return@withCode }
        code = tidy
        codeNote = "Your voices are back on this device."
        loadAsks() // and that saves this phone's own beside them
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
    /** What comes next waits until the answer has been heard once, stopped, or passed over. */
    var released by mutableStateOf(false)
    /** Whether the open answer had been heard before this visit. */
    var heardBefore by mutableStateOf(false); private set
    val replyAloud = Slot()
    var replyBody by mutableStateOf("")
    var replySending by mutableStateOf(false); private set
    var replyError by mutableStateOf<String?>(null); private set
    /** The words that tell them a reply is waiting, once one is saved. */
    var telling by mutableStateOf<String?>(null); private set
    var toldThem by mutableStateOf(false); private set

    // Bumped on every open and close, so work started for an answer that has
    // since been closed can tell, and throw its result away.
    private var visit = 0

    /** Blocking. Fetches one ask and opens it with its key. */
    private fun fetch(token: String, key: String): OpenAsk {
        val s = api.call("GET", "/asks/public/$token?v=2") // 2: this app can open spoken replies
        return OpenAsk(
            question = AskCrypto.openText(key, s.getString("question")),
            toName = AskCrypto.openText(key, s.getString("toName")),
            fromName = s.optString("fromName"),
            answered = !s.isNull("answeredAt"),
            answerText = s.str("answerText")?.let { AskCrypto.openText(key, it) },
            hasAudio = s.optBoolean("hasAudio"),
            audioType = s.str("audioType"),
            replies = s.getJSONArray("replies").mapObjects {
                // One reply that will not open is left out. It must never keep the answer from opening.
                try {
                    Reply(
                        AskCrypto.openText(key, it.getString("name")), it.str("body")?.let { b -> AskCrypto.openText(key, b) }, it.optString("id"),
                        it.optBoolean("hasAudio"), it.str("audioType"), shape(key, it.str("shape")),
                    )
                } catch (e: Exception) {
                    null
                }
            }.filterNotNull(),
            transcript = s.str("transcript")?.let { AskCrypto.openText(key, it) },
            levels = shape(key, s.str("shape")),
            justUs = s.optBoolean("justUs"),
        )
    }

    /** A shape is decoration: one that will not open is left out, and the voice still plays. */
    private fun shape(key: String, sealed: String?): List<Double>? =
        try { sealed?.let { decodeShape(AskCrypto.openText(key, it)) } } catch (e: Exception) { null }

    fun openAnswer(ask: MyAsk) {
        if (ask.key == null) return
        closeAnswer()
        current = ask
        heardBefore = marked("heard", ask.token) || !ask.hasAudio
        released = heardBefore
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
            // Fetched ahead of the tap. Nothing plays until then.
            if (loaded.hasAudio && deck.sound == Sound.None) deck.put(listOf(voiceOf(ask)))
        }
    }

    /** Releases the player, and with it the decrypted recording. */
    fun closeAnswer() {
        visit++
        recorder.drop()
        deck.clear()
        released = false
        telling = null
        toldThem = false
        replyAloud.clear()
        writer?.cancel()
        writer = null
        writing = false
        words = null
        wordsNote = null
        current = null
        open = null
        openFailed = false
        replyBody = ""
        replyError = null
    }

    /** Sends the voice in [replyAloud], or with [typed] the words. The name is the member's own, as the server gives it to the family. */
    fun sendReply(typed: Boolean) {
        val ask = current ?: return
        val key = ask.key ?: return
        val share = ask.share ?: return
        val name = open?.fromName?.take(MAX_NAME)?.ifBlank { null } ?: firstName.ifBlank { "Me" }
        val body = replyBody.trim().take(MAX_REPLY)
        val take = replyAloud.take
        if (replySending || (if (typed) body.isEmpty() else take == null)) return
        val mine = visit
        replySending = true
        replyError = null
        deck.pause()
        viewModelScope.launch {
            try {
                // from=asker: the member is the one speaking, so nobody needs to tell them.
                io {
                    val sealedName = AskCrypto.sealText(key, name)
                    if (typed) api.call(
                        "POST", "/asks/public/${ask.token}/replies?from=asker",
                        JSONObject().put("name", sealedName).put("body", AskCrypto.sealText(key, body)),
                    ) else api.call(
                        "POST", "/asks/public/${ask.token}/replies" + aloud(take!!, key, "name" to sealedName, "from" to "asker"),
                        bytes = AskCrypto.sealBytes(key, take.bytes),
                    )
                }
                store.mark(mark("unsent", ask.token))
                if (mine == visit) {
                    kept = store.kept
                    replyBody = ""
                    replyAloud.clear()
                    telling = share.told(name, if (typed) "read" else "hear")
                    loadAnswer()
                }
            } catch (e: Exception) {
                if (mine == visit) replyError = "Your reply did not send. Please check your connection and try again."
            } finally {
                replySending = false
            }
        }
    }

    /** They have been told: by the share sheet, or by the member in person. */
    fun tellDone(inPerson: Boolean) {
        current?.let { mark("unsent", it, on = false) }
        if (inPerson) toldThem = true
    }

    // ── writing a spoken answer down ────────────────────────────────────────

    /** Null until known. False when this phone cannot write a recording down by itself. */
    var canWrite by mutableStateOf<Boolean?>(null); private set
    private var language: String? = null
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
        val ask = current ?: return
        val plain = deck.bytes(answerTrack(ask.token)) ?: return
        deck.pause()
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

    /** Null until loaded. Held in memory only, and dropped when the book closes. */
    var book by mutableStateOf<List<BookPage>?>(null); private set
    /** Answered asks left out because this device cannot open them. */
    var bookLocked by mutableStateOf(0); private set
    /** Answers left out because the person asked to keep them between the two of them. A book is handed round. */
    var bookBetween by mutableStateOf(0); private set
    var bookFailed by mutableStateOf(false); private set
    private var bookVisit = 0

    fun loadBook() {
        val mine = ++bookVisit
        bookFailed = false
        // The list comes newest first. A book reads forward.
        val (between, answered) = asks.orEmpty().filter { it.answeredAt != null }.reversed().partition { it.justUs && it.key != null }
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
                bookBetween = between.size
            }
        }
    }

    fun closeBook() {
        bookVisit++
        book = null
        bookLocked = 0
        bookFailed = false
    }

    override fun onCleared() = closeAnswer()

    companion object {
        const val MAX_QUESTION = 300
        const val MAX_NAME = 60
        const val MAX_REPLY = 500
        const val MAX_WHY = 200
        const val MAX_QUESTION_SECONDS = 60
        const val MAX_REPLY_SECONDS = 3 * 60
        private const val OFFLINE = "We could not reach Heirloom. Please check your connection and try again."
    }
}
