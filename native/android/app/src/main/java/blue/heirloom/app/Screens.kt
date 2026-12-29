package blue.heirloom.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.ui.autofill.ContentType
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import kotlinx.coroutines.delay

private fun view(context: Context, url: String) {
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
    } catch (e: Exception) { /* no app on this device opens links */ }
}

private fun send(text: String) = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)

private fun shareSheet(context: Context, share: Share) {
    context.startActivity(Intent.createChooser(send(share.text), null))
}

// Straight to the WhatsApp app, never through wa.me: a web address would carry
// the question and the link's key to a server when the app is not installed.
private fun whatsApp(text: String) = send(text).setPackage("com.whatsapp")

@Composable
fun App(vm: AppViewModel) {
    when {
        vm.storeBroken -> Page {
            Small("Heirloom")
            Gap(28)
            Heading("Please restart your phone")
            Gap(12)
            BasicText(
                "Heirloom could not open what it keeps on this phone. Nothing has been lost. " +
                    "Please restart your phone, then open Heirloom again.",
                style = Quiet,
            )
        }
        !vm.signedIn -> AuthScreen(vm)
        vm.deleting -> DeleteScreen(vm)
        vm.current != null -> AnswerScreen(vm)
        vm.bookOpen -> BookScreen(vm)
        else -> HomeScreen(vm)
    }
}

// ── signing in ──────────────────────────────────────────────────────────────

@Composable
private fun AuthScreen(vm: AppViewModel) {
    val context = LocalContext.current
    var creating by rememberSaveable { mutableStateOf(false) }
    var email by rememberSaveable { mutableStateOf("") }
    // Not saved: a password or a code does not belong in the saved-instance bundle.
    var password by remember { mutableStateOf("") }
    var firstName by rememberSaveable { mutableStateOf("") }
    var lastName by rememberSaveable { mutableStateOf("") }
    var terms by rememberSaveable { mutableStateOf(false) }
    var code by remember { mutableStateOf("") }

    Page {
        Rise {
            Small("Heirloom")
            Gap(28)
            if (vm.tempToken != null) {
                Heading("One more step")
                Gap(12)
                BasicText("Enter the code from your authenticator app.", style = Quiet)
            } else {
                Heading(if (creating) "Create your account" else "Sign in")
                Gap(16)
                Steps()
            }
            Gap(28)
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
                BasicText("At least 8 characters.", Modifier.padding(top = 8.dp), Quiet)
                Gap(20)
                Check(terms, "I accept the terms and the privacy notice.") { terms = it }
                Btn("Read the terms", kind = Kind.Plain) { view(context, "https://heirloom.blue/terms") }
                Btn("Read the privacy notice", kind = Kind.Plain) { view(context, "https://heirloom.blue/privacy") }
            }
            Gap(24)
            if (creating) {
                val ready = firstName.isNotBlank() && lastName.isNotBlank() && email.isNotBlank() && password.length >= 8 && terms
                Btn(if (vm.authBusy) "Creating…" else "Create my account", Modifier.fillMaxWidth(), enabled = !vm.authBusy && ready) {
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
        vm.notice?.let { Status(it) }
        }
        if (vm.tempToken == null) Rise(2) {
            Gap(16)
            Btn(if (creating) "I already have an account" else "I am new here. Create an account", kind = Kind.Plain, enabled = !vm.authBusy) {
                creating = !creating
                vm.authError = null
            }
            if (!creating) Btn("I forgot my password", kind = Kind.Plain) { view(context, "https://heirloom.blue/forgot-password") }
        }
    }
}

// ── asking, and the list ────────────────────────────────────────────────────

@Composable
private fun ShareButtons(share: Share) {
    val context = LocalContext.current
    // Offered only when WhatsApp is on this phone (the manifest asks to see it).
    val hasWhatsApp = remember { whatsApp("").resolveActivity(context.packageManager) != null }
    if (hasWhatsApp) {
        Btn("Send on WhatsApp", Modifier.fillMaxWidth()) {
            try {
                context.startActivity(whatsApp(share.text))
            } catch (e: Exception) {
                shareSheet(context, share) // removed since this screen was drawn
            }
        }
        Gap(12)
    }
    Btn("Share another way", Modifier.fillMaxWidth(), kind = if (hasWhatsApp) Kind.Ghost else Kind.Solid) { shareSheet(context, share) }
}

internal fun askedOn(createdAt: String): String = try {
    LocalDateTime.parse(createdAt.replace(' ', 'T').take(19)).atOffset(ZoneOffset.UTC)
        .atZoneSameInstant(ZoneId.systemDefault()).format(DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG))
} catch (e: Exception) {
    createdAt.take(10)
}

