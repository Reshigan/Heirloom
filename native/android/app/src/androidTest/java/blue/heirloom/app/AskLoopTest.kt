package blue.heirloom.app

import android.content.Context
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
        InstrumentationRegistry.getInstrumentation().targetContext
            .getSharedPreferences("heirloom", Context.MODE_PRIVATE).edit().clear().commit()
    }

    @Test fun askAnswerReplyRemoveBookDelete() {
        var app = ActivityScenario.launch(MainActivity::class.java)
        val (email, password) = signUp()
        see("Or start with one of these:")

        // A spoken answer.
        var (token, key) = ask("What did your mother cook on Sundays?")
        assertEquals(201, status("POST", "/asks/public/$token/answer?type=audio/wav", "application/octet-stream", AskCrypto.sealBytes(key, wav(2))))
        app.close(); app = ActivityScenario.launch(MainActivity::class.java)
        tap("Listen")
        see("Play the recording") // decrypted and accepted by MediaPlayer
        tap("Play the recording")
        see("Pause")

        // Reply.
        type("Say something back to Gogo", "Thank you, Gogo.")
        tap("Send reply")
        see("Thandi: Thank you, Gogo.")

        // Remove: two taps, then the link is dead.
        tap("Back")
        tap("Remove")
        tap("Tap again to remove. The link stops working and any recording is deleted.")
        see("Their voice is kept for your family, encrypted.") // the empty state
        assertEquals(404, status("GET", "/asks/public/$token"))

        // A typed answer, then the book.
        ask("Where were you born?").let { token = it.first; key = it.second }
        val body = JSONObject().put("text", AskCrypto.sealText(key, "In Umlazi, in 1948.")).toString().toByteArray()
        assertEquals(201, status("POST", "/asks/public/$token/answer", "application/json", body))
        app.close(); app = ActivityScenario.launch(MainActivity::class.java)
        tap("Listen")
        see("In Umlazi, in 1948.")
        tap("Back")
        tap("Make them into a book to print or keep")
        see("In Umlazi, in 1948.")
        see("Print, or save as PDF")

        // Delete the account: a wrong password is said inline and changes nothing; the right one ends at sign-in.
        tap("Back to questions")
        tap("Delete my account")
        see("This cannot be undone", part = true)
        type("Your password", "not-the-password")
        tap("Delete my account and everything in it")
        tap("Yes, delete it all for good")
        see("Incorrect password.")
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
        var app = ActivityScenario.launch(MainActivity::class.java)
        val (_, password) = signUp()
        val (token, key) = ask("What games did you play as a child?")
        val mp4 = InstrumentationRegistry.getInstrumentation().context.assets.open("answer.mp4").use { it.readBytes() }
        assertEquals(201, status("POST", "/asks/public/$token/answer?type=audio/mp4", "application/octet-stream", AskCrypto.sealBytes(key, mp4)))
        app.close(); app = ActivityScenario.launch(MainActivity::class.java)
        tap("Listen")
        see("Play the recording") // accepted by MediaPlayer
        var voice: Voice? = null
        rule.waitUntil(10_000) {
            app.onActivity { voice = ViewModelProvider(it)[AppViewModel::class.java].voice }
            voice != null
        }
        assertEquals(1f, voice!!.peaks.max(), 0f)
        assertTrue("measured ${voice!!.durationMs} ms", voice!!.durationMs in 2500..3500)
        see("0:00 / 0:03")
        tap("Play the recording")
        see("Pause")
        assertTrue(mp4.isNotEmpty() && !InstrumentationRegistry.getInstrumentation().targetContext.cacheDir.walk().any { it.isFile && it.length() == mp4.size.toLong() })

        // The words, typed by hand: a tone holds none, and not every phone can write a recording down.
        tap("Pause")
        if (canWrite(app)) {
            see("Done on this phone. The recording is not sent anywhere.")
            tap("Write it down")
            see("This phone could not make out the words. You can type them here.")
        } else {
            see("This phone cannot write recordings down by itself yet.")
            tap("Type the words yourself")
        }
        val words = "We played morabaraba under the tree."
        type("What Gogo said", words)
        tap("Keep these words")
        see("Written down on this phone")
        see(words)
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
        var app = ActivityScenario.launch(MainActivity::class.java)
        val (_, password) = signUp()
        val (token, key) = ask("What did your mother cook on Sundays?")
        val m4a = InstrumentationRegistry.getInstrumentation().context.assets.open("spoken.m4a").use { it.readBytes() }
        assertEquals(201, status("POST", "/asks/public/$token/answer?type=audio/mp4", "application/octet-stream", AskCrypto.sealBytes(key, m4a)))
        app.close(); app = ActivityScenario.launch(MainActivity::class.java)
        tap("Listen")
        see("Play the recording")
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

    // ── steps ──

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

    private fun see(s: String, part: Boolean = false, gone: Boolean = false) {
        val m = if (part) hasText(s, substring = true) else text(s)
        rule.waitUntil(10_000) { rule.onAllNodes(m).fetchSemanticsNodes().isEmpty() == gone }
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
        runCatching { tap("Ask another question") }
        type("Who are you asking?", "Gogo")
        type("Your question", question)
        tap("Get the link")
        val shown = hasText("https://heirloom.blue/q/", substring = true)
        rule.waitUntil(10_000) { rule.onAllNodes(shown).fetchSemanticsNodes().isNotEmpty() }
        val link = rule.onAllNodes(shown).fetchSemanticsNodes()[0].config[SemanticsProperties.Text][0].text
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
