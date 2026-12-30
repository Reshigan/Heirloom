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
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp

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
    val to = { next: Int -> step = next; vm.authError = null }
    BackHandler(enabled = step != 0 && vm.tempToken == null && !vm.authBusy) { to(0) }

    // The question comes first, and is sent nowhere until there is an account to keep it.
    if (step == 0) return Page {
        Rise {
            Wordmark()
            Heading("Ask someone you love one question.")
            Gap(12)
            BasicText("They tap a link and talk. They need no app and no account.", style = Quiet)
            Gap(32)
        }
        Rise(1) {
            AskFields(vm)
            Gap(28)
            Btn("Ask this question", Modifier.fillMaxWidth(), enabled = vm.toName.isNotBlank() && vm.question.isNotBlank()) { to(1) }
            vm.notice?.let { Status(it) }
        }
        Rise(2) {
            Gap(16)
            Btn("I already have an account", kind = Kind.Plain) { to(2) }
        }
    }

    Page {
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
                Gap(20)
                Heading("Now somewhere for the answer to come back to.")
            } else {
                Wordmark()
                Heading("Welcome back.")
            }
            Gap(32)
        }
        Rise(1) {
        if (vm.tempToken != null) {
            Field("Your code", code, { code = it }, max = 12, keyboard = KeyboardType.Number)
            Gap(24)
            Btn(if (vm.authBusy) "Checking…" else "Continue", Modifier.fillMaxWidth(), enabled = !vm.authBusy && code.isNotBlank()) { vm.verifyCode(code) }
            Btn("Start again", kind = Kind.Plain, enabled = !vm.authBusy) { vm.tempToken = null; vm.authError = null; code = "" }
        } else {
            if (creating) {
                Field("Your first name", firstName, { firstName = it }, max = 60, capitalize = KeyboardCapitalization.Words, autofill = ContentType.PersonFirstName)
                Gap(20)
                Field("Your last name", lastName, { lastName = it }, max = 60, capitalize = KeyboardCapitalization.Words, autofill = ContentType.PersonLastName)
                Gap(20)
            }
            Field("Email", email, { email = it }, keyboard = KeyboardType.Email, autofill = ContentType.Username + ContentType.EmailAddress)
            Gap(20)
            Field("Password", password, { password = it }, password = true, autofill = if (creating) ContentType.NewPassword else ContentType.Password)
            if (creating) {
                BasicText("At least 8 characters.", style = Quiet)
                Gap(20)
                Check(terms, "I accept the terms and the privacy notice.") { terms = it }
                Btn("Read the terms", kind = Kind.Plain) { view(context, "https://heirloom.blue/terms") }
                Btn("Read the privacy notice", kind = Kind.Plain) { view(context, "https://heirloom.blue/privacy") }
            }
            Gap(16)
            if (creating) {
                val ready = firstName.isNotBlank() && lastName.isNotBlank() && email.isNotBlank() && password.length >= 8 && terms
                Btn(if (vm.authBusy) "Creating…" else "Keep my question and go on", Modifier.fillMaxWidth(), enabled = !vm.authBusy && ready) {
                    vm.signUp(email, password, firstName, lastName)
                }
            } else {
                Btn(if (vm.authBusy) "Signing in…" else "Sign in", Modifier.fillMaxWidth(), enabled = !vm.authBusy && email.isNotBlank() && password.isNotEmpty()) {
                    vm.signIn(email, password)
                }
            }
        }
        if (vm.authBusy) ProgressLine()
        vm.authError?.let { Status(it) }
        }
        if (vm.tempToken == null && !creating) Rise(2) {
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
        Rise(1) {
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
                    else -> "There are no answers yet. When someone answers a question you asked, it will appear here as a page of your book."
                },
                style = Prose,
            )
            else -> {
                // The cover wears the member's water as it is today, or the first voice in the book.
                var plate by remember { mutableStateOf<android.graphics.Bitmap?>(null) }
                LaunchedEffect(Unit) { theWater.get()?.picture { plate = it } }
                Column(Modifier.fillMaxWidth().border(2.dp, Hairline).padding(horizontal = 24.dp, vertical = 40.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    val water = plate
                    if (water != null) {
                        androidx.compose.foundation.Image(water.asImageBitmap(), null, Modifier.fillMaxWidth(), contentScale = androidx.compose.ui.layout.ContentScale.FillWidth)
                        Gap(12)
                        BasicText("Your water today. No other book has it.", style = Quiet)
                    } else VoiceShape(bookVoice(pages))
                    Gap(28)
                    Heading(bookTitle(pages), Title)
                    Gap(12)
                    BasicText(bookNames(pages), style = Prose.copy(fontStyle = Italic, color = BoneDim))
                }
                Gap(24)
                Btn("Print, or save as PDF", Modifier.fillMaxWidth()) { printing.value = printBook(context, bookTitle(pages), bookHtml(pages, vm.bookLocked, vm.bookBetween, plate?.let(::jpegDataUri), ::qrDataUri)) }
                Gap(16)
                bookNotes(pages, vm.bookLocked, vm.bookBetween).forEach { BasicText(it, Modifier.padding(bottom = 12.dp), Quiet) }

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
                            val code = remember(p.ask.id) { qrBitmap(AskCrypto.link(p.ask.token, p.ask.key!!)).asImageBitmap() }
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
                // Broken between its groups, never inside one, and read out letter by letter.
                FlowRow(Modifier.clearAndSetSemantics { contentDescription = code.toList().joinToString(" ") }) {
                    code.split('-').let { g -> g.forEachIndexed { i, part -> BasicText(if (i < g.lastIndex) "$part-" else part, style = Code) } }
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
                Field("Recovery code", typed, { typed = it }, max = 60, keyboard = KeyboardType.Ascii, capitalize = KeyboardCapitalization.Characters)
                Gap(20)
                Btn("Open my voices", Modifier.fillMaxWidth(), enabled = !vm.codeBusy && typed.trim().length >= 24) { vm.openWith(typed) }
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
