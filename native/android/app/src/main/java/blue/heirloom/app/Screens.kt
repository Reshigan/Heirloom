package blue.heirloom.app

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.os.PersistableBundle
import android.content.Intent
import android.net.Uri
import androidx.compose.ui.autofill.ContentType
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.widthIn
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.compose.ui.res.painterResource
import androidx.compose.foundation.layout.Row

fun view(context: Context, url: String) {
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
    } catch (e: Exception) { /* no app on this device opens links */ }
}

/** The system's own share sheet: the member picks where the words go. Never a server send. */
fun shareSheet(context: Context, text: String) {
    try {
        context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null))
    } catch (e: Exception) { /* nothing on this device takes text */ }
}

// The link holds the key, and the code opens everything, so the clipboard is told not to show it in previews.
fun copy(context: Context, text: String) {
    val clip = ClipData.newPlainText("Heirloom", text)
    if (Build.VERSION.SDK_INT >= 33) clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
    context.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
}

@Composable
fun App(vm: AppViewModel) {
    when {
        vm.storeBroken -> Page {
            Wordmark()
            Heading("Please restart your phone")
            Gap(12)
            BasicText(
                "Heirloom could not open what it keeps on this phone. Nothing has been lost. " +
                    "Please restart your phone, then open Heirloom again.",
                style = Quiet,
            )
        }
        !vm.signedIn -> AuthScreen(vm)
        vm.current != null -> AnswerScreen(vm)
        else -> when (val place = vm.place) {
            Place.Home -> HomeScreen(vm)
            Place.Asking -> AskScreen(vm)
            is Place.One -> PersonScreen(vm, place.name)
            Place.Everyone -> EveryoneScreen(vm)
            Place.Keep -> KeepScreen(vm)
            Place.Book -> BookScreen(vm)
            Place.Deleting -> DeleteScreen(vm)
        }
    }
}

// ── signing in ──────────────────────────────────────────────────────────────

/** One string on the web and both phones. The no-break spaces keep "you love" and "one question." whole, so it breaks after "love" or, narrow, after "someone" too. */
const val HEADLINE = "Ask someone you\u00A0love one\u00A0question."
private const val TERMS = "I accept the terms and the privacy notice."
const val HELPER = "They tap a link and talk. They need no app and no account."
const val NEW_PASSWORD = "Choose a password (8 characters or more)"

