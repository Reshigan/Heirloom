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
import java.util.Locale

/**
 * The book: every answer this device can open, as paper. Mirrors
 * cloudflare/frontend/src/pages/AskBook.tsx. It is built on the device because
 * the answers are end-to-end encrypted. Nothing here logs or writes a file;
 * the print system does its own spooling.
 */

private fun names(pages: List<BookPage>) = pages.map { it.open.toName }.distinct()

fun bookTitle(pages: List<BookPage>): String = names(pages).singleOrNull()?.let { "${lead(it)}, in their own words" } ?: "In their own words"

fun bookNames(pages: List<BookPage>): String {
    val names = names(pages)
    return if (names.size <= 3) names.joinToString(", ") else names.take(3).joinToString(", ") + " and others"
}

fun bookBy(p: BookPage): String = "${p.open.toName}, ${askedOn(p.ask.answeredAt.orEmpty())}"

fun bookCount(pages: List<BookPage>): String = "${pages.size} ${if (pages.size == 1) "answer" else "answers"}"

/** The cover wears the first voice in the book. */
fun bookVoice(pages: List<BookPage>): List<Double>? = pages.firstNotNullOfOrNull { it.open.levels }

fun bookSpoken(p: BookPage): String = if (p.open.transcript != null) "These are ${p.open.toName}'s spoken words." else "${lead(p.open.toName)} answered this out loud."

fun bookLeftOut(between: Int): String =
    if (between == 1) "1 answer was left out, because the person asked to keep it between you." else "$between answers were left out, because the person asked to keep them between you."

/** The title page's notes. Pages must not be empty. */
fun bookNotes(pages: List<BookPage>, locked: Int, between: Int): List<String> = listOfNotNull(
    "${bookCount(pages)}, collected up to ${askedOn(pages.last().ask.answeredAt.orEmpty())}.",
    if (pages.any { it.open.hasAudio }) "Where an answer was spoken, a code beside it plays the recording. Point a phone camera at it. Anyone with this book can listen, so mind who you give it to." else null,
    if (between > 0) bookLeftOut(between) else null,
    if (locked > 0) "$locked more ${if (locked == 1) "answer is" else "answers are"} not included: this device does not hold the key." else null,
)

/** The same ripples as on screen, in ink. */
fun inkShape(levels: List<Double>?, side: Int): String = buildString {
    append("<svg width=\"$side\" height=\"$side\" viewBox=\"-100 -100 200 200\" aria-hidden=\"true\">")
    for (k in 0 until RINGS) {
        append("<path d=\"").append(ringPath(levels ?: STILL, k)).append("\" fill=\"none\" stroke=\"#111\" stroke-width=\"")
        append(String.format(Locale.ROOT, "%.2f\" stroke-opacity=\"%.2f\"/>", 0.9 - k * 0.05, 0.95 - k * 0.07))
    }
    append("<circle r=\"3\" fill=\"#111\"/></svg>")
}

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
h1 { font-size: 2.6rem; line-height: 1.1; margin: 2.5rem 0 1rem; }
.title svg { display: block; margin: 4vh auto 0; }
.plate { display: block; width: 100%; margin: 4vh 0 0.75rem; -webkit-print-color-adjust: exact; }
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
/** [water]: the member's water today as a data: image, the plate the book opens with. */
fun bookHtml(pages: List<BookPage>, locked: Int, between: Int, water: String? = null, qr: (String) -> String): String = buildString {
    append("<!doctype html><html><head><meta charset=\"utf-8\">")
    append("<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'\">")
    append("<title>").append(esc(bookTitle(pages))).append("</title><style>").append(CSS).append("</style></head><body>")
    append("<section class=\"title\">")
    if (water != null) {
        append("<img class=\"plate\" alt=\"\" src=\"").append(esc(water)).append("\"><p class=\"by\">Your water on ")
        append(esc(java.time.LocalDate.now().format(java.time.format.DateTimeFormatter.ofLocalizedDate(java.time.format.FormatStyle.LONG))))
        append(". It is made from these answers, and no other book has it.</p>")
    } else append(inkShape(bookVoice(pages), 360))
    append("<h1 dir=\"auto\">").append(esc(bookTitle(pages))).append("</h1>")
    append("<p class=\"by\">").append(esc(bookNames(pages))).append("</p>")
    bookNotes(pages, locked, between).forEach { append("<p class=\"note\">").append(esc(it)).append("</p>") }
    append("</section>")
    for (p in pages) {
        append("<section class=\"entry\"><h2 dir=\"auto\">").append(esc(p.open.question)).append("</h2>")
        append("<p class=\"by\">").append(esc(bookBy(p))).append("</p>")
        // A spoken answer that was written down prints its words, and keeps its code beside them.
        listOfNotNull(p.open.answerText, p.open.transcript).forEach { append("<p class=\"text\" dir=\"auto\">").append(esc(it)).append("</p>") }
        val key = p.ask.key
        if (p.open.hasAudio && key != null) {
            append("<div class=\"listen\">").append(inkShape(p.open.levels, 132)).append("<img width=\"132\" height=\"132\" alt=\"Code that opens the recording\" src=\"")
            append(esc(qr(AskCrypto.link(p.ask.token, key)))).append("\"><span>")
            append(esc(bookSpoken(p))).append("<br>Scan to listen.</span></div>")
        }
        for (r in p.open.replies) {
            val body = r.body ?: continue // spoken: there are no words to print
            append("<p class=\"reply\" dir=\"auto\"><strong>").append(esc(r.name)).append(":</strong> ").append(esc(body)).append("</p>")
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

/** A picture as a data: image, so the page loads nothing. */
fun jpegDataUri(picture: Bitmap): String {
    val jpeg = ByteArrayOutputStream().also { picture.compress(Bitmap.CompressFormat.JPEG, 92, it) }
    return "data:image/jpeg;base64," + android.util.Base64.encodeToString(jpeg.toByteArray(), android.util.Base64.NO_WRAP)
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
fun printBook(context: Context, title: String, html: String): WebView {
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
                .print(title, view.createPrintDocumentAdapter(title), PrintAttributes.Builder().build())
        }
    }
    web.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
    return web
}
