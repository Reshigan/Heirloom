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

    @Test fun askAnswerReplyRemoveBook() {
        var app = ActivityScenario.launch(MainActivity::class.java)

        // Sign up.
        tap("I am new here. Create an account")
        type("Your first name", "Thandi")
        type("Your last name", "Tester")
        type("Email", "ui-${UUID.randomUUID().toString().take(8)}@example.test")
        type("Password", UUID.randomUUID().toString())
        rule.onNode(isToggleable()).performScrollTo().performClick()
        tap("Create my account")
        see("Who are you asking?")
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
        see("Questions you ask will appear here, with the answers.")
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
        app.close()
    }

    // ── steps ──

    private fun text(s: String) = hasText(s, ignoreCase = true)

    private fun see(s: String) {
        rule.waitUntil(10_000) { rule.onAllNodes(text(s)).fetchSemanticsNodes().isNotEmpty() }
    }

    private fun tap(s: String) {
        see(s)
        rule.onAllNodes(text(s))[0].performScrollTo().performClick()
    }

    private fun type(label: String, value: String) {
        val field = hasContentDescription(label) and SemanticsMatcher("editable") { it.config.getOrNull(SemanticsProperties.EditableText) != null }
        rule.waitUntil(10_000) { rule.onAllNodes(field).fetchSemanticsNodes().isNotEmpty() }
        rule.onNode(field).performScrollTo().performTextInput(value)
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