// 0 the question, 1 the account that keeps it, 2 signing in.
@Composable
private fun AuthScreen(vm: AppViewModel) {
    val context = LocalContext.current
    var step by rememberSaveable { mutableStateOf(0) }
    var email by rememberSaveable { mutableStateOf("") }
    // Not saved: a password or a code does not belong in the saved-instance bundle.
    var password by remember { mutableStateOf("") }
    var firstName by rememberSaveable { mutableStateOf("") }
    var lastName by rememberSaveable { mutableStateOf("") }
    var terms by rememberSaveable { mutableStateOf(false) }
    var code by remember { mutableStateOf("") }
    val creating = step == 1
    val needs = remember { Needs() }
    val to = { next: Int -> step = next; vm.authError = null }
    BackHandler(enabled = step != 0 && vm.tempToken == null && !vm.authBusy) { to(0) }

    // The question comes first, and is sent nowhere until there is an account to keep it.
    // On the smallest phone (640dp tall or less) it is set closer, as the web sets a short phone (voice.css, max-height 700px): less ground over
    // the header, the headline at 28sp in two lines, and 8 and 14 where there were 12 and 24. Both fields are then whole above the button.
    val short = with(LocalDensity.current) { LocalWindowInfo.current.containerSize.height.toDp() } <= 640.dp
    val large = LocalDensity.current.fontScale >= 1.3f
    if (step == 0) return Page(top = if (short) 16 else 28, foot = {
        vm.notice?.let { Status(it); Gap(12) }
        Btn("Ask this question", Modifier.fillMaxWidth()) { if (needs.met(Triple(vm.toName.isNotBlank(), WHO, "Write who you would like to\u00A0ask."), Triple(vm.question.isNotBlank(), WHAT, "Write your question, or tap one of the questions below."))) to(1) }
    }) {
        Rise {
            Wordmark()
            if (short) Heading(HEADLINE, Title.copy(fontSize = 28.sp, lineHeight = 33.sp)) else Heading(HEADLINE)
            Gap(if (short) 8 else 12)
            if (!large) { BasicText(HELPER, style = Quiet); Gap(if (short) 14 else 24) }
        }
        Rise {
            // On the short window the first question to start from ends whole above the pinned band, and its second line begins under it: no line is cut at rest.
            // At large type the fields come first and the helper follows the question field, as on the iPhone: see AskFields.
            AskFields(vm, needs, if (short && LocalDensity.current.fontScale == 1f) 12 else 0)
        }
        Rise {
            Gap(16)
            Btn("I already have an account", kind = Kind.Plain) { to(2) }
        }
    }

    val create = {
        if (needs.met(
                Triple(firstName.isNotBlank(), "Your first name", "Write your first name."),
                Triple(lastName.isNotBlank(), "Your last name", "Write your last name."),
                Triple(email.isNotBlank(), "Email", "Write your email address."),
                Triple(password.length >= 8, NEW_PASSWORD, "Your password needs at least 8 characters."),
                Triple(terms, TERMS, "Tick this box to accept the terms and the privacy notice."),
            )) vm.signUp(email, password, firstName, lastName)
    }
    // Making the account: its one button stays at the bottom edge, as the first screen's does.
    // Signing in at large type on the short window is set as closely: "Sign in" is then whole above the bottom edge.
    val close = short && (creating || large)
    Page(top = if (close) 16 else 28, foot = if (!creating || vm.tempToken != null) null else ({
        vm.authError?.let { Status(it); Gap(12) }
        Btn(if (vm.authBusy) "Creating…" else "Keep my question", Modifier.fillMaxWidth(), enabled = !vm.authBusy, side = 12, onClick = create) // 12, not 20: at the largest type on a 360dp phone the words are 272dp wide, which is all the room 20 leaves, and they broke in two
        if (vm.authBusy) ProgressLine()
    })) {
        Rise {
            if (vm.tempToken != null) {
                Wordmark()
                Heading("One more step")
                Gap(12)
                BasicText("Enter the code from your authenticator app.", style = Quiet)
            } else if (creating) {
                Back(enabled = !vm.authBusy) { to(0) }
                Gap(12)
                BasicText("“${vm.question.trim()}”", style = Prose)
                Gap(if (short) 8 else 20)
                // The short window sets it as it sets the first headline.
                if (short) Heading("Now somewhere for the answer to come back to.", Title.copy(fontSize = 28.sp, lineHeight = 33.sp)) else Heading("Now somewhere for the answer to come back to.")
            } else {
                Wordmark()
                Heading("Welcome back.")
            }
            Gap(if (close) 14 else 32)
        }
        Rise {
        if (vm.tempToken != null) {
            Field("Your code", code, { code = it }, max = 12, keyboard = KeyboardType.Number, needs = needs)
            Gap(24)
            Btn(if (vm.authBusy) "Checking…" else "Continue", Modifier.fillMaxWidth(), enabled = !vm.authBusy) {
                if (needs.met(Triple(code.isNotBlank(), "Your code", "Type the code from your authenticator app."))) vm.verifyCode(code)
            }
            Btn("Start again", kind = Kind.Plain, enabled = !vm.authBusy) { vm.tempToken = null; vm.authError = null; code = "" }
        } else {
            if (creating) {
                Field("Your first name", firstName, { firstName = it }, max = 60, capitalize = KeyboardCapitalization.Words, autofill = ContentType.PersonFirstName, needs = needs)
                Gap(20)
                Field("Your last name", lastName, { lastName = it }, max = 60, capitalize = KeyboardCapitalization.Words, autofill = ContentType.PersonLastName, needs = needs)
                Gap(20)
            }
            Field("Email", email, { email = it }, keyboard = KeyboardType.Email, autofill = ContentType.Username + ContentType.EmailAddress, needs = needs)
            Gap(20)
            Field(if (creating) NEW_PASSWORD else "Password", password, { password = it }, password = true, autofill = if (creating) ContentType.NewPassword else ContentType.Password, needs = needs)
            if (creating) {
                Gap(20)
                Check(terms, TERMS, needs) { terms = it }
                Btn("Read the terms", kind = Kind.Plain) { view(context, "https://heirloom.blue/terms") }
                Btn("Read the privacy notice", kind = Kind.Plain) { view(context, "https://heirloom.blue/privacy") }
            }
            if (!creating) {
                Gap(16)
                Btn(if (vm.authBusy) "Signing in…" else "Sign in", Modifier.fillMaxWidth(), enabled = !vm.authBusy) {
                    if (needs.met(
                            Triple(email.isNotBlank(), "Email", "Write your email address."),
                            Triple(password.isNotEmpty(), "Password", "Type your password."),
                        )) vm.signIn(email, password)
                }
            }
        }
        if (!creating || vm.tempToken != null) {
            if (vm.authBusy) ProgressLine()
            vm.authError?.let { Status(it) }
        }
        }
        if (vm.tempToken == null && !creating) Rise {
            Gap(16)
            Btn("I forgot my password", kind = Kind.Plain) { view(context, "https://heirloom.blue/forgot-password") }
            Btn("I am new here", kind = Kind.Plain, enabled = !vm.authBusy) { to(0) }
        }
    }
}

