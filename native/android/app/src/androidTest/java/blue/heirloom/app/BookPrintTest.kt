package blue.heirloom.app

import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import android.print.PrintAttributes
import android.print.Straight
import android.view.accessibility.AccessibilityNodeInfo
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.After
import org.json.JSONObject
import org.junit.Test

/**
 * The printed book, through the phone's own print screen and its "Save as PDF". Needs a device and no server:
 * the pages are the shared 12-answer book that the web and the iPhone print too (src/test/resources/book.json, a copy of the
 * panel's round-four fixture: five typed, one of 396 words; seven spoken, three of those written down; one reply; three voices
 * by answer; set in en-ZA), handed to the same [bookDocument] and [printBook] the book screen calls. The PDF is left in the
 * device's Download folder as heirloom-book.pdf, and the page it was printed from in the app's cache as book.html.
 */
class BookPrintTest {
    private val inst = InstrumentationRegistry.getInstrumentation()
    private val fixture = JSONObject(inst.context.assets.open("book.json").use { it.readBytes().decodeToString() })
    private val before = Locale.getDefault()
    private val pages = fixture.getJSONArray("answers").let { all ->
        List(all.length()) { i ->
            val a = all.getJSONObject(i)
            val spoken = a.getString("kind") == "spoken"
            val at = a.getString("answeredAt")
            val replies = a.getJSONArray("replies").let { r -> List(r.length()) { Reply(r.getJSONObject(it).getString("name"), r.getJSONObject(it).getString("body")) } }
            BookPage(
                MyAsk("id$i", "tok$i", AskCrypto.newKey(), a.getString("question"), a.getString("to"), at, at, replies.size),
                OpenAsk(a.getString("question"), a.getString("to"), fixture.getString("asker"), true, a.str("text"), spoken, if (spoken) "audio/mp4" else null, replies, a.str("transcript"), decodeShape(a.str("levels"))),
            )
        }
    }

    // The book is set in the fixture's locale, whatever the emulator is in: the date is the phone's own day-month-year.
    @Before fun setLocale() = Locale.setDefault(Locale.forLanguageTag(fixture.getString("locale")))
    @After fun resetLocale() = Locale.setDefault(before)

    /** The page itself, laid out by the phone's own WebView on the book's paper: 156 x 234mm, which is 442 x 663 points. */
    @Test fun twelveAnswersLayOutOnTheBooksOwnPaper() {
        val app = ActivityScenario.launch(MainActivity::class.java)
        val loaded = CountDownLatch(1)
        val written = CountDownLatch(1)
        var html = ""
        var failed: String? = "never finished"
        lateinit var web: WebView
        lateinit var pdf: File
        app.onActivity {
            html = bookDocument(it, pages, 0, 0)
            File(it.cacheDir, "book.html").writeText(html)
            pdf = File(it.cacheDir, "book.pdf").apply { delete() }
            web = bookPage(it)
            web.webViewClient = object : WebViewClient() { override fun onPageFinished(view: WebView, url: String?) = loaded.countDown() }
            web.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
        }
        assertFalse(html.contains("<script"))
        assertFalse(html.contains("Georgia"))
        assertEquals(7, Regex("<img ").findAll(html).count()) // a code beside each spoken answer
        // en-ZA: no leading zero on the day, as the web prints it. The apostrophe is the typographic one.
        assertEquals("en-ZA", Locale.getDefault().toLanguageTag())
        assertTrue(html.contains("<p class=\"by\">Rose, 1 December 2026</p>") && html.contains("collected up to 12 December 2026."))
        assertTrue(html.contains("These are Rose’s spoken words.<br>Scan to listen.") && html.contains("The shape on the cover is Rose’s voice"))
        assertTrue(html.contains("<h1 dir=\"auto\">${fixture.getString("coverTitle")}</h1>"))
        assertTrue(html.contains("<strong>Maya:</strong> Thank you, Gran. I will make them on Sunday."))
        // Three voices, by answer: the shapes differ between answers.
        assertEquals(3, pages.mapNotNull { it.open.levels }.distinct().size)
        assertTrue(html.contains("font-family: 'Fraunces'") && html.contains("font-family: 'Source Serif 4'"))
        assertTrue(loaded.await(30, TimeUnit.SECONDS))
        app.onActivity {
            val paper = PrintAttributes.Builder().setMediaSize(BOOK_PAPER).setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                .setResolution(PrintAttributes.Resolution("book", "300 dpi", 300, 300)).build()
            Straight.write(web.createPrintDocumentAdapter("book"), paper, ParcelFileDescriptor.open(pdf, ParcelFileDescriptor.MODE_READ_WRITE or ParcelFileDescriptor.MODE_CREATE)) { failed = it; written.countDown() }
        }
        assertTrue(written.await(60, TimeUnit.SECONDS))
        assertEquals(null, failed)
        PdfRenderer(ParcelFileDescriptor.open(pdf, ParcelFileDescriptor.MODE_READ_ONLY)).use { book ->
            // The cover, twelve answers, and the last page. No empty page after it.
            assertEquals(14, book.pageCount)
            for (i in 0 until book.pageCount) book.openPage(i).use { assertEquals("page ${i + 1}", 442 to 663, it.width to it.height) }
        }
        app.close()
    }

    /** The phone's own print screen and its "Save as PDF", as a member meets them. It knows no 156 x 234mm paper, so its sheet is its own. */
    @Test fun thePrintScreenSavesTheBook() {
        shell("rm -f /sdcard/Download/heirloom-book.pdf")
        val app = ActivityScenario.launch(MainActivity::class.java)
        var held: WebView? = null // until the print screen is done with it
        app.onActivity { held = printBook(it, "heirloom-book", bookDocument(it, pages, 0, 0)) }
        // It remembers the last printer: "Save as PDF" is either chosen already, or one tap away.
        if (!seen("Save as PDF")) { system("Select a printer"); system("Save as PDF") }
        assertFalse("the print screen could not show the book", seen("Sorry, that didn't work. Try again.", tries = 8))
        system("Save to PDF")
        system("Save")
        for (i in 0 until 100) { if ("heirloom-book.pdf" in shell("ls /sdcard/Download")) break; Thread.sleep(300) }
        assertTrue(shell("ls -l /sdcard/Download"), "heirloom-book.pdf" in shell("ls /sdcard/Download"))
        assertTrue(held != null)
        runCatching { app.close() } // it lies stopped under the print screen
    }

    private fun shell(command: String): String =
        ParcelFileDescriptor.AutoCloseInputStream(inst.uiAutomation.executeShellCommand(command)).use { it.readBytes().decodeToString() }

    private fun find(label: String): AccessibilityNodeInfo? =
        // The whole of its words: "Save" must not find "Save as PDF".
        inst.uiAutomation.rootInActiveWindow?.findAccessibilityNodeInfosByText(label)
            ?.firstOrNull { label.equals(it.text?.toString(), true) || label.equals(it.contentDescription?.toString(), true) }

    private fun seen(label: String, tries: Int = 40): Boolean {
        for (i in 0 until tries) { if (find(label) != null) return true; Thread.sleep(250) }
        return false
    }

    /** Taps something on the system's own screens, by its words or its spoken name. */
    private fun system(label: String) {
        for (i in 0 until 60) {
            var n = find(label)
            while (n != null && !n.isClickable) n = n.parent
            if (n != null) { n.performAction(AccessibilityNodeInfo.ACTION_CLICK); Thread.sleep(1500); return }
            Thread.sleep(250)
        }
        throw AssertionError("not on the system's screen: $label")
    }
}
