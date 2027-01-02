package blue.heirloom.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Handler
import android.os.Looper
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

/** What the print job and its PDF are called. A book of several people is named by them, as its cover is. */
fun bookTitle(pages: List<BookPage>): String = names(pages).singleOrNull()?.let { "${lead(it)}, in their own words" } ?: bookNames(pages)

fun bookNames(pages: List<BookPage>): String {
    val names = names(pages)
    return if (names.size <= 3) names.joinToString(", ") else names.take(3).joinToString(", ") + " and others"
}

fun bookBy(p: BookPage): String = "${p.open.toName}, ${askedOn(p.ask.answeredAt.orEmpty())}"

/** Answers a bound book needs: ANSWERS_FOR_A_BOOK on the web (lib/bookOffer.ts). */
const val BOOK_ENOUGH = 10

/** The link a code in the book opens. ref=book, as the web's codes carry: a scan of a printed code is counted, as a total and nothing more. */
fun bookLink(p: BookPage): String = AskCrypto.link(p.ask.token, p.ask.key!!).replace("#", "?ref=book#")

/**
 * The book is set in spreads: a question has the left page to itself. The cover is page 1, a right page, so a left
 * page is an even one. For each answer, whether one empty page goes in before its question. As lib/bookSpread.ts.
 */
fun blankBefore(answerPages: List<Int>): List<Boolean> {
    var printed = 1
    return answerPages.map { n -> (printed % 2 == 0).also { printed += (if (it) 1 else 0) + 1 + maxOf(1, n) } }
}

fun bookCount(pages: List<BookPage>): String = "${pages.size} ${if (pages.size == 1) "answer" else "answers"}"

/** The cover wears the first voice in the book that left a shape. */
fun bookVoice(pages: List<BookPage>): List<Double>? = pages.firstNotNullOfOrNull { shaped(it.open.levels) }

fun bookSpoken(p: BookPage): String = if (p.open.transcript != null) "These are ${p.open.toName}’s spoken words." else "${lead(p.open.toName)} answered this out loud."

fun bookLeftOut(between: Int): String =
    if (between == 1) "1 answer was left out, because the person asked to keep it between you." else "$between answers were left out, because the person asked to keep them between you."

const val BOOK_CODES = "Where an answer was spoken, a code beside it plays the recording. Point a phone camera at it. Anyone with this book can\u00A0listen, so mind who you give it to."

/** What the book says about itself: under the cover on screen, on the last page in print. The count comes first. Pages must not be empty. */
fun bookNotes(pages: List<BookPage>, locked: Int, between: Int): List<String> = listOfNotNull(
    "${bookCount(pages)}, collected up to ${askedOn(pages.last().ask.answeredAt.orEmpty())}.",
    if (pages.any { it.open.hasAudio }) BOOK_CODES else null,
    if (between > 0) bookLeftOut(between) else null,
    if (locked > 0) "$locked more ${if (locked == 1) "answer is" else "answers are"} not included: this device does not hold the key." else null,
)

/**
 * The same ripples as on screen, in solid ink: a tinted hairline prints as dots. A voice that
 * left no levels is its dot alone. The cover's lines are finer because it is drawn larger.
 */