// ── deleting the account ────────────────────────────────────────────────────

@Composable
private fun DeleteScreen(vm: AppViewModel) {
    val back = { if (!vm.deleteBusy) { vm.deleteError = null; vm.go(Place.Home) } }
    BackHandler(onBack = back)
    val keyboard = LocalSoftwareKeyboardController.current
    val focus = LocalFocusManager.current
    var password by remember { mutableStateOf("") }
    var sure by remember { mutableStateOf(false) }

    Page {
        Back(!vm.deleteBusy, back)
        Gap(16)
        Rise {
            Heading("Delete my account")
            Gap(12)
            BasicText("This deletes, for good:", style = Prose)
            Gap(8)
            listOf(
                "Your Heirloom account.",
                "Every question you asked.",
                "Every answer you were given, and every reply.",
                "Every recording of their voices.",
            ).forEach { BasicText(it, Modifier.padding(top = 6.dp), Quiet) }
            Gap(16)
            BasicText("The links you sent stop working. This cannot be undone, and we cannot bring any of it back.", style = Prose)
        }
        Rise {
            // Said above the field it is about: the keyboard rises from below and never covers it.
            vm.deleteError?.let { Status(it) }
            Gap(24)
            Field("Your password", password, { password = it; sure = false }, password = true, autofill = ContentType.Password)
            Gap(8)
            if (!sure) {
                Btn("Delete my account and everything in it", Modifier.fillMaxWidth(), kind = Kind.Ghost, enabled = password.isNotEmpty()) {
                    // The keyboard goes, so the last step is seen whole.
                    keyboard?.hide()
                    focus.clearFocus()
                    sure = true
                }
            } else {
                BasicText("Are you sure? This is the last step.", style = Prose)
                Gap(16)
                // Keeping is the accent. Deleting is an outline: it must be chosen, not fallen into.
                Btn("Keep my account", Modifier.fillMaxWidth(), enabled = !vm.deleteBusy, onClick = back)
                Gap(12)
                Btn(if (vm.deleteBusy) "Deleting…" else "Yes, delete it all for good", Modifier.fillMaxWidth(), kind = Kind.Ghost, enabled = !vm.deleteBusy && password.isNotEmpty()) {
                    vm.deleteAccount(password)
                }
            }
            if (vm.deleteBusy) ProgressLine()
        }
    }
}

// ── the book ────────────────────────────────────────────────────────────────

