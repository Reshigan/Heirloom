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
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The printed book, through the phone's own print screen and its "Save as PDF". Needs a device and no server:
 * the pages are the web's 12-answer book (five typed, one of 400 words; seven spoken, three of those written down),
 * handed to the same [bookDocument] and [printBook] the book screen calls. The PDF is left in the device's
 * Download folder as heirloom-book.pdf, and the page it was printed from in the app's cache as book.html.
 */
class BookPrintTest {
    private val inst = InstrumentationRegistry.getInstrumentation()
    private val questions = listOf(
        "What did the house you grew up in smell like on a Sunday?", "Who taught you to cook, and what was the first thing you made?",
        "What was your first job, and what did it pay?", "How did you and Grandpa meet?", "What song takes you straight back to being young?",
        "What did you want to be when you were ten?", "What is the best advice anyone ever gave you?", "Which teacher do you still think about?",
        "What was the street you grew up on like?", "What did your mother say that you now say yourself?", "What were Sundays like when you were small?",
        "What would you like us to remember about this year?",
    )
    private val long = "We lived at the top of the hill, and every Sunday my mother was up before the light to start the bread.".split(' ')
        .let { w -> List(400) { w[it % w.size] }.joinToString(" ") }.replace(Regex("\\. (\\w)")) { ". " + it.groupValues[1].uppercase() } + "."
    private val typed = mapOf(
        1 to "My mother, on a coal stove. The first thing was scones, and they were like stones. She ate two anyway.", 3 to long,
        5 to "A train driver. Then a nurse. Then your grandfather came along.",
        8 to "Long and dusty, with a jacaranda at every gate. In October the whole road was purple.",
        10 to "Church, then lunch that took all afternoon. Nobody was allowed to leave the table before the tea.",
    )
    private val said = mapOf(
        0 to "Bread, and floor polish. My mother baked on Sundays and the whole street knew it.",
        4 to "There was one they played at the hall on Fridays. I cannot hear it now without my feet moving.",
        7 to "Mrs Naidoo. She made me read aloud until I stopped being afraid of my own voice.",
    )

    // The one level string the web and the iPhone fixtures use.
    private val shape = decodeShape("850a61adaca5398524ebdca850ada951bcacfd718fc9ba849cddc751cbcba740")
    private val pages = questions.mapIndexed { i, q ->
        val name = if (i % 4 == 3) "Pieter" else "Rose"
        val at = "2026-12-${(i + 1).toString().padStart(2, '0')} 10:00:00"
        val spoken = i !in typed
        BookPage(
            MyAsk("id$i", "tok$i", AskCrypto.newKey(), q, name, at, at, 0),
            OpenAsk(q, name, "Maya", true, typed[i], spoken, if (spoken) "audio/mp4" else null, emptyList(), said[i], if (spoken) shape else null),
        )
    }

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
