package blue.heirloom.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BookTest {
    private val key = "A".repeat(43)
    private fun page(question: String, toName: String, answer: String?, audio: Boolean, replies: List<Reply> = emptyList(), transcript: String? = null) = BookPage(
        MyAsk("id", "tok", key, question, toName, "2026-03-01 10:00:00", "2026-02-01 10:00:00", replies.size),
        OpenAsk(question, toName, "Maya", true, answer, audio, null, replies, transcript),
    )

    @Test fun escapesEverythingMarkupCares() {
        assertEquals("&lt;b&gt; &amp; &quot;x&quot; &#39;y&#39;", esc("<b> & \"x\" 'y'"))
    }

    @Test fun untrustedTextNeverBecomesMarkup() {
        val evil = "<script>alert(1)</script><img src=x onerror=y>"
        val html = bookHtml(
            listOf(page("Q $evil", "Rose $evil", "A $evil & more", audio = true, replies = listOf(Reply("N $evil", "B $evil")))),
            locked = 1, between = 2,
        ) { link -> "data:image/png;base64,QR\" onload=\"$link" }
        assertFalse(html.contains("<script"))
        assertFalse(html.contains("<img src=x"))
        assertFalse(html.contains("onload=\"")) // a hostile code source cannot break out of src either
        assertTrue(html.contains("A &lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=y&gt; &amp; more"))
        assertTrue(html.contains("https://heirloom.blue/q/tok?ref=book#$key"))
        assertTrue(html.contains("1 answer, collected up to"))
        assertTrue(html.contains("1 more answer is not included"))
        assertTrue(html.contains("2 answers were left out, because the person asked to keep them between you."))
        assertEquals(2, Regex("<img ").findAll(html).count()) // on its page, and where its pages are counted
    }

    @Test fun typedAnswerGetsNoCode() {
        val html = bookHtml(listOf(page("Q", "Daniel", "Typed", audio = false)), locked = 0, between = 0) { error("no code wanted") }
        assertFalse(html.contains("<img"))
        assertTrue(html.contains("<p class=\"text\" dir=\"auto\">Typed</p>"))
    }

    @Test fun aSpokenAnswerWrittenDownPrintsItsWordsBesideItsCode() {
        val html = bookHtml(listOf(page("Q", "Rose", null, audio = true, transcript = "Rice & <beans>")), locked = 0, between = 0) { "data:x" }
        assertTrue(html.contains("<p class=\"text said\" dir=\"auto\">Rice &amp; &lt;beans&gt;</p><div class=\"listen\"><svg "))
        assertTrue(html.contains("Scan to listen."))
    }

    @Test fun aSpokenReplyHasNoWordsToPrintAndNeverSaysNull() {
        val html = bookHtml(listOf(page("Q", "Rose", "A", audio = false, replies = listOf(Reply("Sam", null, hasAudio = true), Reply("Mei", "Lovely")))), locked = 0, between = 0) { "" }
        assertFalse(html.contains("null"))
        assertFalse(html.contains("Sam"))
        assertTrue(html.contains("<strong>Mei:</strong> Lovely"))
        assertTrue(html.contains("<title>Rose, in their own words</title>"))
    }

    /** The page the printer cuts, in ink and the two brand faces: what AskBook.tsx prints. */
    @Test fun thePrintedPageIsTheBooksOwn() {
        val shape = List(LEVELS) { it / 64.0 }
        fun spoken(name: String) = page("Q", name, null, audio = true).let { it.copy(open = it.open.copy(levels = shape)) }
        val html = bookHtml(listOf(page("Q", "Daniel", "Typed", audio = false), spoken("Rose")), locked = 0, between = 0, fonts = "@font-face{}", mark = "<svg viewBox=\"0 0 48 48\"></svg>") { "data:x" }
        assertTrue(html.contains("@page { size: 156mm 234mm; margin: 18mm 17mm 20mm;"))
        assertTrue(html.contains("@bottom-center { content: counter(page);"))
        assertTrue(html.contains("<style>@font-face{}"))
        listOf("Georgia", "#444", "#333", "#bbb").forEach { assertFalse(it, html.contains(it)) }
        // Every colour named on the page is ink, or the paper's white.
        assertEquals(setOf("#070d14", "#fff"), Regex("#[0-9a-fA-F]{3,6}\\b").findAll(html).map { it.value }.toSet())
        // The mark before the name, on the cover's foot and on the last page.
        assertEquals(2, Regex("<p class=\"made\"><svg width=\"22\" height=\"22\" aria-hidden=\"true\" viewBox=\"0 0 48 48\"></svg>Heirloom</p>").findAll(html).count())
        // Several people: the names joined, on the cover and as the title.
        assertTrue(html.contains("<title>Daniel, Rose</title>"))
        assertTrue(html.contains("<h1 dir=\"auto\">Daniel, Rose</h1>"))
        // Whose voice the cover wears: the first in the book that left a shape.
        assertTrue(html.contains("<section class=\"colophon\"><p class=\"note\">The shape on the cover is Rose’s voice, answering the first question answered aloud in this book.</p><p class=\"note\">2 answers, collected up to"))
        assertFalse(bookHtml(listOf(page("Q", "Daniel", "Typed", audio = false)), 0, 0) { "" }.contains("The shape on the cover"))
    }

    /** Every question on a left page, which is an even one, however many pages the answers before it took. */
    @Test fun anEmptyPageKeepsEveryQuestionOnALeftPage() {
        assertEquals(listOf(false, false, false), blankBefore(listOf(1, 1, 3)))
        assertEquals(listOf(false, true, false, true), blankBefore(listOf(4, 1, 2, 1)))
        for (answers in listOf(listOf(1, 1, 1), listOf(2, 1, 4, 3, 1), listOf(3, 2, 2, 1), listOf(0, 5, 6))) {
            var page = 1 // the cover
            answers.zip(blankBefore(answers)).forEach { (n, blank) ->
                if (blank) page++
                page++
                assertEquals("$answers: a question on page $page", 0, page % 2)
                page += maxOf(1, n)
            }
        }
        // The page: the question alone, an empty page waiting before it, and the words counted out of sight.
        val html = bookHtml(listOf(page("Why?", "Rose", "Because", audio = false)), 0, 0) { "" }
        assertTrue(html.contains("<div class=\"blank\"></div><section class=\"question\"><h2 dir=\"auto\">Why?</h2></section><section class=\"entry\"><p class=\"by\">Rose, "))
        assertTrue(html.contains("The shape on the cover").not() && html.contains("<div class=\"measure\" aria-hidden=\"true\"><div><p class=\"by\">Rose, "))
    }

    /** A voice that left no levels, or only silence, is printed as its dot: never as plain circles. */
    @Test fun aVoiceWithNoLevelsHasNoRings() {
        assertFalse(inkShape(null, 132).contains("<path"))
        assertFalse(inkShape(List(LEVELS) { 0.0 }, 132).contains("<path"))
        assertTrue(inkShape(null, 132).contains("<circle"))
        val drawn = inkShape(List(LEVELS) { it / 64.0 }, 360, cover = true)
        assertEquals(RINGS, Regex("<path ").findAll(drawn).count())
        assertFalse(drawn.contains("opacity")) // solid ink: a tinted hairline prints as dots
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