fun inkShape(levels: List<Double>?, side: Int, cover: Boolean = false): String = buildString {
    append("<svg width=\"$side\" height=\"$side\" viewBox=\"-100 -100 200 200\" aria-hidden=\"true\">")
    val shape = shaped(levels)
    if (shape != null) for (k in 0 until RINGS) {
        append("<path d=\"").append(ringPath(shape, k)).append("\" fill=\"none\" stroke=\"#070d14\" stroke-width=\"")
        append(String.format(Locale.ROOT, "%.2f\"/>", if (cover) 1.0 - k * 0.04 else 1.3 - k * 0.05))
    }
    append("<circle r=\"").append(if (cover) 3 else 4).append("\" fill=\"#070d14\"/></svg>")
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

// The page as the printer cuts it, as AskBook.tsx sets it (the last page is 195mm, not the web's 196: at the full 196 this WebView spills an empty page after it): text 12 on 17pt, captions 12 on 16pt, and nothing
// under 12pt but the page number. Every mark on it is solid ink: a grey prints as dots.
// A spread to an answer, as the web: the question has the left page to itself and starts a third of the way down the text block
// (11 lines of the 17pt grid, 187pt); the words start at the top of the right page. An empty page, switched on by [setBlanks],
// carries no number. Each answer is set once more where nothing sees it, in columns one page tall, to count the pages it takes.
// The measure is the web's to the pixel, 461px: Chrome lays the page out 589px wide less two margins of 64, and this WebView keeps the
// page's fraction (461.44px), which let one more short word onto a line. A question is set as tight as the web sets its own (-0.008em).
private const val CSS = """
@page { size: 156mm 234mm; margin: 18mm 17mm 20mm; @bottom-center { content: counter(page); font: 9pt 'Source Serif 4', serif; font-variant-numeric: lining-nums; color: #070d14; } }
@page :first { @bottom-center { content: none; } }
html, body { background: #fff; color: #070d14; font-family: 'Source Serif 4', serif; font-size: 12pt; line-height: 17pt; margin: 0; max-width: 461px; }
h1, h2, .made { font-family: 'Fraunces', serif; font-weight: 400; }
strong { font-weight: 600; }
.title { height: 195mm; display: flex; flex-direction: column; align-items: center; text-align: center; break-after: page; page-break-after: always; }
.face { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12mm; width: 100%; }
.face svg { display: block; width: 78mm; height: 78mm; }
h1, h2 { text-wrap: balance; overflow-wrap: anywhere; }
h1 { font-size: 34pt; line-height: 38pt; letter-spacing: -0.015em; margin: 0; }
.made { display: flex; align-items: center; gap: 8px; font-size: 18pt; line-height: 1; letter-spacing: -0.01em; margin: 0; }
.made svg { flex: none; }
.question, .entry, .blank, .colophon { break-before: page; page-break-before: always; }
.question { padding-top: 187pt; }
.blank { display: none; }
.blank.on { display: block; height: 1pt; page: empty; }
@page empty { @bottom-center { content: none; } }
.measure { position: absolute; left: -10000px; top: 0; visibility: hidden; }
.measure > div { width: 461px; height: 196mm; columns: 1; column-gap: 0; column-fill: auto; overflow: hidden; }
@media print { .measure { display: none; } }
h2 { font-size: 18pt; line-height: 22pt; letter-spacing: -0.008em; margin: 0; }
.by { font-style: italic; font-size: 12pt; line-height: 16pt; margin: 0 0 10pt; }
.text { white-space: pre-wrap; margin: 0; orphans: 4; widows: 4; }
.said { margin-bottom: 15pt; }
.listen { display: flex; flex-wrap: wrap; gap: 12px 20px; align-items: center; font-size: 12pt; line-height: 16pt; break-inside: avoid; page-break-inside: avoid; }
.listen span { flex-basis: 100%; }
.reply { font-size: 12pt; line-height: 16pt; margin: 9pt 0 0; padding-left: 12pt; border-left: 2px solid #070d14; }
.note { font-size: 12pt; line-height: 16pt; margin: 0 0 9pt; }
.colophon { height: 195mm; display: flex; flex-direction: column; justify-content: flex-end; }
.colophon .made { margin-top: 24pt; }
"""

/** Whose voice the cover wears, said on the last page. Null when no voice in the book left a shape. */
fun bookCoverNote(pages: List<BookPage>): String? =
    pages.firstOrNull { shaped(it.open.levels) != null }?.let { "The shape on the cover is ${it.open.toName}’s voice, answering the first question ${if (it === pages.first()) "" else "answered aloud "}in this book." }

/**
 * The print document. [qr] turns an ask link into a data: image, so the page loads nothing.
 * [fonts] is the @font-face rules for Fraunces and Source Serif 4, and [mark] the small ink mark as SVG:
 * both come from the app's own resources (see [printBook]), and the page still loads nothing.
 */
fun bookHtml(pages: List<BookPage>, locked: Int, between: Int, fonts: String = "", mark: String = "", qr: (String) -> String): String = buildString {
    // The small ink mark, 22px, before the name: on the cover's foot and on the last page.
    val made = "<p class=\"made\">" + mark.replaceFirst("<svg ", "<svg width=\"22\" height=\"22\" aria-hidden=\"true\" ") + "Heirloom</p>"
    append("<!doctype html><html><head><meta charset=\"utf-8\">")
    append("<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'\">")
    append("<title>").append(esc(bookTitle(pages))).append("</title><style>").append(fonts).append(CSS).append("</style></head><body>")
    append("<section class=\"title\"><div class=\"face\">")
    // The cover: the voice, the name under it, and whose book it is at the foot. What else there is to say waits at the back.
    append(inkShape(bookVoice(pages), 360, cover = true))
    append("<h1 dir=\"auto\">").append(esc(bookNames(pages))).append("</h1></div>")
    append(made)
    append("</section>")
    // The right page of a spread: who answered and when, the words, the code, and what the family said back.
    val answers = pages.map { p ->
        buildString {
            append("<p class=\"by\">").append(esc(bookBy(p))).append("</p>")
            // A spoken answer that was written down prints its words, and keeps its code beside them.
            // As the web: 15pt under the spoken words, and no gap over the code where none were written down.
            p.open.answerText?.let { append("<p class=\"text\" dir=\"auto\">").append(esc(it)).append("</p>") }
            p.open.transcript?.let { append("<p class=\"text said\" dir=\"auto\">").append(esc(it)).append("</p>") }
            if (p.open.hasAudio && p.ask.key != null) {
                append("<div class=\"listen\">").append(inkShape(p.open.levels, 132)).append("<img width=\"132\" height=\"132\" alt=\"Code that opens the recording\" src=\"")
                append(esc(qr(bookLink(p)))).append("\"><span>")
                append(esc(bookSpoken(p))).append("<br>Scan to listen.</span></div>")
            }
            for (r in p.open.replies) {
                val body = r.body ?: continue // spoken: there are no words to print
                append("<p class=\"reply\" dir=\"auto\"><strong>").append(esc(r.name)).append(":</strong> ").append(esc(body)).append("</p>")
            }
        }
    }
    pages.forEachIndexed { i, p ->
        append("<div class=\"blank\"></div><section class=\"question\"><h2 dir=\"auto\">").append(esc(p.open.question)).append("</h2></section>")
        append("<section class=\"entry\">").append(answers[i]).append("</section>")
    }
    append("<div class=\"measure\" aria-hidden=\"true\">")
    answers.forEach { append("<div>").append(it).append("</div>") }
    append("</div>")
    // The last page, set at its foot.
    append("<section class=\"colophon\">")
    (listOfNotNull(bookCoverNote(pages)) + bookNotes(pages, locked, between)).forEach { append("<p class=\"note\">").append(esc(it)).append("</p>") }
    append(made).append("</section>")
    append("</body></html>")
}

/** Made on the device: the link holds the key, so it must not go to a QR service. */
fun qrBitmap(value: String): Bitmap {
    // Asked for no size, the writer gives the bare matrix: one cell a module, two of white all round, as the web's code has.
    val m = QRCodeWriter().encode(
        value, BarcodeFormat.QR_CODE, 0, 0,
        mapOf(EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M, EncodeHintType.MARGIN to 2),
    )
    val side = m.width * 12 // 12px a module: nothing is padded, so the code fills its 132px as the web's does
    val pixels = IntArray(side * side) { if (m[it % side / 12, it / side / 12]) Color.BLACK else Color.WHITE }
    return Bitmap.createBitmap(pixels, side, side, Bitmap.Config.ARGB_8888)
}

fun qrDataUri(value: String): String {
    val png = ByteArrayOutputStream().also { qrBitmap(value).compress(Bitmap.CompressFormat.PNG, 100, it) }
    return "data:image/png;base64," + Base64.encodeToString(png.toByteArray(), Base64.NO_WRAP)
}

/** The book's own paper: 156 x 234mm, in thousandths of an inch. The page's own CSS sets it; BookPrintTest lays the book out on it. */
val BOOK_PAPER = PrintAttributes.MediaSize("heirloom_book", "Book, 156 x 234 mm", 6142, 9213)

private fun face(context: Context, family: String, file: Int, style: String, weight: String): String {
    val ttf = context.resources.openRawResource(file).use { it.readBytes() }
    return "@font-face { font-family: '$family'; font-style: $style; font-weight: $weight; src: url(data:font/ttf;base64,${Base64.encodeToString(ttf, Base64.NO_WRAP)}) format('truetype'); }\n"
}

/** Fraunces and Source Serif 4 from res/font, as @font-face rules the page carries in itself. Fraunces is one variable file. */
fun bookFonts(context: Context): String =
    face(context, "Fraunces", R.font.fraunces, "normal", "100 900") +
        face(context, "Source Serif 4", R.font.source_serif_4, "normal", "400") +
        face(context, "Source Serif 4", R.font.source_serif_4_it, "italic", "400") +
        face(context, "Source Serif 4", R.font.source_serif_4_semibold, "normal", "600")

/** The small ink mark, as brand/identity/mark-small-ink.svg (copied to res/raw by make_drawables.py). */
fun bookMark(context: Context): String = context.resources.openRawResource(R.raw.mark_small_ink).use { it.readBytes().decodeToString() }

/** The whole print document for this device, faces and mark included. */
fun bookDocument(context: Context, pages: List<BookPage>, locked: Int, between: Int): String =
    bookHtml(pages, locked, between, bookFonts(context), bookMark(context), ::qrDataUri)

/**
 * Lays the book out in a page that is never shown and hands it to the system
 * print dialog, which also saves PDFs. Call on the main thread with an activity
 * context. Returns the page; keep hold of it until the dialog is done.
 */
// ponytail: the whole book is one HTML string with every code and four faces inline (about 1 MB), built on the main thread.
// Fine for dozens of answers; build it off the main thread if books grow to hundreds.
fun printBook(context: Context, title: String, html: String): WebView {
    val web = bookPage(context)
    web.webViewClient = object : WebViewClient() {
        override fun onPageFinished(view: WebView, url: String?) {
            // The book's own paper is asked for. The print screen offers only the papers it knows (Letter, A4 and so on),
            // so it sets the page whole, at its true size, in the middle of the sheet it chooses. Asked for nothing,
            // its preview fails on a page that sets its own size ("Sorry, that didn't work"): BookPrintTest walks it.
            setBlanks(view) {
                (context.getSystemService(Context.PRINT_SERVICE) as PrintManager)
                    .print(title, view.createPrintDocumentAdapter(title), PrintAttributes.Builder().setMediaSize(BOOK_PAPER).setMinMargins(PrintAttributes.Margins.NO_MARGINS).build())
            }
        }
    }
    web.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
    return web
}

/**
 * Counts the pages each answer takes, as the web does, and switches on the empty page before each question that would
 * otherwise fall on a right page. Call once the page has finished loading; [done] is given the counts, on the main thread.
 */
// ponytail: counted at the printed measure, as on the web; an answer ending within a line of a page's foot could
// count one page out. If that is ever seen, set the pages in fixed boxes instead of letting the WebView break them.
fun setBlanks(web: WebView, done: (List<Int>) -> Unit) {
    // Measuring asks for the faces. They are in the page itself, but a count taken while one is still being read is asked for again.
    web.evaluateJavascript("(c=>document.fonts.status=='loaded'?c:'')([...document.querySelectorAll('.measure>div')].map(e=>Math.max(1,Math.round(e.scrollWidth/e.clientWidth))).join())") { said ->
        val counts = said.trim('"').split(',').mapNotNull { it.toIntOrNull() }
        // Not the view's own queue: this page is never attached to a window, and that queue waits for one.
        if (counts.isEmpty()) { Handler(Looper.getMainLooper()).postDelayed({ setBlanks(web, done) }, 50); return@evaluateJavascript }
        val on = blankBefore(counts).withIndex().filter { it.value }.map { it.index }
        web.evaluateJavascript("[${on.joinToString(",")}].forEach(i=>document.querySelectorAll('.blank')[i].className='blank on')") { done(counts) }
    }
}

/** The page the book is laid out in: no network, no files, and no script of its own (its policy allows none). The app alone asks it things: see [setBlanks]. */
fun bookPage(context: Context): WebView = WebView(context).apply {
    settings.apply {
        javaScriptEnabled = true
        blockNetworkLoads = true
        allowFileAccess = false
        allowContentAccess = false
        cacheMode = WebSettings.LOAD_NO_CACHE
    }
}