@Composable
private fun BookScreen(vm: AppViewModel) {
    val context = LocalContext.current
    val back = { vm.go(Place.Home) }
    BackHandler(onBack = back)
    val pages = vm.book
    // Held so the off-screen page outlives the print dialog. Not saved: it holds the answers.
    val printing = remember { mutableStateOf<Any?>(null) }

    Page {
        Back(onClick = back)
        Gap(16)
        Rise {
        when {
            vm.bookFailed -> {
                Status("The answers could not be loaded. Please check your connection and try again.")
                Gap(16)
                Btn("Try again", Modifier.fillMaxWidth()) { vm.loadBook() }
            }
            pages == null -> {
                BasicText("Opening the answers…", style = Quiet)
                ProgressLine()
            }
            pages.isEmpty() -> BasicText(
                when {
                    vm.bookBetween > 0 -> bookLeftOut(vm.bookBetween)
                    vm.bookLocked > 0 -> "Your answered questions are encrypted, and this device does not hold their keys. Use your recovery code, or open the book on the device you asked from."
                    else -> "There are no answers yet. When someone answers a question you asked, it will appear here as a page of your book. A bound book needs ten answers."
                },
                style = Prose,
            )
            else -> {
                // The cover: paper, two wide by three tall, no frame. The first voice in the book in ink, the name under it, and whose book it is at the foot.
                Column(
                    Modifier.align(Alignment.CenterHorizontally).widthIn(max = 320.dp).fillMaxWidth().aspectRatio(2f / 3f).background(Paper).padding(28.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Column(Modifier.weight(1f).fillMaxWidth(), Arrangement.Center, Alignment.CenterHorizontally) {
                        VoiceShape(bookVoice(pages), Modifier.weight(1f, fill = false), ink = true)
                        Gap(16)
                        Heading(bookNames(pages), Title.copy(color = Ground, textAlign = TextAlign.Center))
                    }
                    Row(Modifier.clearAndSetSemantics {}, verticalAlignment = Alignment.CenterVertically) {
                        // As the web's cover and the iPhone's: the 22dp mark with its brown dot, and the name at 24.
                        Image(painterResource(R.drawable.mark_small_paper), null, Modifier.size(22.dp))
                        BasicText("Heirloom", Modifier.padding(start = 8.dp), Subtitle.copy(fontSize = 24.sp, lineHeight = 24.sp, color = Ground, letterSpacing = (-0.01).em))
                    }
                }
                Gap(24)
                val notes = bookNotes(pages, vm.bookLocked, vm.bookBetween)
                BasicText(notes.first(), Modifier.padding(bottom = 12.dp), Quiet) // how many, and up to when
                Btn("Print, or save as PDF", Modifier.fillMaxWidth()) { printing.value = printBook(context, bookTitle(pages), bookDocument(context, pages, vm.bookLocked, vm.bookBetween)) }
                Gap(16)
                // For the member only, never printed, in the web's words (AskBook.tsx): how many answers there are, and what printing means.
                val enough = pages.size >= BOOK_ENOUGH
                BasicText(
                    buildAnnotatedString {
                        withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(if (enough) "${pages.size} answers." else "${pages.size} of $BOOK_ENOUGH answers.") }
                        append(if (enough) " That is enough for a bound book." else " A bound book needs ten. You can print these pages at home whenever you like, and that is free.")
                    },
                    Modifier.padding(bottom = if (enough) 0.dp else 12.dp), Quiet.copy(color = Bone),
                )
                if (enough) Btn("Ask for the printed book", kind = Kind.Plain) { view(context, "https://heirloom.blue/book-of-answers") }
                if (pages.any { it.open.hasAudio }) BasicText(
                    "Before you print this, or send the file to anyone to print: each code carries the key to its recording. Whoever prints the book, and anyone who holds it afterwards, can play the recordings as well as read the pages. To switch a code off, remove that question. Its recording is then deleted for everyone, and the code plays nothing.",
                    Modifier.padding(bottom = 12.dp), Quiet.copy(color = Bone),
                )
                notes.drop(1).filter { it != BOOK_CODES }.forEach { BasicText(it, Modifier.padding(bottom = 12.dp), Quiet) }

                pages.forEach { p ->
                    Rule()
                    Heading(p.open.question, Subtitle)
                    Gap(6)
                    BasicText(bookBy(p), style = Quiet.copy(fontStyle = Italic))
                    Gap(16)
                    listOfNotNull(p.open.answerText, p.open.transcript).forEach { BasicText(it, Modifier.padding(bottom = 16.dp), Prose) }
                    if (p.open.hasAudio) {
                        FlowRow(Modifier.padding(bottom = 16.dp), horizontalArrangement = Arrangement.spacedBy(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp), itemVerticalAlignment = Alignment.CenterVertically) {
                            VoiceShape(p.open.levels, small = true)
                            val code = remember(p.ask.id) { qrBitmap(bookLink(p)).asImageBitmap() }
                            Image(code, "Code that opens the recording", Modifier.size(132.dp))
                            BasicText(bookSpoken(p) + "\nScan to listen.", style = Quiet)
                        }
                    }
                    // A reply that was spoken has no words to print.
                    p.open.replies.forEach { r -> r.body?.let { Words(r.name, it) } }
                }
            }
        }
        }
    }
}

