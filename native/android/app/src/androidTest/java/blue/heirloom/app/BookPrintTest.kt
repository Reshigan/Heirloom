package blue.heirloom.app

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.os.Build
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
 * the pages are the shared 13-answer book that the web and the iPhone print too (src/test/resources/book.json, a copy of the
 * panel's round-five fixture: six typed, one of 396 words and one of 788 that runs over the page; seven spoken, three of those
 * written down; one written reply and one spoken, which no book prints; three voices by answer; set in en-ZA), handed to the
 * same [bookDocument] and [printBook] the book screen calls. The web's book is the master: its lines and its ink are in
 * src/test/resources/web-book.json (native/android/web_book.py reads them off the web's PDF). The PDF is left in the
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
            val replies = a.getJSONArray("replies").let { r -> List(r.length()) { r.getJSONObject(it).run { Reply(getString("name"), str("body"), hasAudio = isNull("body")) } } }
            BookPage(
                MyAsk("id$i", "tok$i", AskCrypto.newKey(), a.getString("question"), a.getString("to"), at, at, replies.size),
                OpenAsk(a.getString("question"), a.getString("to"), fixture.getString("asker"), true, a.str("text"), spoken, if (spoken) "audio/mp4" else null, replies, a.str("transcript"), decodeShape(a.str("levels"))),
            )
        }
    }

    // The book is set in the fixture's locale, whatever the emulator is in: the date is the phone's own day-month-year.
    @Before fun setLocale() = Locale.setDefault(Locale.forLanguageTag(fixture.getString("locale")))
    @After fun resetLocale() = Locale.setDefault(before)

    /** A book laid out by the phone's own WebView on the book's paper and written straight to a file in the app's cache: the page, the file, and the pages each answer was counted to take. */
    private fun written(app: ActivityScenario<MainActivity>, pages: List<BookPage>, name: String): Triple<String, File, List<Int>> {
        val loaded = CountDownLatch(1)
        val written = CountDownLatch(1)
        var html = ""
        var failed: String? = "never finished"
        var counts = emptyList<Int>()
        lateinit var web: WebView
        lateinit var pdf: File
        app.onActivity {
            setLocale() // again: on a phone set to another locale, opening the app put the phone's own back
            html = bookDocument(it, pages, 0, 0)
            File(it.cacheDir, "$name.html").writeText(html)
            pdf = File(it.cacheDir, "$name.pdf").apply { delete() }
            web = bookPage(it)
            web.webViewClient = object : WebViewClient() { override fun onPageFinished(view: WebView, url: String?) = setBlanks(view) { c -> counts = c; loaded.countDown() } }
            web.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
        }
        assertTrue(loaded.await(30, TimeUnit.SECONDS))
        app.onActivity {
            val paper = PrintAttributes.Builder().setMediaSize(BOOK_PAPER).setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                .setResolution(PrintAttributes.Resolution("book", "300 dpi", 300, 300)).build()
            Straight.write(web.createPrintDocumentAdapter("book"), paper, ParcelFileDescriptor.open(pdf, ParcelFileDescriptor.MODE_READ_WRITE or ParcelFileDescriptor.MODE_CREATE)) { failed = it; written.countDown() }
        }
        assertTrue(written.await(60, TimeUnit.SECONDS))
        assertEquals(null, failed)
        return Triple(html, pdf, counts)
    }

    /** An answer of four pages ends on a left page: the right page after it is left empty, with no number, and the next question is on the left page after that. */
    @Test fun anEmptyPageKeepsTheNextQuestionOnALeftPage() {
        val app = ActivityScenario.launch(MainActivity::class.java)
        val long = pages[12].let { it.copy(open = it.open.copy(answerText = (it.open.answerText + "\n" + it.open.answerText).take(5900))) }
        val (_, pdf, counts) = written(app, listOf(long, pages[1]), "book-blank")
        assertEquals(listOf(4, 1), counts)
        PdfRenderer(ParcelFileDescriptor.open(pdf, ParcelFileDescriptor.MODE_READ_ONLY)).use { book ->
            // The cover, question 1, four pages of words, the empty page, question 2, its answer, the last page.
            assertEquals(10, book.pageCount)
            val marks = List(book.pageCount) { i -> book.openPage(i).use { ink(it).size } }
            assertEquals(marks.toString(), 0, marks[6])
            assertTrue(marks.toString(), marks.withIndex().all { (i, n) -> i == 6 || n > 0 })
        }
        app.close()
    }

    /** The page itself, laid out by the phone's own WebView on the book's paper: 156 x 234mm, which is 442 x 663 points. */
    @Test fun theBookLaysOutOnItsOwnPaperAsTheWebPrintsIt() {
        val app = ActivityScenario.launch(MainActivity::class.java)
        val (html, pdf, counts) = written(app, pages, "book")
        assertFalse(html.contains("<script"))
        assertFalse(html.contains("Georgia"))
        assertEquals(14, Regex("<img ").findAll(html).count()) // a code beside each spoken answer, and again where its pages are counted
        // The long answer at the end takes three pages, every other one a page: no empty page in this book.
        assertEquals(List(12) { 1 } + 3, counts)
        // en-ZA: no leading zero on the day, as the web prints it. The apostrophe is the typographic one.
        assertEquals("en-ZA", Locale.getDefault().toLanguageTag())
        assertTrue(html.contains("<p class=\"by\">Rose, 1 December 2026</p>") && html.contains("collected up to 13 December 2026."))
        assertEquals(2, Regex("class=\"reply\"").findAll(html).count()) // Sam answered back out loud: there are no words to print
        assertTrue(html.contains("These are Rose’s spoken words.<br>Scan to listen.") && html.contains("The shape on the cover is Rose’s voice"))
        assertTrue(html.contains("<h1 dir=\"auto\">${fixture.getString("coverTitle")}</h1>"))
        assertTrue(html.contains("<strong>Maya:</strong> Thank you, Gran. I will make them on Sunday."))
        // Three voices, by answer: the shapes differ between answers.
        assertEquals(3, pages.mapNotNull { it.open.levels }.distinct().size)
        assertTrue(html.contains("font-family: 'Fraunces'") && html.contains("font-family: 'Source Serif 4'"))
        PdfRenderer(ParcelFileDescriptor.open(pdf, ParcelFileDescriptor.MODE_READ_ONLY)).use { book ->
            // The web's pages: the cover, thirteen spreads (the long answer runs over), and the last page. No empty page after it.
            val web = JSONObject(inst.context.assets.open("web-book.json").use { it.readBytes().decodeToString() }).getJSONArray("pages")
            assertEquals(web.length(), book.pageCount)
            for (i in 0 until book.pageCount) book.openPage(i).use { page ->
                val n = "page ${i + 1}"
                assertEquals(n, 442 to 663, page.width to page.height)
                val want = web.getJSONObject(i)
                // The same words on every line: every word of each of the web's lines is found here at that line's height.
                // (Finding words in a PDF needs Android 15. Its reader cannot read some letters of this Fraunces (s, m, h), so the
                // headings, the cover's name and the imprint are held by their ink alone, which says where each line starts and ends.)
                val lines = want.getJSONArray("lines")
                if (Build.VERSION.SDK_INT >= 35) for (l in 0 until lines.length()) {
                    val (words, y, display) = lines.getJSONArray(l).let { Triple(it.getString(0), it.getDouble(1).toFloat(), it.getBoolean(2)) }
                    // A word is asked for in the pieces the reader keeps whole: it parts one at an apostrophe and at a ligature.
                    if (!display) for (word in words.split(Regex(" |’|ff[il]?|f[ijlt]")).filter { it.any(Char::isLetterOrDigit) }) assertTrue("$n: \"$word\" is not on the line at $y: $words", page.searchText(word).any { m -> m.bounds.any { y in it.top..it.bottom } })
                }
                // And every mark where the web prints it, to the point: each line, each shape, each code, the page number.
                val ink = ink(page)
                val boxes = want.getJSONArray("ink")
                assertEquals("$n: ${ink.joinToString { it.contentToString() }}", boxes.length(), ink.size)
                for (b in ink.indices) for (e in 0 until 4) assertEquals("$n, mark ${b + 1} of ${ink.size}, edge $e", boxes.getJSONArray(b).getDouble(e), ink[b][e].toDouble(), 1.0)
            }
        }
        app.close()
    }

    /** The phone's own print screen and its "Save as PDF", as a member meets them. It knows no 156 x 234mm paper, so its sheet is its own. */
    @Test fun thePrintScreenSavesTheBook() {
        shell("rm -f /sdcard/Download/heirloom-book.pdf")
        val app = ActivityScenario.launch(MainActivity::class.java)
        var held: WebView? = null // until the print screen is done with it
        app.onActivity { setLocale(); held = printBook(it, "heirloom-book", bookDocument(it, pages, 0, 0)) }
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

    /** Every mark on a page as a box of ink in points (left, top, right, bottom): rows of ink, cut where 14pt of white lies between two marks. As web_book.py. */
    private fun ink(page: PdfRenderer.Page): List<FloatArray> {
        val s = 4
        val w = page.width * s; val h = page.height * s
        val px = IntArray(w * h)
        Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply {
            eraseColor(Color.WHITE)
            page.render(this, null, Matrix().apply { setScale(s.toFloat(), s.toFloat()) }, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
            getPixels(px, 0, w, 0, 0, w, h)
            recycle()
        }
        fun dark(x: Int, y: Int) = Color.green(px[y * w + x]) < 128
        fun row(y: Int, from: Int = 0, to: Int = w) = (from until to).any { dark(it, y) }
        val boxes = ArrayList<FloatArray>()
        var y = 0
        while (y < h) {
            if (!row(y)) { y++; continue }
            val top = y
            while (y < h && row(y)) y++
            val cols = (0 until w).filter { x -> (top until y).any { dark(x, it) } }
            var from = cols[0]
            for (i in cols.indices) if (i == cols.lastIndex || cols[i + 1] - cols[i] > 14 * s) {
                val to = cols[i] + 1
                val ys = (top until y).filter { row(it, from, to) }
                boxes += listOf(from, ys.first(), to, ys.last() + 1).map { it / s.toFloat() }.toFloatArray()
                if (i < cols.lastIndex) from = cols[i + 1]
            }
        }
        return boxes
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
