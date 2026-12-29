package blue.heirloom.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.print.PrintAttributes
import android.print.PrintManager
import android.util.Base64
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import java.io.ByteArrayOutputStream

/**
 * The book: every answer this device can open, as paper. Mirrors
 * cloudflare/frontend/src/pages/AskBook.tsx. It is built on the device because
 * the answers are end-to-end encrypted. Nothing here logs or writes a file;
 * the print system does its own spooling.
 */

const val BOOK_TITLE = "Our family's answers"

fun bookNames(pages: List<BookPage>): String {
    val names = pages.map { it.open.toName }.distinct()
    return if (names.size <= 3) names.joinToString(", ") else names.take(3).joinToString(", ") + " and others"
}

fun bookBy(p: BookPage): String = "${p.open.toName}, ${askedOn(p.ask.answeredAt.orEmpty())}"

/** The title page's notes. Pages must not be empty. */
fun bookCount(pages: List<BookPage>): String = "${pages.size} ${if (pages.size == 1) "answer" else "answers"}"

fun bookNotes(pages: List<BookPage>, locked: Int): List<String> = listOfNotNull(
    "${bookCount(pages)}, collected up to ${askedOn(pages.last().ask.answeredAt.orEmpty())}.",
    // Each code is also the key to its recording: that is why the book stays in the family.
    if (pages.any { it.open.hasAudio }) "Scan a code to hear the voice. Keep the book in the family." else null,
    if (locked > 0) "$locked more ${if (locked == 1) "answer is" else "answers are"} not included: this device does not hold the key." else null,
)

/** Answers, names and questions are whatever a relative typed: never trusted as markup. */
fun esc(s: String): String = buildString(s.length) {
    for (c in s) when (c) {
        '&' -> append("&amp;")
        '<' -> append("&lt;")
        '>' -> append("&gt;")
        '"' -> append("&quot;")
        '\'' -> append("&#39;")
        else -> append(c)
    }
}

private const val CSS = """
@page { margin: 22mm 20mm; }
html, body { background: #fff; color: #111; font-family: Georgia, serif; margin: 0; }
h1, h2 { font-weight: 400; }
h1 { font-size: 2.6rem; line-height: 1.1; margin: 20vh 0 1rem; }
h2 { font-size: 1.6rem; line-height: 1.25; margin: 0 0 0.5rem; }
.title { break-after: page; page-break-after: always; }
.entry { padding-top: 3rem; break-inside: avoid; page-break-inside: avoid; }
.by { font-style: italic; color: #444; margin: 0 0 1.25rem; }
.text { font-size: 1.1rem; line-height: 1.7; white-space: pre-wrap; margin: 0; }
.listen { display: flex; gap: 20px; align-items: center; color: #333; margin-top: 1rem; }
.reply { line-height: 1.6; margin: 0.75rem 0 0; padding-left: 1rem; border-left: 2px solid #bbb; }
.note { color: #444; line-height: 1.6; }
"""

/** The print document. [qr] turns an ask link into a data: image, so the page loads nothing. */
fun bookHtml(pages: List<BookPage>, locked: Int, qr: (String) -> String): String = buildString {
    append("<!doctype html><html><head><meta charset=\"utf-8\">")
    append("<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'\">")
    append("<title>").append(esc(BOOK_TITLE)).append("</title><style>").append(CSS).append("</style></head><body>")
    append("<section class=\"title\"><h1>").append(esc(BOOK_TITLE)).append("</h1>")
    append("<p class=\"by\">").append(esc(bookNames(pages))).append("</p>")
    bookNotes(pages, locked).forEach { append("<p class=\"note\">").append(esc(it)).append("</p>") }
    append("</section>")
    for (p in pages) {
        append("<section class=\"entry\"><h2>").append(esc(p.open.question)).append("</h2>")
        append("<p class=\"by\">").append(esc(bookBy(p))).append("</p>")
        // A spoken answer that was written down prints its words, and keeps its code beside them.
        listOfNotNull(p.open.answerText, p.open.transcript).forEach { append("<p class=\"text\">").append(esc(it)).append("</p>") }
        val key = p.ask.key
        if (p.open.hasAudio && key != null) {
            append("<div class=\"listen\"><img width=\"132\" height=\"132\" alt=\"Code that opens the recording\" src=\"")
            append(esc(qr(AskCrypto.link(p.ask.token, key)))).append("\"><span>")
            append(esc(p.open.toName)).append(" answered this out loud.<br>Scan to listen.</span></div>")
        }
        for (r in p.open.replies) {
            append("<p class=\"reply\"><strong>").append(esc(r.name)).append(":</strong> ").append(esc(r.body)).append("</p>")
        }
        append("</section>")
    }
    append("</body></html>")
}

/** Made on the device: the link holds the key, so it must not go to a QR service. */
fun qrBitmap(value: String): Bitmap {
    val side = 480 // the writer uses the largest whole number of pixels per module that fits
    val m = QRCodeWriter().encode(
        value, BarcodeFormat.QR_CODE, side, side,
        mapOf(EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M, EncodeHintType.MARGIN to 2),
    )
    val pixels = IntArray(side * side) { if (m[it % side, it / side]) Color.BLACK else Color.WHITE }
    return Bitmap.createBitmap(pixels, side, side, Bitmap.Config.ARGB_8888)
}

fun qrDataUri(value: String): String {
    val png = ByteArrayOutputStream().also { qrBitmap(value).compress(Bitmap.CompressFormat.PNG, 100, it) }
    return "data:image/png;base64," + Base64.encodeToString(png.toByteArray(), Base64.NO_WRAP)
}

/**
 * Lays the book out in a page that is never shown and hands it to the system
 * print dialog, which also saves PDFs. Call on the main thread with an activity
 * context. Returns the page; keep hold of it until the dialog is done.
 */
// ponytail: the whole book is one HTML string with every code inline, built on the main thread.
// Fine for dozens of answers; build it off the main thread if books grow to hundreds.
fun printBook(context: Context, html: String): WebView {
    val web = WebView(context)
    web.settings.apply {
        javaScriptEnabled = false
        blockNetworkLoads = true
        allowFileAccess = false
        allowContentAccess = false
        cacheMode = WebSettings.LOAD_NO_CACHE
    }
    web.webViewClient = object : WebViewClient() {
        override fun onPageFinished(view: WebView, url: String?) {
            (context.getSystemService(Context.PRINT_SERVICE) as PrintManager)
                .print(BOOK_TITLE, view.createPrintDocumentAdapter(BOOK_TITLE), PrintAttributes.Builder().build())
        }
    }
    web.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
    return web
}
