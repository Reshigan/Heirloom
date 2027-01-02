package blue.heirloom.app

import android.Manifest
import android.app.NotificationManager
import android.app.job.JobScheduler
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.ParcelFileDescriptor
import android.util.Log
import android.view.accessibility.AccessibilityNodeInfo
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.printToString
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.lifecycle.ViewModelProvider
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.UUID
import java.util.concurrent.CountDownLatch
import kotlin.math.PI
import kotlin.math.sin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test

/**
 * Walks the asker's side of the loop against a local worker (wrangler dev on
 * the host's :8787, which the emulator sees as 10.0.2.2). The relative's
 * answer is posted by this test, sealed with the key read off the share card,
 * as the web page would. Skipped when no local worker answers.
 */
class AskLoopTest {
    @get:Rule val rule = createEmptyComposeRule()
    private val api = "http://10.0.2.2:8787/api"
    private val first = "What did the house you grew up in smell of?"
    /** The one level string the web's and the iPhone's fixtures use, so the three draw the same voice. */
    private val shared = "850a61adaca5398524ebdca850ada951bcacfd718fc9ba849cddc751cbcba740"

    @Before fun setUp() {
        assumeTrue("no local worker on :8787", runCatching { status("GET", "/asks") }.getOrNull() == 401)
        Api.BASE = api
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        Store.of(context).clear() // one Store for the process, so an earlier test's session is still in it
        context.getSharedPreferences("heirloom", Context.MODE_PRIVATE).edit().clear().commit()
        shell("pm grant blue.heirloom.app android.permission.POST_NOTIFICATIONS") // no system dialog over the screen
    }

    // A test that fails part way must not leave its screen, and its player, under the next one.
    private val opened = ArrayList<ActivityScenario<MainActivity>>()
    private fun launch(intent: Intent? = null): ActivityScenario<MainActivity> =
        (if (intent == null) ActivityScenario.launch(MainActivity::class.java) else ActivityScenario.launch<MainActivity>(intent)).also { opened += it }

    @After fun tearDown() = opened.forEach { runCatching { it.close() } }

    /** Signed out, the first screen is the question. It is kept through making the account, and is there to send. */
    @Test fun theQuestionComesBeforeTheAccount() {
        val app = launch()
        see(HEADLINE)
        see("They tap a link and talk. They need no app and no account.")
        rule.waitUntil(10_000) { rule.onAllNodes(field("Your question")).fetchSemanticsNodes().isNotEmpty() }
        assertEquals(0, rule.onAllNodes(field(NEW_PASSWORD)).fetchSemanticsNodes().size)
        assertTrue(enabled("Ask this question"))
        shot("entry-question")
        // The other way in has fields only, and comes back.
        tap("I already have an account")
        see("Welcome back.")
        shot("entry-sign-in")
        tap("I am new here")
        // The button is never dimmed: with nothing written it says what is missing, and why.
        tap("Ask this question")
        see("Write who you would like to\u00A0ask.")
        see("Now somewhere for the answer to come back to.", gone = true)
        assertTrue(rule.onNode(field("Who would you like to ask?")).fetchSemanticsNode().config[SemanticsProperties.Focused])
        assertEquals("Write who you would like to\u00A0ask.", rule.onNode(field("Who would you like to ask?")).fetchSemanticsNode().config[SemanticsProperties.Error])
        see("More questions")
        shot("entry-missing")
        keyboardDown()
        shot("entry-missing-no-keyboard")
        type("Who would you like to ask?", "Rose")
        type("Your question", first)
        keyboardDown()
        shot("entry-filled")
        tap("Ask this question")
        see("Now somewhere for the answer to come back to.")
        shot("entry-account")
        // Back keeps the words.
        tap("Back")
        assertEquals(first, typed("Your question"))
        tap("Ask this question")
        val (_, password) = signUp(keep = true, written = true)
        assertEquals("Rose", typed("Who would you like to ask?"))
        assertEquals(first, typed("Your question"))
        tap("Ask this question")
        see("Ready for Rose")
        tap("Your people")
        deleteAccount(password)
        app.close()
    }