@Composable
private fun HomeScreen(vm: AppViewModel) {
    LaunchedEffect(Unit) { vm.loadPrompts() }
    BoxWithConstraints {
        // 840 and wider (tablets, unfolded phones): asking on the left, the questions on the right, each 560 at most.
        if (maxWidth >= 840.dp) {
            Page(vm.homeScroll, max = 1232) {
                Row(horizontalArrangement = Arrangement.spacedBy(64.dp)) {
                    Column(Modifier.weight(1f)) { Asking(vm) }
                    Column(Modifier.weight(1f)) {
                        Gap(48) // level with the heading on the left
                        Questions(vm)
                    }
                }
            }
        } else {
            Page(vm.homeScroll) {
                Asking(vm)
                Rule()
                Questions(vm)
            }
        }
    }
}

@Composable
private fun Asking(vm: AppViewModel) {
    val people = vm.asks.orEmpty().mapNotNull { it.toName }.distinct().take(6)
    Rise {
        Small("Heirloom")
        Gap(28)
        Heading("Ask someone a question")
        Gap(12)
        BasicText(
            "They get a link, tap it, and talk. No account, nothing to install. The question and the answer are " +
                "encrypted on your devices. Only people with the link can open them, and we cannot.",
            style = Quiet,
        )
        Gap(32)
    }
    Swap(vm.fresh, Modifier.rise(1)) { fresh ->
        Column {
            if (fresh != null) {
                BasicText("Your question for ${fresh.toName} is ready. Send them the link:", style = Prose)
                Gap(16)
                // What the relative sees when they open it.
                Column(Modifier.fillMaxWidth().border(1.dp, Bone.copy(alpha = 0.3f)).padding(18.dp).semantics(mergeDescendants = true) {}) {
                    Small("What ${fresh.toName} will see", Warm)
                    Gap(10)
                    BasicText("${vm.firstName.ifBlank { "Someone in your family" }} has a question for you.", style = Quiet)
                    Gap(8)
                    BasicText(fresh.question, style = Subtitle)
                    Gap(8)
                    BasicText("Tap the link and just talk. No account, nothing to install.", style = Quiet)
                }
                Gap(16)
                BasicText(fresh.url, style = Mono)
                Gap(20)
                ShareButtons(fresh)
                Gap(20)
                BasicText("Keep this link. The answer opens on this device, or anywhere the whole link is opened.", style = Quiet)
                Gap(8)
                Btn("Ask another question", kind = Kind.Plain) { vm.fresh = null }
            } else {
                Field("Who are you asking?", vm.toName, { vm.toName = it }, max = AppViewModel.MAX_NAME, hint = "Mom, Grandpa Joe, Aunt Lindiwe", capitalize = KeyboardCapitalization.Words)
                if (people.isNotEmpty()) {
                    Gap(10)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        people.forEach { name -> Btn(name, kind = Kind.Ghost, style = Quiet) { vm.toName = name } }
                    }
                }
                Gap(24)
                Field("Your question", vm.question, { vm.question = it }, max = AppViewModel.MAX_QUESTION, lines = 3)
                if (vm.question.isEmpty() && vm.prompts.isNotEmpty()) {
                    Gap(16)
                    BasicText("Or start with one of these:", style = Quiet)
                    vm.prompts.forEach { p -> Btn(p, kind = Kind.Plain, style = Quiet) { vm.question = p } }
                }
                Gap(24)
                Btn(if (vm.sending) "Saving…" else "Get the link", Modifier.fillMaxWidth(), enabled = !vm.sending && vm.toName.isNotBlank() && vm.question.isNotBlank()) { vm.create() }
                if (vm.sending) ProgressLine()
                vm.askError?.let { Status(it) }
            }
        }
    }
}

