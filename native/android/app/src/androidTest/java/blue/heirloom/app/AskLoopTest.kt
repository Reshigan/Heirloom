package blue.heirloom.app

import android.app.NotificationManager
import android.app.job.JobScheduler
import android.content.Context
import android.content.Intent
import android.os.ParcelFileDescriptor
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.junit4.createEmptyComposeRule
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
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.UUID
import kotlin.math.PI
import kotlin.math.sin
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

    @Test fun askAnswerReplyRemoveBookDelete() {
        var app = launch()
        val (email, password) = signUp()
        see("Another") // one starter question, and the way to the next
        shot("home-empty")

        // A spoken answer.
        var (token, key) = ask("What did your mother cook on Sundays?")
        see("Sent today. Waiting for Gogo.")
        see("Send again", gone = true) // only once it has waited three days
        assertEquals(201, status("POST", "/asks/public/$token/answer?type=audio/wav", "application/octet-stream", AskCrypto.sealBytes(key, wav(2))))
        app.close(); app = launch()
        see("Gogo answered") // unheard: it leads the screen
        shot("home-unheard")
        openAnswer()
        see("Say something back", gone = true) // nothing but the name, the question and Listen
        shot("answer-before-listen")
        tap("Listen") // one tap: decrypted, accepted by MediaPlayer, and playing
        see("Pause")
        assertEquals(1, reminders()) // heard for the first time: the reminder is set

        // The voice stops, and what comes after rises.
        see("Let the family hear this")
        see("Ask Gogo another question")
        shot("answer-after-playback")
        tap("Say something back")
        type("Say something back to Gogo", "Thank you, Gogo.")
        tap("Send reply")
        see("Thandi: Thank you, Gogo.")

        // Heard: it no longer leads. Remove: two taps, then the link is dead.
        tap("Back")
        see("Gogo answered · 1 reply")
        see("Gogo answered", gone = true)
        tap("Remove")
        tap("Tap again to remove. The link stops working and any recording is deleted.")
        see("Their voice is kept for your family, encrypted.") // the empty state
        assertEquals(404, status("GET", "/asks/public/$token"))

        // A typed answer, then the book.
        ask("Where were you born?").let { token = it.first; key = it.second }
        assertEquals(0, reminders()) // asked again first: the reminder is gone
        val body = JSONObject().put("text", AskCrypto.sealText(key, "In Umlazi, in 1948.")).toString().toByteArray()
        assertEquals(201, status("POST", "/asks/public/$token/answer", "application/json", body))
        app.close(); app = launch()
        openAnswer()
        see("In Umlazi, in 1948.")
        see("Listen", gone = true) // typed: the same staging, with nothing to play
        tap("Ask Gogo another question")
        assertEquals("Gogo", rule.onNode(field("Who are you asking?")).fetchSemanticsNode().config[SemanticsProperties.EditableText].text)
        see("Gogo answered") // read, so heard: a bone row,
        assertTrue(rule.onAllNodes(text("Gogo answered") and SemanticsMatcher.keyIsDefined(SemanticsProperties.Heading)).fetchSemanticsNodes().isEmpty()) // and it no longer leads
        tap("Make them into a book to print or keep")
        see("Our family's answers") // the cover
        see("1 answer")
        see("Print the book")
        shot("book-cover")
        see("In Umlazi, in 1948.")

        // Delete the account: a wrong password is said inline and changes nothing; the right one ends at sign-in.
        tap("Back to questions")
        tap("Delete my account")
        see("This cannot be undone", part = true)
        type("Your password", "not-the-password")
        tap("Delete my account and everything in it")
        see("Keep my account")
        tap("Yes, delete it all for good")
        see("Incorrect password.")
        shot("delete-wrong-password")
        rule.onNode(field("Your password")).performClick() // the keyboard comes up under the message
        shot("delete-wrong-password-keyboard")
        rule.onNode(field("Your password")).performTextReplacement(password)
        tap("Delete my account and everything in it")
        tap("Yes, delete it all for good")
        see("Your account has been deleted.")
        see("Sign in")
        see("Hide password", gone = true) // the deleted member's password field is not carried over
        val login = JSONObject().put("email", email).put("password", password).toString().toByteArray()
        assertEquals(401, status("POST", "/auth/login", "application/json", login))
        assertEquals(404, status("GET", "/asks/public/$token"))
        app.close()
    }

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
        var voice: Voice? = null
        rule.waitUntil(10_000) {
            app.onActivity { voice = ViewModelProvider(it)[AppViewModel::class.java].voice }
            voice != null
        }
        assertEquals(1f, voice!!.peaks.max(), 0f)
        assertTrue("measured ${voice!!.durationMs} ms", voice!!.durationMs in 2500..3500)
        tap("Listen") // accepted by MediaPlayer
        see("Pause")
        assertTrue(mp4.isNotEmpty() && !InstrumentationRegistry.getInstrumentation().targetContext.cacheDir.walk().any { it.isFile && it.length() == mp4.size.toLong() })

        // The words, typed by hand: a tone holds none, and not every phone can write a recording down.
        // Typing by hand is offered whether or not this phone can write it down itself.
        see("Say something back") // it has played to its end
        see("/ 0:03", part = true)
        if (canWrite(app)) see("Done on this phone. The recording is not sent anywhere.")
        else see("This phone cannot write recordings down by itself yet.")
        tap("Type the words myself")
        val words = "We played morabaraba under the tree."
        type("What Gogo said", words)
        tap("Keep these words")
        see("Written down on this phone")
        see(words)
        shot("written-down")
        // The server holds them sealed with the ask's key.
        assertEquals(words, AskCrypto.openText(key, JSONObject(get("/asks/public/$token")).getString("transcript")))

        // Corrected, and then in the book beside the code.
        tap("Correct the words")
        rule.onNode(field("What Gogo said")).performTextReplacement("$words Every day.")
        tap("Keep these words")
        see("$words Every day.")
        tap("Back")
        tap("Make them into a book to print or keep")
        see("$words Every day.")
        see("Scan to listen.", part = true)
        tap("Back to questions")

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
        openAnswer()
        tap("Listen")
        see("Pause")
        tap("Pause")
        see("Say something back")
        val can = canWrite(app)
        if (can) {
            tap("Write it down")
            rule.waitUntil(90_000) { rule.onAllNodes(field("What Gogo said")).fetchSemanticsNodes().isNotEmpty() }
            val heard = rule.onNode(field("What Gogo said")).fetchSemanticsNode().config[SemanticsProperties.EditableText].text.lowercase()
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
        see("Sent today. Waiting for Gogo.")
        app.close()
        runCheck()
        assertEquals(null, notice()) // nothing has been answered yet

        val body = JSONObject().put("text", AskCrypto.sealText(key, "In Umlazi, in 1948.")).toString().toByteArray()
        assertEquals(201, status("POST", "/asks/public/$token/answer", "application/json", body))
        runCheck()
        rule.waitUntil(30_000) { notice() == "Gogo answered" }
        notes.cancelAll()
        runCheck()
        assertEquals(null, notice()) // told once is enough

        app = launch()
        see("Gogo answered")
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
        app = launch(Intent(context, MainActivity::class.java).putExtra(Reminder.NAME, "Ouma Sannie"))
        rule.waitUntil(10_000) { rule.onAllNodes(field("Who are you asking?")).fetchSemanticsNodes().isNotEmpty() }
        assertEquals("Ouma Sannie", rule.onNode(field("Who are you asking?")).fetchSemanticsNode().config[SemanticsProperties.EditableText].text)
        deleteAccount(password)
        app.close()
    }

    // ── steps ──

    /** Taps the answer leading the home screen, and waits until home has gone. */
    private fun openAnswer() {
        tap("Listen")
        see("Gogo answered", gone = true)
        see("Gogo") // their name, alone
    }

    private fun shell(command: String): String =
        ParcelFileDescriptor.AutoCloseInputStream(InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand(command)).use { it.readBytes().decodeToString() }

    /** The app's alarms still to come. A cancelled one stays in the dump's history, which has no "Alarm{" line. */
    private fun reminders() = shell("dumpsys alarm").lines().count { "Alarm{" in it && it.trim().endsWith(" blue.heirloom.app}") }

    /** With `-Pandroid.testInstrumentationRunnerArguments.shots=1`, keeps a picture of the screen in the device's Download folder. */
    private fun shot(name: String) {
        if (InstrumentationRegistry.getArguments().getString("shots") == null) return
        runCatching { rule.waitForIdle() }
        Thread.sleep(1200) // the rise, and the keyboard
        shell("screencap -p /sdcard/Download/heirloom-$name.png")
    }

    /** Signs up a new member and returns their email and password. */
    private fun signUp(): Pair<String, String> {
        tap("I am new here. Create an account")
        type("Your first name", "Thandi")
        type("Your last name", "Tester")
        val email = "ui-${UUID.randomUUID().toString().take(8)}@example.test"
        val password = UUID.randomUUID().toString()
        type("Email", email)
        type("Password", password)
        val drawn = { rule.onNode(field("Password")).fetchSemanticsNode().config[SemanticsProperties.EditableText].text }
        assertTrue(password != drawn()) // dots
        tap("Show password")
        see("Hide password")
        assertEquals(password, drawn())
        tap("Hide password")
        rule.onNode(isToggleable()).performScrollTo().performClick()
        tap("Create my account")
        see("Who are you asking?")
        return email to password
    }

    private fun deleteAccount(password: String) {
        tap("Delete my account")
        see("This cannot be undone", part = true)
        type("Your password", password)
        tap("Delete my account and everything in it")
        tap("Yes, delete it all for good")
        see("Your account has been deleted.")
        see("Sign in")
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
            throw AssertionError("${if (gone) "still there" else "not seen"}: $s", e)
        }
    }

    private fun tap(s: String) {
        see(s)
        rule.onAllNodes(text(s))[0].performScrollTo().performClick()
    }

    private fun field(label: String) =
        hasContentDescription(label) and SemanticsMatcher("editable") { it.config.getOrNull(SemanticsProperties.EditableText) != null }

    private fun type(label: String, value: String) {
        rule.waitUntil(10_000) { rule.onAllNodes(field(label)).fetchSemanticsNodes().isNotEmpty() }
        rule.onNode(field(label)).performScrollTo().performTextInput(value)
    }

    /** Asks, and reads the token and key off the share card. */
    private fun ask(question: String): Pair<String, String> {
        if (rule.onAllNodes(text("Ask another question")).fetchSemanticsNodes().isNotEmpty()) tap("Ask another question")
        type("Who are you asking?", "Gogo")
        type("Your question", question)
        tap("Get the link")
        // The link is not drawn. The "Copy the link" action carries it.
        val shown = SemanticsMatcher.keyIsDefined(ShareLink)
        rule.waitUntil(10_000) { rule.onAllNodes(shown).fetchSemanticsNodes().isNotEmpty() }
        val link = rule.onNode(shown).fetchSemanticsNode().config[ShareLink]
        see("https://heirloom.blue/q/", part = true, gone = true)
        see("Ready for Gogo")
        see("We will tell you here when Gogo answers.")
        if (question.startsWith("What did your mother")) shot("share-card")
        val key = link.substringAfter('#')
        assertTrue(AskCrypto.isKey(key))
        return link.substringBefore('#').substringAfterLast('/') to key
    }

    // ── the relative's side ──

    private fun status(method: String, path: String, type: String? = null, body: ByteArray? = null): Int {
        val c = URL(api + path).openConnection() as HttpURLConnection
        c.requestMethod = method
        c.connectTimeout = 5000
        if (body != null) {
            c.doOutput = true
            c.setRequestProperty("Content-Type", type)
            c.outputStream.use { it.write(body) }
        }
        return c.responseCode.also { c.disconnect() }
    }

    private fun get(path: String): String = URL(api + path).readText()

    /** A quiet 440 Hz tone: 8 kHz, 16-bit mono PCM. */
    private fun wav(seconds: Int): ByteArray {
        val rate = 8000; val n = rate * seconds
        val b = ByteBuffer.allocate(44 + n * 2).order(ByteOrder.LITTLE_ENDIAN)
        b.put("RIFF".toByteArray()).putInt(36 + n * 2).put("WAVEfmt ".toByteArray())
        b.putInt(16).putShort(1).putShort(1).putInt(rate).putInt(rate * 2).putShort(2).putShort(16)
        b.put("data".toByteArray()).putInt(n * 2)
        for (i in 0 until n) b.putShort((3000 * sin(i * 2 * PI * 440 / rate)).toInt().toShort())
        return ByteArrayOutputStream().apply { write(b.array()) }.toByteArray()
    }
}