    @Test fun askAnswerReplyRemoveBookDelete() {
        var app = launch()
        val (email, password) = signUp()
        see("Hear everyone together", gone = true) // nobody yet: the first question is the home screen
        shot("home-empty")

        // A spoken answer.
        var (token, key) = ask("What did your mother cook on Sundays?")
        tap("Your people")
        see("Asked ", part = true)
        assertEquals(201, status("POST", "/asks/public/$token/answer?type=audio/wav&shape=" + enc(AskCrypto.sealText(key, shared)), "application/octet-stream", AskCrypto.sealBytes(key, wav(2))))
        app.close(); app = launch()
        see("Rose answered") // unheard: it leads the screen
        see("A new answer to hear")
        shot("home-unheard")
        openAnswer()
        see("Say something back to Rose", gone = true) // the name, the question and Listen
        see("Go on without listening")
        shot("answer-before-listen")
        tap("Listen") // one tap: decrypted, accepted by MediaPlayer, and playing
        see("Pause")

        // The voice stops, and what comes after rises.
        see("Say something back to Rose")
        assertEquals(1, reminders()) // heard for the first time: the reminder is set
        see("Share this answer")
        see("This was a hard one to hear")
        see("When you are ready, you could ask", gone = true) // not straight after listening
        shot("answer-after-playback")
        tap("Type my reply")
        type("Your reply", "Thank you, Rose.")
        tap("Send my reply")
        see("Maya: Thank you, Rose.")
        see("Your reply is saved. Rose does not know yet.")
        see("When you are ready, you could ask")
        tap("I told them myself")
        see("Good. Nothing more to do.")

        // Heard: it no longer leads.
        tap("Back")
        see("1 answer")
        see("Rose answered", gone = true)
        see("Rose does not know about your reply yet.", gone = true)

        // A typed answer.
        ask("Where were you born?").let { token = it.first; key = it.second }
        assertEquals(0, reminders()) // asked again first: the reminder is gone
        val body = JSONObject().put("text", AskCrypto.sealText(key, "In a blue house, in 1948.")).toString().toByteArray()
        assertEquals(201, status("POST", "/asks/public/$token/answer", "application/json", body))
        app.close(); app = launch()
        see("Rose answered")
        tap("Read it")
        see("In a blue house, in 1948.")
        see("Listen", gone = true) // typed: nothing to play, and nothing to wait for
        see("Say something back to Rose")
        tap("Back")
        see("2 answers")

        // The book holds both.
        tap("Make a book of the answers")
        see("Rose") // the cover: the name alone
        see("2 answers, collected up to", part = true)
        see("Print, or save as PDF")
        shot("book-cover")
        // For the member only, in the web's words: how far from a bound book, and what printing means for the recordings.
        see("2 of 10 answers. A bound book needs ten. You can print these pages at home whenever you like, and that is free.")
        see("Before you print this, or send the file to anyone to print: each code carries the key to its recording.", part = true)
        if (InstrumentationRegistry.getArguments().getString("shots") != null) { shell("input swipe 540 1700 540 600 600"); shot("book-notes") }
        see("In a blue house, in 1948.")
        see("Maya: Thank you, Rose.")
        tap("Back")

        // Remove, from the person: said twice, then the link is dead.
        tap("Rose")
        tap("Remove an answer")
        tap("Remove")
        see("Remove this question?", part = true)
        tap("Yes, remove it")
        see("Where were you born?", gone = true)
        assertEquals(404, status("GET", "/asks/public/$token"))
        see("What did your mother cook on Sundays?") // the other one stays, and so does the screen
        shot("person-one-answer")
        tap("Ask Rose another question")
        rule.waitUntil(10_000) { rule.onAllNodes(field("Who would you like to ask?")).fetchSemanticsNodes().isNotEmpty() }
        assertEquals("Rose", typed("Who would you like to ask?"))
        tap("Back")

        // Delete the account: a wrong password is said inline and changes nothing; the right one ends at sign-in.
        tap("Delete my account")
        see("This cannot be undone", part = true)
        type("Your password", "not-the-password")
        tap("Delete my account and everything in it")
        see("Keep my account")
        tap("Yes, delete it all for good")
        see("Incorrect password.")
        shot("delete-wrong-password")
        rule.onNode(field("Your password")).performTextReplacement(password)
        tap("Delete my account and everything in it")
        tap("Yes, delete it all for good")
        see("Your account has been deleted.")
        see("Ask this question")
        see("Hide password", gone = true) // the deleted member's password field is not carried over
        val login = JSONObject().put("email", email).put("password", password).toString().toByteArray()
        assertEquals(401, status("POST", "/auth/login", "application/json", login))
        app.close()
    }