@Composable
private fun Questions(vm: AppViewModel) {
    var arming by rememberSaveable { mutableStateOf<String?>(null) }
    val asks = vm.asks
    Rise(2) {
        when {
            asks == null && vm.asksFailed -> {
                BasicText("Your questions could not be loaded. Please check your connection.", style = Quiet)
                Btn("Try again", kind = Kind.Plain) { vm.loadAsks() }
            }
            asks == null -> ProgressLine()
            asks.isEmpty() -> Steps()
            else -> {
                Heading("Your questions", Subtitle)
                Gap(12)
                val answered = asks.count { it.answeredAt != null }
                if (answered > 0) BasicText("$answered ${if (answered == 1) "answer" else "answers"} so far.", style = Quiet)
                if (asks.any { it.answeredAt != null && it.key != null }) {
                    Btn("Make them into a book to print or keep", kind = Kind.Plain, style = Quiet) { vm.openBook() }
                }
                Gap(16)
                asks.forEach { a ->
                    val share = a.share
                    Row(Modifier.padding(bottom = 32.dp).height(IntrinsicSize.Min)) {
                        Box(Modifier.width(3.dp).fillMaxHeight().background(if (a.answeredAt != null) Warm else Hairline))
                        Column(Modifier.padding(start = 16.dp)) {
                            if (share != null) {
                                BasicText(share.question, style = Prose)
                                Gap(4)
                                BasicText(
                                    if (a.answeredAt == null) "Waiting for ${share.toName}"
                                    else "${share.toName} answered" + if (a.replies > 0) " · ${a.replies} ${if (a.replies == 1) "reply" else "replies"}" else "",
                                    style = Quiet,
                                )
                                Gap(12)
                                if (a.answeredAt != null) Btn("Listen", Modifier.fillMaxWidth()) { vm.openAnswer(a) } else ShareButtons(share)
                            } else {
                                BasicText("A question you asked on ${askedOn(a.createdAt)}" + if (a.answeredAt != null) " has been answered." else " is waiting for an answer.", style = Prose)
                                Gap(4)
                                BasicText("Asked on another device. Open it there.", style = Quiet)
                            }
                            if (arming == a.id) {
                                Btn("Tap again to remove. The link stops working and any recording is deleted.", kind = Kind.Plain, style = Quiet) {
                                    arming = null
                                    vm.remove(a.id)
                                }
                                Btn("Keep it", kind = Kind.Plain) { arming = null }
                            } else {
                                Btn("Remove", kind = Kind.Plain) { arming = a.id }
                            }
                            if (vm.removeFailed == a.id) Status("This could not be removed. Please check your connection and try again.")
                        }
                    }
                }
                if (vm.asksFailed) BasicText("This list may be out of date. Please check your connection.", style = Quiet)
            }
        }

        Rule()
        Btn("Sign out", kind = Kind.Plain) { vm.signOut() }
        Btn("Delete my account", kind = Kind.Plain) { vm.deleting = true }
    }
}

// ── deleting the account ────────────────────────────────────────────────────

@Composable
private fun DeleteScreen(vm: AppViewModel) {
    val back = { if (!vm.deleteBusy) { vm.deleting = false; vm.deleteError = null } }
    BackHandler(onBack = back)
    var password by remember { mutableStateOf("") }
    var sure by remember { mutableStateOf(false) }

    Page {
        Btn("Keep my account", kind = Kind.Plain, enabled = !vm.deleteBusy, onClick = back)
        Gap(16)
        Rise {
            Heading("Delete my account")
            Gap(12)
            BasicText("This deletes, for good:", style = Prose)
            Gap(8)
            listOf(
                "Your Heirloom account.",
                "Every question you asked.",
                "Every answer your family gave, and every reply.",
                "Every recording of their voices.",
            ).forEach { BasicText(it, Modifier.padding(top = 6.dp), Quiet) }
            Gap(16)
            BasicText("The links you sent stop working. This cannot be undone, and we cannot bring any of it back.", style = Prose)
            Gap(28)
        }
        Rise(1) {
            Field("Your password", password, { password = it; sure = false }, password = true, autofill = ContentType.Password)
            // Said here, beside the field it is about, where the keyboard does not cover it.
            vm.deleteError?.let { Status(it) }
            Gap(16)
            if (!sure) {
                Btn("Delete my account and everything in it", Modifier.fillMaxWidth(), kind = Kind.Ghost, enabled = password.isNotEmpty()) { sure = true }
            } else {
                BasicText("Are you sure? This is the last step.", style = Prose)
                Gap(16)
                Btn(if (vm.deleteBusy) "Deleting…" else "Yes, delete it all for good", Modifier.fillMaxWidth(), enabled = !vm.deleteBusy && password.isNotEmpty()) {
                    vm.deleteAccount(password)
                }
            }
            if (vm.deleteBusy) ProgressLine()
        }
    }
}

// ── one answer ──────────────────────────────────────────────────────────────

private fun clock(s: Int) = "${s / 60}:${(s % 60).toString().padStart(2, '0')}"

