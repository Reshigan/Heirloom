package blue.heirloom.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BookTest {
    private val key = "A".repeat(43)
    private fun page(question: String, toName: String, answer: String?, audio: Boolean, replies: List<Reply> = emptyList(), transcript: String? = null) = BookPage(
        MyAsk("id", "tok", key, question, toName, "2026-03-01 10:00:00", "2026-02-01 10:00:00", replies.size),
        OpenAsk(question, toName, "Resh", true, answer, audio, null, replies, transcript),
    )

    @Test fun escapesEverythingMarkupCares() {
        assertEquals("&lt;b&gt; &amp; &quot;x&quot; &#39;y&#39;", esc("<b> & \"x\" 'y'"))
    }

    @Test fun untrustedTextNeverBecomesMarkup() {
        val evil = "<script>alert(1)</script><img src=x onerror=y>"
        val html = bookHtml(
            listOf(page("Q $evil", "Ouma $evil", "A $evil & more", audio = true, replies = listOf(Reply("N $evil", "B $evil")))),
            locked = 1,
        ) { link -> "data:image/png;base64,QR\" onload=\"$link" }
        assertFalse(html.contains("<script"))
        assertFalse(html.contains("<img src=x"))
        assertFalse(html.contains("onload=\"")) // a hostile code source cannot break out of src either
        assertTrue(html.contains("A &lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=y&gt; &amp; more"))
        assertTrue(html.contains("https://heirloom.blue/q/tok#$key"))
        assertTrue(html.contains("1 answer, collected up to"))
        assertTrue(html.contains("1 more answer is not included"))
        assertEquals(1, Regex("<img ").findAll(html).count())
    }

    @Test fun typedAnswerGetsNoCode() {
        val html = bookHtml(listOf(page("Q", "Oupa", "Typed", audio = false)), locked = 0) { error("no code wanted") }
        assertFalse(html.contains("<img"))
        assertTrue(html.contains("<p class=\"text\">Typed</p>"))
    }

    @Test fun aSpokenAnswerWrittenDownPrintsItsWordsBesideItsCode() {
        val html = bookHtml(listOf(page("Q", "Gogo", null, audio = true, transcript = "Pap & <wors>")), locked = 0) { "data:x" }
        assertTrue(html.contains("<p class=\"text\">Pap &amp; &lt;wors&gt;</p><div class=\"listen\"><img "))
        assertTrue(html.contains("Scan to listen."))
    }

    // Only these leave an answer out of the book as locked. Anything else fails the whole book.
    @Test fun onlyAFailedDecryptCountsAsLocked() {
        val wrongKey = runCatching { AskCrypto.openText(AskCrypto.newKey(), AskCrypto.sealText(AskCrypto.newKey(), "x")) }.exceptionOrNull() as Exception
        val notSealed = runCatching { AskCrypto.openText(key, "plain") }.exceptionOrNull() as Exception
        assertTrue(cannotDecrypt(wrongKey))
        assertTrue(cannotDecrypt(notSealed))
        assertFalse(cannotDecrypt(java.io.IOException("offline")))
        assertFalse(cannotDecrypt(ApiException(500, "")))
        assertFalse(cannotDecrypt(ApiException(404, "Not found")))
    }
}