    /**
     * Both people are heard: the question is said aloud, answered by a sealed
     * recording with a shape, and the answer is answered aloud. The microphone
     * is asked for only on tapping record, and refusing it leaves a way on.
     */
    @Test fun aVoiceGoesBothWays() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        var app = launch()
        val (_, password) = signUp()
        type("Who would you like to ask?", "Rose")
        see("Who are they to you?")
        tap("My grandparent")
        see("My grandparent.")
        val starter = Questions.of(context).starters("grandparent")[0]
        tap(starter)
        assertEquals(starter, typed("Your question"))
        type("Why you are asking them. You can leave this out.", "I heard you humming.")
        tap("Say it aloud")
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            system("Don’t allow")
            see("The microphone is switched off for Heirloom.", part = true)
            assertTrue(enabled("Ask this question")) // the written question is enough
            shot("mic-refused")
            see("Say it aloud", gone = true) // the way to allow it comes first
            tap("Allow the microphone")
            system("While using the app")
            tap("Say it aloud")
        }
        see("I am finished")
        // Nothing but the recording while it runs: the account's links and the line about encryption wait until it ends.
        see("Sign out", gone = true)
        see("Delete my account", gone = true)
        see("The question and the answer are encrypted", part = true, gone = true)
        Thread.sleep(3000)
        // The emulator has no microphone, so for the picture alone the shared voice is put where the microphone's levels go
        // (each level four times: the recorder's own silence, added after it, is then a sliver). Only when pictures are kept.
        if (InstrumentationRegistry.getArguments().getString("shots") != null) {
            app.onActivity { a -> ViewModelProvider(a)[AppViewModel::class.java].recorder.samples.addAll(decodeShape(shared)!!.flatMap { l -> List(4) { l * 0.2 } }) }
        }
        shot("recording")
        assertEquals("a voice is lying in a file", 0, context.cacheDir.walk().count { it.isFile && it.name.startsWith("voice") })
        tap("I am finished")
        see("Listen to it")
        shot("say-it-aloud")
        tap("Listen to it")
        see("Pause")
        see("Listen to it")
        tap("Ask this question")
        val (token, key) = link()
        assertTrue(typed("The message. Change it so it sounds like you.").contains("I recorded myself asking it."))
        shot("ready")
        val sent = JSONObject(get("/asks/public/$token?v=2"))
        assertEquals("I heard you humming.", AskCrypto.openText(key, sent.getString("why")))
        assertEquals("audio/mp4", sent.getString("questionAudioType"))
        heardIn(key, "/asks/public/$token/audio/question", sent.str("questionShape"))

        // Answered, as the web page does: sealed, with its shape, and asked to stay between them.
        assertEquals(201, status("POST", "/asks/public/$token/answer?type=audio/mp4&justUs=1&shape=" + enc(AskCrypto.sealText(key, shared)), "application/octet-stream", AskCrypto.sealBytes(key, asset("spoken.m4a"))))
        app.close(); app = launch()
        see("Rose answered")
        shot("voice-home")
        openAnswer()
        tap("Listen")
        see("Pause")
        // A third of the way through, so the part already heard is there to see in amber.
        rule.waitUntil(30_000) { var at = 0.0; app.onActivity { at = ViewModelProvider(it)[AppViewModel::class.java].deck.progress() ?: 0.0 }; at >= 0.31 }
        shot("voice-playing")
        tap("Pause") // stopping always opens the next step
        see("Say something back to Rose")
        shot("voice-paused") // stopped part of the way: the part heard stays amber on the rings
        see("Rose asked to keep this between you.")
        see("Share this answer", gone = true)
        tap("Answer with my voice")
        see("I am finished")
        Thread.sleep(2500)
        tap("I am finished")
        see("Record it again")
        shot("voice-reply")
        tap("Send my reply")
        see("Your reply is saved. Rose does not know yet.")
        see("Hear Maya")
        shot("voice-replied")
        val reply = JSONObject(get("/asks/public/$token?v=2")).getJSONArray("replies").getJSONObject(0)
        assertTrue(reply.isNull("body"))
        assertEquals("Maya", AskCrypto.openText(key, reply.getString("name")))
        heardIn(key, "/asks/public/$token/audio/reply/${reply.getString("id")}", reply.str("shape"))
        tap("Hear Maya")
        see("Pause")
        tap("Back")

        // Stopped part way, so it still leads. Said once more at home, and then never again.
        see("Rose answered")
        see("Rose does not know about your reply yet.")
        shot("home-unsent")
        tap("Rose")
        see("Kept between you", part = true)
        tap("Back")
        see("Your people")
        see("Rose does not know about your reply yet.", gone = true)
        tap("Make a book of the answers")
        see("1 answer was left out, because the person asked to keep it between you.")
        tap("Back")
        deleteAccount(password)
    }

    /** One reply that cannot be opened, or an unknown kind of it, never stops the answer. A voice that will not load is not called heard. */
    @Test fun aBrokenReplyOrRecordingStopsNothing() {
        var app = launch()
        val (_, password) = signUp()
        val (token, key) = ask("Where were you born?")
        assertEquals(201, status("POST", "/asks/public/$token/answer?type=audio/mp4", "application/octet-stream", AskCrypto.sealBytes(AskCrypto.newKey(), asset("answer.mp4"))))
        val other = AskCrypto.newKey()
        val bad = JSONObject().put("name", AskCrypto.sealText(other, "Sam")).put("body", AskCrypto.sealText(other, "Hello")).toString().toByteArray()
        assertEquals(201, status("POST", "/asks/public/$token/replies", "application/json", bad))
        val good = JSONObject().put("name", AskCrypto.sealText(key, "Mei")).put("body", AskCrypto.sealText(key, "Lovely")).toString().toByteArray()
        assertEquals(201, status("POST", "/asks/public/$token/replies", "application/json", good))
        app.close(); app = launch()
        openAnswer()
        see("Mei: Lovely")
        see("The recording could not be opened. Check your connection and try again.")
        see("Say something back to Rose") // nobody is left waiting
        shot("answer-not-opened") // no shape came with it and none can be measured: the dot alone, no rings
        tap("Back")
        see("Rose answered") // and it still leads, because nobody has heard it
        deleteAccount(password)
    }

    /**
     * One person's page, as the iPhone draws it: the name, their voices together under one filled button, then each answer,
     * with asking again outlined. And a recording that left no shape is its dot alone, and plays all the same.
     */
    @Test fun aPersonsVoicesTogetherAndAVoiceWithNoShape() {
        var app = launch()
        val (_, password) = signUp()
        listOf("Where did you grow up?", "What do you look forward to?").forEach { q ->
            val (token, key) = ask(q)
            assertEquals(201, status("POST", "/asks/public/$token/answer?type=audio/wav&shape=" + enc(AskCrypto.sealText(key, shared)), "application/octet-stream", AskCrypto.sealBytes(key, wav(2))))
            tap("Your people")
        }
        app.close(); app = launch()
        see("Rose answered")
        tap("Rose")
        see("Hear all 2")
        see("Ask Rose another question")
        shot("person")
        tap("Hear all 2")
        see("Pause")
        tap("Pause")
        tap("Back")

        // Silence: it opens and plays, and there is nothing to draw but the dot.
        val (token, key) = ask("Where were you born?")
        assertEquals(201, status("POST", "/asks/public/$token/answer?type=audio/wav", "application/octet-stream", AskCrypto.sealBytes(key, wav(2, loud = 0))))
        app.close(); app = launch()
        see("Rose answered")
        see("Where were you born?")
        shot("home-no-levels")
        openAnswer()
        rule.waitUntil(20_000) { var n = 0; app.onActivity { n = ViewModelProvider(it)[AppViewModel::class.java].deck.measured.size }; n > 0 } // measured, and still no shape
        shot("answer-silent")
        tap("Listen")
        see("Say something back to Rose") // it played to its end
        see("The recording could not be opened.", part = true, gone = true)
        tap("Back")
        deleteAccount(password)
    }

    /** Declined, at rest, and someone who has died. */
    @Test fun aPersonIsNeverChased() {
        var app = launch()
        val (_, password) = signUp()
        val (first, key) = ask("Where were you born?")
        assertEquals(200, status("POST", "/asks/public/$first/decline", "application/json", "{}".toByteArray()))
        app.close(); app = launch()
        see("Would rather not answer the last one")
        tap("Rose")
        see("Rose would rather not answer this one.", part = true)
        shot("person-declined")
        assertEquals(201, status("POST", "/asks/public/$first/answer?type=audio/mp4", "application/octet-stream", AskCrypto.sealBytes(key, asset("answer.mp4"))))
        app.close(); app = launch()
        see("Rose answered")
        tap("Rose")
        tap("Stop asking Rose")
        see("Heirloom will stop waiting for Rose", part = true)
        tap("Rose has died")
        see("Undo “Rose has died”")
        see("Ask Rose another question", gone = true)
        tap("Back")
        see("1 answer, kept")
        see("Rose answered", gone = true) // not announced, though nobody has heard it
        tap("Rose")
        see("Rose’s voice") // gently, before anything else
        see("Listen", gone = true)
        shot("person-died")
        tap("Go on")
        tap("New. Hear it")
        tap("Go on without listening")
        see("Share this answer")
        see("Say something back to Rose", gone = true) // nothing that invites an answer
        see("This was a hard one to hear", gone = true)
        see("When you are ready, you could ask", gone = true)
        shot("answer-died")
        assertEquals(0, reminders())
        tap("Back")
        see("Undo “Rose has died”") // back where they were, not at the gentle screen again
        tap("Undo “Rose has died”")
        see("Ask Rose another question")
        tap("Back")
        deleteAccount(password)
    }

    /** A lost phone: the code brings the voices back. A code replaced elsewhere is forgotten, and a second writer loses nothing. */
    @Test fun theRecoveryCodeBringsEveryVoiceBack() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        var app = launch()
        val (email, password) = signUp()
        val (token, key) = ask("Where were you born?")
        val body = JSONObject().put("text", AskCrypto.sealText(key, "In a blue house, in 1948.")).toString().toByteArray()
        assertEquals(201, status("POST", "/asks/public/$token/answer", "application/json", body))
        app.close(); app = launch()
        tap("Read it")
        tap("Back")
        tap("If you lose this phone, you lose these voices. Make a recovery code")
        tap("Make my code")
        see("Your recovery code")
        shot("recovery-code")
        val code = Store.of(context).code!!
        assertEquals(setOf(mark("heard", token)), Backup.open(code, copy().getString("blob")).marks)

        // Another phone: nothing here but the password.
        app.close()
        Store.of(context).clear()
        app = launch()
        signIn(email, password)
        see("1 question was asked from another phone or browser.", part = true)
        shot("locked")
        tap("Use my recovery code")
        type("Recovery code", Backup.newCode())
        tap("Open my voices")
        see("That code did not open your voices.", part = true)
        rule.onNode(field("Recovery code")).performTextReplacement(code.lowercase().replace("-", " ").replace("0", "o").replace("1", "l"))
        tap("Open my voices")
        see("Your voices are back on this device.")
        tap("Back")
        see("1 answer") // open again, and known to have been heard
        assertEquals(key, Store.of(context).run { kept.keys.values.single() })

        // Another device saves a mark of its own: both sets are kept.
        val there = Backup.open(code, copy().getString("blob"))
        val version = copy().getInt("version")
        assertEquals(200, put(there.copy(marks = there.marks + mark("hard", token)).seal(code), version))
        assertEquals(409, put(there.seal(code), version)) // the older reading is refused
        app.close(); app = launch()
        see("1 answer")
        rule.waitUntil(10_000) { mark("hard", token) in Store.of(context).kept.marks }

        // Another device made a new code: this one is forgotten, and the new one is asked for.
        assertEquals(200, put(there.seal(Backup.newCode()), copy().getInt("version")))
        app.close(); app = launch()
        tap("If you lose this phone, you lose these voices. Make a recovery code")
        see("Bring your voices back")
        assertEquals(null, Store.of(context).code)
        tap("I lost my code. Make a new one")
        see("The old one stops working", part = true)
        tap("Yes, make a new code")
        see("Your recovery code")
        val newest = Store.of(context).code!!
        assertEquals(setOf(key), Backup.open(newest, copy().getString("blob")).keys.values.toSet())
        // A replacement whose save was lost: the old copy is still there, and the new code must outlive it.
        val pending = Backup.newCode()
        Store.of(context).run { this.code = pending; replacing = true }
        app.close(); app = launch()
        see("1 answer")
        rule.waitUntil(10_000) { !Store.of(context).replacing }
        assertEquals(pending, Store.of(context).code)
        assertEquals(setOf(key), Backup.open(pending, copy().getString("blob")).keys.values.toSet())
        deleteAccount(password)
    }

    private fun copy() = JSONObject(get("/asks/backup", bearer = true))
    private fun put(blob: String, version: Int) =
        status("PUT", "/asks/backup", "application/json", JSONObject().put("blob", blob).put("version", version).toString().toByteArray(), bearer = true)

    /**
     * What the web recorder now sends first: fragmented MP4 with AAC. It must play
     * and be measured straight from memory, with no file name to hint at its kind.
     * The asset is three seconds of a 440 Hz tone, made with:
     * ffmpeg -f lavfi -i "sine=frequency=440:duration=3" -c:a aac -b:a 32k -movflags frag_keyframe+empty_moov+default_base_moof answer.mp4
     */
    @Test fun aSpokenAnswerInMp4PlaysAndIsMeasured() {
        var app = launch()
        val (_, password) = signUp()
        val (token, key) = ask("What games did you play as a child?")
        val mp4 = InstrumentationRegistry.getInstrumentation().context.assets.open("answer.mp4").use { it.readBytes() }
        assertEquals(201, status("POST", "/asks/public/$token/answer?type=audio/mp4", "application/octet-stream", AskCrypto.sealBytes(key, mp4)))
        app.close(); app = launch()
        openAnswer()
        rule.waitUntil(10_000) {
            var ms = 0
            app.onActivity { ms = ViewModelProvider(it)[AppViewModel::class.java].deck.measured.values.firstOrNull()?.durationMs ?: 0 }
            ms in 2500..3500
        }
        tap("Listen") // accepted by MediaPlayer
        see("Pause")
        assertTrue(mp4.isNotEmpty() && !InstrumentationRegistry.getInstrumentation().targetContext.cacheDir.walk().any { it.isFile && it.length() == mp4.size.toLong() })

        // The words, typed by hand: a tone holds none, and not every phone can write a recording down.
        // Typing by hand is offered whether or not this phone can write it down itself.
        see("Say something back to Rose") // it has played to its end
        see("/ 0:03", part = true)
        if (canWrite(app)) see("Done on this phone. The recording is not sent anywhere.")
        else see("This phone cannot write recordings down by itself yet.")
        tap("Type the words myself")
        val words = "We played marbles under the tree."
        type("What Rose said", words)
        tap("Keep these words")
        see("Written down on this phone")
        see(words)
        shot("written-down")
        // The server holds them sealed with the ask's key.
        assertEquals(words, AskCrypto.openText(key, JSONObject(get("/asks/public/$token")).getString("transcript")))

        // Corrected, and then in the book beside the code.
        tap("Correct the words")
        rule.onNode(field("What Rose said")).performTextReplacement("$words Every day.")
        tap("Keep these words")
        see("$words Every day.")
        tap("Back")
        tap("Make a book of the answers")
        see("$words Every day.")
        see("Scan to listen.", part = true)
        tap("Back")

        deleteAccount(password)
        app.close()
    }

    /**
     * Real recognition, where this device has an on-device recogniser with a
     * pack for its language. The asset is a synthetic voice with pauses of three
     * and four seconds between its sentences, made on a Mac with:
     * say -o say.aiff "My mother cooked chicken and rice every Sunday. [[slnc 3000]] We all sat at the long table in the kitchen. [[slnc 4000]] After lunch my father played the guitar, and the children danced in the yard until it was dark. [[slnc 3000]] Those were the happiest days of my life."
     * ffmpeg -i say.aiff -ac 1 -c:a aac -b:a 32k spoken.m4a
     */
    @Test fun thisPhoneWritesASpokenAnswerDown() {
        var app = launch()
        val (_, password) = signUp()
        val (token, key) = ask("What did your mother cook on Sundays?")
        val m4a = InstrumentationRegistry.getInstrumentation().context.assets.open("spoken.m4a").use { it.readBytes() }
        assertEquals(201, status("POST", "/asks/public/$token/answer?type=audio/mp4", "application/octet-stream", AskCrypto.sealBytes(key, m4a)))
        app.close(); app = launch()
        see("Rose answered")
        shot("home-no-levels-alone") // her only answer has no levels: the row in the list is the dot, as on the iPhone
        // It came with no shape: its dot alone until this phone has measured it, and then its rings.
        // For the first picture the measuring is kept waiting: every thread it could run on is held.
        val hold = CountDownLatch(1)
        repeat(Runtime.getRuntime().availableProcessors().coerceAtLeast(2)) { CoroutineScope(Dispatchers.Default).launch { hold.await() } }
        fun shapes(): List<Measured> { var m = emptyList<Measured>(); app.onActivity { m = ViewModelProvider(it)[AppViewModel::class.java].deck.measured.values.toList() }; return m }
        try {
            openAnswer()
            shot("answer-no-levels")
            assertTrue(shapes().isEmpty())
        } finally {
            hold.countDown()
        }
        rule.waitUntil(30_000) { shapes().any { shaped(it.levels) != null } }
        shot("answer-no-levels-measured")
        tap("Listen")
        see("Pause")
        tap("Pause")
        see("Say something back to Rose")
        val can = canWrite(app)
        if (can) {
            tap("Write it down")
            rule.waitUntil(90_000) { rule.onAllNodes(field("What Rose said")).fetchSemanticsNodes().isNotEmpty() }
            val heard = rule.onNode(field("What Rose said")).fetchSemanticsNode().config[SemanticsProperties.EditableText].text.lowercase()
            // One word from each of the four sentences: none is dropped at a pause.
            assertTrue("heard: $heard", listOf("chicken", "kitchen", "guitar", "happiest").all { it in heard })
            tap("Keep these words")
            see("Written down on this phone")
        }
        tap("Back")
        deleteAccount(password)
        app.close()
        assumeTrue("this device has no on-device recogniser with a pack for its language: recognition not tested", can)
    }

    /** With the app closed, the phone itself finds the answer and says who it is from, once. */
    @Test fun anAnswerRaisesANoticeWithNoPushService() {
        var app = launch()
        val (_, password) = signUp()
        val (token, key) = ask("Where were you born?")
        tap("Your people")
        see("Asked ", part = true)
        app.close()
        runCheck()
        assertEquals(null, notice()) // nothing has been answered yet

        val body = JSONObject().put("text", AskCrypto.sealText(key, "In a blue house, in 1948.")).toString().toByteArray()
        assertEquals(201, status("POST", "/asks/public/$token/answer", "application/json", body))
        runCheck()
        rule.waitUntil(30_000) { notice() == "Rose answered" }
        notes.cancelAll()
        runCheck()
        assertEquals(null, notice()) // told once is enough

        app = launch()
        see("Rose answered")
        rule.waitUntil(10_000) { jobs.getPendingJob(AnswerCheck.JOB) == null } // nothing is waiting, so nothing is checked
        deleteAccount(password)
    }

    private val notes = InstrumentationRegistry.getInstrumentation().targetContext.getSystemService(NotificationManager::class.java)
    private val jobs = InstrumentationRegistry.getInstrumentation().targetContext.getSystemService(JobScheduler::class.java)
    private fun notice() = notes.activeNotifications.firstOrNull { it.notification.channelId == "answers" }?.notification?.extras?.getString("android.title")
    private fun runCheck() {
        rule.waitUntil(10_000) { jobs.getPendingJob(AnswerCheck.JOB) != null }
        shell("cmd jobscheduler run -f blue.heirloom.app ${AnswerCheck.JOB}")
        Thread.sleep(4000)
    }

    /** The local reminder was tapped: the ask form, with their name in it. */
    @Test fun theReminderOpensTheAskFormWithTheirName() {
        var app = launch()
        shot("sign-in")
        val (_, password) = signUp()
        app.close()
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        app = launch(Intent(context, MainActivity::class.java).putExtra(Reminder.NAME, "Amina Sophia"))
        rule.waitUntil(10_000) { rule.onAllNodes(field("Who would you like to ask?")).fetchSemanticsNodes().isNotEmpty() }
        assertEquals("Amina Sophia", typed("Who would you like to ask?"))
        deleteAccount(password)
        app.close()
    }

    // ── steps ──

    /** Taps the answer leading the home screen, and waits until home has gone. */
    private fun openAnswer() {
        tap("Listen")
        see("Rose answered", gone = true)
        see("Rose") // their name, alone
    }

    private fun typed(label: String) = rule.onNode(field(label)).fetchSemanticsNode().config[SemanticsProperties.EditableText].text
    private fun enabled(s: String) = !rule.onAllNodes(text(s))[0].fetchSemanticsNode().config.contains(SemanticsProperties.Disabled)

    /** Taps a button of the system's own, such as the one that allows the microphone. */
    private fun system(label: String) {
        val ui = InstrumentationRegistry.getInstrumentation().uiAutomation
        for (i in 0 until 50) {
            val b = ui.rootInActiveWindow?.findAccessibilityNodeInfosByText(label)?.firstOrNull { it.isClickable }
            if (b != null) { b.performAction(AccessibilityNodeInfo.ACTION_CLICK); return }
            Thread.sleep(200)
        }
        throw AssertionError("not on the system's screen: $label")
    }

    private fun asset(name: String) = InstrumentationRegistry.getInstrumentation().context.assets.open(name).use { it.readBytes() }
    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    /** What the server holds opens with the ask's key to a real recording, and its shape, if it has one, to a shape. */
    private fun heardIn(key: String, path: String, shape: String?) {
        val sealed = URL(api + path).readBytes()
        assertTrue(runCatching { AskCrypto.openBytes(AskCrypto.newKey(), sealed) }.isFailure)
        val measured = measure(Recorded(AskCrypto.openBytes(key, sealed))) { true }!!
        assertTrue("${measured.durationMs} ms", measured.durationMs > 1500)
        // An emulator without a microphone records silence, which rightly has no shape.
        if (shape != null) assertTrue(decodeShape(AskCrypto.openText(key, shape)) != null)
        println("shape from the microphone: ${shape != null}")
    }

    private fun signIn(email: String, password: String) {
        tap("I already have an account")
        see("Welcome back.")
        type("Email", email)
        type("Password", password)
        tap("Sign in")
    }

    private fun shell(command: String): String =
        ParcelFileDescriptor.AutoCloseInputStream(InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand(command)).use { it.readBytes().decodeToString() }

    /** The app's alarms still to come. A cancelled one stays in the dump's history, which has no "Alarm{" line. */
    private fun reminders() = shell("dumpsys alarm").lines().count { "Alarm{" in it && it.trim().endsWith(" blue.heirloom.app}") }

    /** For a picture only: puts the keyboard away, if it is up. Back with no keyboard would leave the app. */
    private fun keyboardDown() {
        if (InstrumentationRegistry.getArguments().getString("shots") == null) return
        Thread.sleep(800)
        if ("mInputShown=true" in shell("dumpsys input_method")) shell("input keyevent 4")
    }

    /** With `-Pandroid.testInstrumentationRunnerArguments.shots=1`, keeps a picture of the screen in the device's Download folder. */
    private fun shot(name: String) {
        if (InstrumentationRegistry.getArguments().getString("shots") == null) return
        runCatching { rule.waitForIdle() }
        Thread.sleep(1200) // the rise, and the keyboard
        // Under this rule the page only moves while the test waits on it: what the risen keyboard scrolled into view needs its frames too.
        runCatching { rule.waitForIdle() }
        Thread.sleep(300)
        shell("screencap -p /sdcard/Download/heirloom-$name.png")
    }

    /** Signs up a new member, question first, and returns their email and password. The ask form is left empty unless [keep]. */
    private fun signUp(keep: Boolean = false, written: Boolean = false): Pair<String, String> {
        if (!written) {
            type("Who would you like to ask?", "Rose")
            type("Your question", first)
            tap("Ask this question")
        }
        see("“$first”")
        type("Your first name", "Maya")
        type("Your last name", "Tester")
        val email = "ui-${UUID.randomUUID().toString().take(8)}@example.test"
        val password = UUID.randomUUID().toString()
        type("Email", email)
        type(NEW_PASSWORD, password)
        val drawn = { typed(NEW_PASSWORD) }
        assertTrue(password != drawn()) // dots
        tap("Show password")
        see("Hide password")
        assertEquals(password, drawn())
        tap("Hide password")
        rule.onNode(isToggleable()).performScrollTo().performClick()
        tap("Keep my question")
        see("Ask someone a question")
        if (!keep) listOf("Who would you like to ask?", "Your question").forEach { rule.onNode(field(it)).performTextReplacement("") }
        return email to password
    }

    private fun deleteAccount(password: String) {
        tap("Delete my account")
        see("This cannot be undone", part = true)
        type("Your password", password)
        shot("delete-keyboard") // the button after the field shows above the keyboard
        tap("Delete my account and everything in it")
        tap("Yes, delete it all for good")
        see("Your account has been deleted.")
        see("Ask this question")
    }

    /** Whether this device can write a recording down by itself, once the open answer has found out. */
    private fun canWrite(app: ActivityScenario<MainActivity>): Boolean {
        var can: Boolean? = null
        rule.waitUntil(10_000) {
            app.onActivity { can = ViewModelProvider(it)[AppViewModel::class.java].canWrite }
            can != null
        }
        return can!!
    }

    private fun text(s: String) = hasText(s, ignoreCase = true)

    private fun see(s: String, part: Boolean = false, gone: Boolean = false, wait: Long = 30_000) {
        val m = if (part) hasText(s, substring = true) else text(s)
        try {
            // Long: the local worker is shared, and stalls while it rebuilds after an edit.
            rule.waitUntil(wait) { rule.onAllNodes(m).fetchSemanticsNodes().isEmpty() == gone }
        } catch (e: Throwable) {
            shot("failed") // what was on the screen instead
            // And in words, under the tag SEEFAIL: a picture does not say what was scrolled out of sight.
            runCatching { rule.onAllNodes(isRoot(), useUnmergedTree = true).printToString(99).lines().forEach { Log.e("SEEFAIL", it) } }
            throw AssertionError("${if (gone) "still there" else "not seen"}: $s", e)
        }
    }

    private fun tap(s: String) {
        see(s)
        val node = rule.onAllNodes(text(s))[0]
        // After typing, the keyboard rises over a moment and the page above it shrinks, which scrolls the
        // field back into view and the button out of it. A tap sent meanwhile lands on nothing, and nothing
        // says so. So: scroll to it until it, and everything it sits in, has held still for three looks, and only then tap.
        var before: List<Rect>? = null
        var held = 0
        rule.waitUntil(15_000) {
            node.performScrollTo()
            // What is left of it after clipping, and of each thing around it: the page's own box shrinks as the keyboard rises.
            val now = generateSequence(node.fetchSemanticsNode()) { it.parent }.map { it.boundsInWindow }.toList()
            held = if (now == before && now[0].height > 0f) held + 1 else 0
            before = now
            if (held < 2) Thread.sleep(150)
            held >= 2
        }
        node.performClick()
    }

    private fun field(label: String) =
        hasContentDescription(label) and SemanticsMatcher("editable") { it.config.getOrNull(SemanticsProperties.EditableText) != null }

    private fun type(label: String, value: String) {
        rule.waitUntil(10_000) { rule.onAllNodes(field(label)).fetchSemanticsNodes().isNotEmpty() }
        rule.onNode(field(label)).performScrollTo().performTextInput(value)
    }

    /** Asks, and reads the token and key off the share card. */
    private fun ask(question: String): Pair<String, String> {
        // The first question is asked from home. Later ones are a tap away.
        rule.waitUntil(30_000) { rule.onAllNodes(field("Who would you like to ask?") or text("Ask a question")).fetchSemanticsNodes().isNotEmpty() }
        if (rule.onAllNodes(text("Ask a question")).fetchSemanticsNodes().isNotEmpty()) tap("Ask a question")
        // Replaced, not added to: asking twice without leaving keeps the last name in the box.
        rule.waitUntil(10_000) { rule.onAllNodes(field("Who would you like to ask?")).fetchSemanticsNodes().isNotEmpty() }
        rule.onNode(field("Who would you like to ask?")).performScrollTo().performTextReplacement("Rose")
        type("Your question", question)
        tap("Ask this question")
        val made = link()
        if (question.startsWith("What did your mother")) shot("share-card")
        return made
    }

    private fun link(): Pair<String, String> {
        // The link is not drawn. The copy action carries it.
        val shown = SemanticsMatcher.keyIsDefined(ShareLink)
        rule.waitUntil(30_000) { rule.onAllNodes(shown).fetchSemanticsNodes().isNotEmpty() }
        val link = rule.onNode(shown).fetchSemanticsNode().config[ShareLink]
        see("https://heirloom.blue/q/", part = true, gone = true)
        see("Ready for Rose")
        val key = link.substringAfter('#')
        assertTrue(AskCrypto.isKey(key))
        return link.substringBefore('#').substringAfterLast('/') to key
    }

    // ── the relative's side ──

    private fun status(method: String, path: String, type: String? = null, body: ByteArray? = null, bearer: Boolean = false): Int {
        val c = URL(api + path).openConnection() as HttpURLConnection
        c.requestMethod = method
        c.connectTimeout = 5000
        if (bearer) c.setRequestProperty("Authorization", "Bearer " + Store.of(InstrumentationRegistry.getInstrumentation().targetContext).token)
        if (body != null) {
            c.doOutput = true
            c.setRequestProperty("Content-Type", type)
            c.outputStream.use { it.write(body) }
        }
        return c.responseCode.also { c.disconnect() }
    }

    private fun get(path: String, bearer: Boolean = false): String = (URL(api + path).openConnection() as HttpURLConnection).run {
        if (bearer) setRequestProperty("Authorization", "Bearer " + Store.of(InstrumentationRegistry.getInstrumentation().targetContext).token)
        inputStream.use { it.readBytes().decodeToString() }
    }

    /** A quiet 440 Hz tone: 8 kHz, 16-bit mono PCM. With [loud] at 0 it is silence. */
    private fun wav(seconds: Int, loud: Int = 3000): ByteArray {
        val rate = 8000; val n = rate * seconds
        val b = ByteBuffer.allocate(44 + n * 2).order(ByteOrder.LITTLE_ENDIAN)
        b.put("RIFF".toByteArray()).putInt(36 + n * 2).put("WAVEfmt ".toByteArray())
        b.putInt(16).putShort(1).putShort(1).putInt(rate).putInt(rate * 2).putShort(2).putShort(16)
        b.put("data".toByteArray()).putInt(n * 2)
        for (i in 0 until n) b.putShort((loud * sin(i * 2 * PI * 440 / rate)).toInt().toShort())
        return ByteArrayOutputStream().apply { write(b.array()) }.toByteArray()
    }
}