@Composable
private fun Recording(vm: AppViewModel) {
    val haptic = LocalHapticFeedback.current
    Swap(vm.audio) { audio ->
        Column {
            when (audio) {
                Audio.None -> {}
                Audio.Loading -> ProgressLine()
                Audio.Failed -> BasicText("The recording could not be opened. Please try again.", style = Quiet)
                Audio.Ready -> {
                    var seeks by remember { mutableIntStateOf(0) }
                    val at by produceState(vm.playback(), vm.playing, seeks, vm.voice) {
                        value = vm.playback()
                        while (vm.playing) {
                            delay(50)
                            value = vm.playback()
                        }
                    }
                    // The bars once the sound is measured; until then, and if it cannot be, a plain line.
                    Swap(vm.voice?.peaks) { peaks ->
                        VoiceLine(peaks, if (at.second > 0) at.first.toFloat() / at.second else 0f) {
                            vm.seek(it)
                            seeks++
                        }
                    }
                    Gap(4)
                    BasicText(clock(at.first / 1000) + if (at.second > 0) " / ${clock(at.second / 1000)}" else "", style = Mono)
                    Gap(16)
                    Btn(if (vm.playing) "Pause" else "Play the recording", Modifier.fillMaxWidth().heightIn(min = 64.dp)) {
                        haptic.performHapticFeedback(HapticFeedbackType.ContextClick)
                        vm.togglePlay()
                    }
                }
            }
        }
    }
}

/** Under the voice line: the words of a spoken answer, or the way to write them down. */
@Composable
private fun Written(vm: AppViewModel, ask: OpenAsk) {
    val words = vm.words
    val transcript = ask.transcript
    Gap(24)
    when {
        words != null -> {
            Field("What ${ask.toName} said", words, { vm.words = it }, max = MAX_TRANSCRIPT, lines = 4)
            vm.wordsNote?.let { Status(it) }
            Gap(16)
            Btn(
                if (vm.wordsSaving) "Keeping…" else "Keep these words", Modifier.fillMaxWidth(),
                enabled = !vm.wordsSaving && (words.isNotBlank() || transcript != null),
            ) { vm.keepWords() }
            if (vm.wordsSaving) ProgressLine()
            Btn("Not now", kind = Kind.Plain, enabled = !vm.wordsSaving) { vm.notNow() }
        }
        vm.writing -> {
            BasicText("Writing it down…", style = Quiet)
            ProgressLine()
            Btn("Not now", kind = Kind.Plain) { vm.notNow() }
        }
        transcript != null -> {
            Small("Written down on this phone")
            Gap(8)
            BasicText(transcript, style = Prose)
            Btn("Correct the words", kind = Kind.Plain, style = Quiet) { vm.editWords() }
        }
        vm.canWrite == true && vm.audio == Audio.Ready -> {
            Btn("Write it down", kind = Kind.Plain, style = Quiet) { vm.writeDown() }
            BasicText("Done on this phone. The recording is not sent anywhere.", style = Quiet)
        }
        vm.canWrite == false || vm.audio == Audio.Failed -> {
            if (vm.canWrite == false) BasicText("This phone cannot write recordings down by itself yet.", style = Quiet)
            Btn("Type the words yourself", kind = Kind.Plain, style = Quiet) { vm.editWords() }
        }
    }
}