/** What someone wrote back, with their name before it. */
@Composable
fun Words(name: String, body: String) = BasicText(
    buildAnnotatedString {
        withStyle(SpanStyle(color = BoneDim)) { append("$name: ") }
        append(body)
    },
    Modifier.padding(bottom = 16.dp), Prose,
)

// ── the recovery code ───────────────────────────────────────────────────────

@Composable
private fun KeepScreen(vm: AppViewModel) {
    val context = LocalContext.current
    val back = { vm.go(Place.Home) }
    BackHandler(onBack = back)
    var typed by remember { mutableStateOf("") }
    var lost by rememberSaveable { mutableStateOf(false) }
    val needs = remember { Needs() }
    val code = vm.code

    Page {
        Back(onClick = back)
        Gap(16)
        Heading("Keep your voices safe")
        Gap(28)
        when {
            code != null -> {
                Heading("Your recovery code", Subtitle)
                Gap(12)
                // Two lines of three groups on solid ground, no hyphens to copy out by hand (the copied code keeps them).
                // Broken between its groups, never inside one, and read out letter by letter.
                Column(Modifier.fillMaxWidth().background(Ground).padding(16.dp).clearAndSetSemantics { contentDescription = code.toList().joinToString(" ") }) {
                    code.split('-').chunked(3).forEach { BasicText(it.joinToString(" "), style = Code) }
                }
                Gap(12)
                BasicText("Write it down, or save a picture of it, somewhere that is not this phone. On a new phone, sign in and type it here, and every voice comes back.", style = Prose)
                Status("We cannot see this code and cannot find it for you. Anyone who has it and your password can hear everything.")
                Gap(20)
                Btn("Copy the code", Modifier.fillMaxWidth(), Kind.Ghost) { copy(context, code); vm.codeNote = "Copied." }
            }
            vm.elsewhere == null -> if (vm.codeNote == null) ProgressLine() else {
                vm.codeNote?.let { Status(it) }
                Gap(16)
                Btn("Try again", Modifier.fillMaxWidth()) { vm.lookForCode() }
                return@Page
            }
            vm.elsewhere == true -> {
                Heading("Bring your voices back", Subtitle)
                Gap(12)
                BasicText("You made a recovery code on another phone or computer. Type it here.", style = Prose)
                Gap(20)
                Field("Recovery code", typed, { typed = it }, max = 60, keyboard = KeyboardType.Ascii, capitalize = KeyboardCapitalization.Characters, needs = needs)
                Gap(20)
                Btn("Open my voices", Modifier.fillMaxWidth(), enabled = !vm.codeBusy) {
                    if (needs.met(Triple(typed.trim().length >= 24, "Recovery code", "Type the whole recovery code, every group of it."))) vm.openWith(typed)
                }
                Gap(16)
                BasicText("No code? The phone or computer you asked from can still open them.", style = Quiet)
                if (lost) {
                    Gap(16)
                    BasicText("Make a new code? The old one stops working, and the new one covers only what this device can open. Bring back what you can first.", style = Prose)
                    Gap(16)
                    Btn("Not yet", Modifier.fillMaxWidth(), Kind.Ghost) { lost = false }
                    Gap(12)
                    Btn("Yes, make a new code", Modifier.fillMaxWidth(), Kind.Ghost, enabled = !vm.codeBusy) { lost = false; vm.makeCode(replace = true) }
                } else Btn("I lost my code. Make a new one", kind = Kind.Plain) { lost = true }
            }
            else -> {
                Heading("Make a recovery code", Subtitle)
                Gap(12)
                BasicText("Only your phone can open the answers you were given. If you lose it, this code brings them back. It takes a minute.", style = Prose)
                Gap(20)
                Btn("Make my code", Modifier.fillMaxWidth(), enabled = !vm.codeBusy) { vm.makeCode() }
            }
        }
        if (vm.codeBusy) ProgressLine()
        vm.codeNote?.let { Status(it) }
    }
}