@Composable
private fun AnswerScreen(vm: AppViewModel) {
    val back = { vm.closeAnswer(); vm.loadAsks() }
    BackHandler(onBack = back)
    val ask = vm.open

    // One soft haptic when the answer is ready to hear or read.
    val haptic = LocalHapticFeedback.current
    val ready = ask != null && ask.answered && (!ask.hasAudio || vm.audio == Audio.Ready || (vm.audio == Audio.Failed && ask.answerText != null))
    var felt by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(ready) {
        if (ready && !felt) {
            felt = true
            haptic.performHapticFeedback(HapticFeedbackType.Confirm)
        }
    }

    Page {
        Btn("Back", kind = Kind.Plain, onClick = back)
        Gap(16)
        if (ask == null) {
            if (vm.openFailed) {
                BasicText("This question could not be opened. Please check your connection and try again.", style = Quiet)
                Btn("Try again", kind = Kind.Plain) { vm.loadAnswer() }
            } else {
                ProgressLine()
            }
            return@Page
        }

        // The answer arrives: their name first, alone; then the rest.
        Rise { Heading(ask.toName, Name) }
        Gap(8)
        Rise(2) {
            if (ask.answered) Small("Answered " + vm.current?.answeredAt?.let { askedOn(it) }.orEmpty(), Warm)
            else Small("Waiting for ${ask.toName}", Warm)
        }
        Gap(20)
        Rise(3) { BasicText(ask.question, style = Prose.copy(color = BoneDim)) }
        Gap(28)
        if (!ask.answered) return@Page

        Rise(4) {
            if (ask.hasAudio) {
                Recording(vm)
                Written(vm, ask)
            }
            if (ask.hasAudio && ask.answerText != null) Gap(24)
            ask.answerText?.let { BasicText(it, style = Prose.copy(fontSize = 21.sp, lineHeight = 33.sp)) }
        }

        Rise(5) {
        Rule()

        ask.replies.forEach { r ->
            BasicText(
                buildAnnotatedString {
                    withStyle(SpanStyle(color = Warm)) { append("${r.name}: ") }
                    append(r.body)
                },
                Modifier.padding(bottom = 20.dp), Prose,
            )
        }
        Gap(4)
        Field("Your name", vm.replyName, { vm.replyName = it }, max = AppViewModel.MAX_NAME, capitalize = KeyboardCapitalization.Words)
        Gap(20)
        Field("Say something back to ${ask.toName}", vm.replyBody, { vm.replyBody = it }, max = AppViewModel.MAX_REPLY, lines = 3)
        Gap(24)
        Btn(if (vm.replySending) "Sending…" else "Send reply", Modifier.fillMaxWidth(), enabled = !vm.replySending && vm.replyName.isNotBlank() && vm.replyBody.isNotBlank()) { vm.sendReply() }
        if (vm.replySending) ProgressLine()
        vm.replyError?.let { Status(it) }

        Rule()
        BasicText("Who in your family has a story you have never heard?", style = Quiet)
        Gap(16)
        Btn("Ask them a question", Modifier.fillMaxWidth(), kind = Kind.Ghost, onClick = back)
        }
    }
}

// ── the book ────────────────────────────────────────────────────────────────

@Composable
private fun BookScreen(vm: AppViewModel) {
    val context = LocalContext.current
    val back = { vm.closeBook() }
    BackHandler(onBack = back)
    val pages = vm.book
    // Held so the off-screen page outlives the print dialog. Not saved: it holds the answers.
    val printing = remember { mutableStateOf<Any?>(null) }

    Page {
        Btn("Back to questions", kind = Kind.Plain, onClick = back)
        Gap(16)
        Rise {
        when {
            vm.bookFailed -> {
                BasicText("The answers could not be loaded. Please check your connection and try again.", style = Quiet)
                Btn("Try again", kind = Kind.Plain) { vm.loadBook() }
            }
            pages == null -> {
                BasicText("Opening your family's answers…", style = Quiet)
                ProgressLine()
            }
            pages.isEmpty() -> BasicText(
                if (vm.bookLocked > 0) "Your answered questions are encrypted, and this device does not hold their keys. Open the book on the device you asked from."
                else "There are no answers yet. When someone answers a question you asked, it will appear here as a page of your book.",
                style = Quiet,
            )
            else -> {
                Heading(BOOK_TITLE)
                Gap(8)
                BasicText(bookNames(pages), style = Quiet.copy(fontStyle = Italic))
                Gap(16)
                bookNotes(pages, vm.bookLocked).forEach { BasicText(it, Modifier.padding(bottom = 12.dp), Quiet) }
                Gap(12)
                Btn("Print, or save as PDF", Modifier.fillMaxWidth()) { printing.value = printBook(context, bookHtml(pages, vm.bookLocked, ::qrDataUri)) }

                pages.forEach { p ->
                    Rule()
                    Heading(p.open.question, Subtitle)
                    Gap(6)
                    BasicText(bookBy(p), style = Quiet.copy(fontStyle = Italic))
                    Gap(16)
                    listOfNotNull(p.open.answerText, p.open.transcript).forEach { BasicText(it, Modifier.padding(bottom = 16.dp), Prose) }
                    if (p.open.hasAudio) {
                        Row(Modifier.padding(bottom = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                            val code = remember(p.ask.id) { qrBitmap(AskCrypto.link(p.ask.token, p.ask.key!!)).asImageBitmap() }
                            Image(code, "Code that opens the recording", Modifier.size(132.dp))
                            BasicText("${p.open.toName} answered this out loud.\nScan to listen.", Modifier.padding(start = 20.dp), Quiet)
                        }
                    }
                    p.open.replies.forEach { r ->
                        BasicText(
                            buildAnnotatedString {
                                withStyle(SpanStyle(color = BoneDim)) { append("${r.name}: ") }
                                append(r.body)
                            },
                            Modifier.padding(bottom = 12.dp), Quiet.copy(color = Bone),
                        )
                    }
                }
            }
        }
        }
    }
}
