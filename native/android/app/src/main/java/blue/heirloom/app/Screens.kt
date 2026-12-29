package blue.heirloom.app

import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.compose.rememberLauncherForActivityResult
import android.content.pm.PackageManager
import android.Manifest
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
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Box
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
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay

private fun view(context: Context, url: String) {
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
    } catch (e: Exception) { /* no app on this device opens links */ }
}

private fun send(text: String) = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)

/** The system's own share sheet: the member picks where the words go. Never a server send. */
private fun shareSheet(context: Context, text: String) {
    try {
        context.startActivity(Intent.createChooser(send(text), null))
    } catch (e: Exception) { /* nothing on this device takes text */ }
}

// Straight to the WhatsApp app, never through wa.me: a web address would carry
// the question and the link's key to a server when the app is not installed.
private fun whatsApp(text: String) = send(text).setPackage("com.whatsapp")

// Known only when WhatsApp is on this phone (the manifest asks to see it).
@Composable
private fun hasWhatsApp(): Boolean {
    val context = LocalContext.current
    return remember { whatsApp("").resolveActivity(context.packageManager) != null }
}

private fun sendLink(context: Context, share: Share, whatsApp: Boolean) {
    if (!whatsApp) return shareSheet(context, share.text)
    try {
        context.startActivity(whatsApp(share.text))
    } catch (e: Exception) {
        shareSheet(context, share.text) // removed since this screen was drawn
    }
}

// The link holds the key, so the clipboard is told not to show it in previews.
private fun copy(context: Context, url: String) {
    val clip = ClipData.newPlainText("Heirloom link", url)
    if (Build.VERSION.SDK_INT >= 33) clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
    context.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
}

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
                // What the app is for, not what the form is.
                Heading(if (creating) "Create your account" else "Ask someone you love a question.")
                Gap(16)
                Steps()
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
private fun HomeScreen(vm: AppViewModel) {
    LaunchedEffect(Unit) { vm.loadPrompts() }
    val unheard = firstUnheard(vm.asks.orEmpty(), vm.heard)
    BoxWithConstraints {
        // 840 and wider (tablets, unfolded phones): asking on the left, the questions on the right, each 560 at most.
        if (maxWidth >= 840.dp) {
            Page(vm.homeScroll, max = 1232) {
                Row(horizontalArrangement = Arrangement.spacedBy(64.dp)) {
                    Column(Modifier.weight(1f)) {
                        Wordmark()
                        Unheard(vm, unheard)
                        Asking(vm)
                    }
                    Column(Modifier.weight(1f)) {
                        Gap(48) // level with the heading on the left
                        Questions(vm, unheard)
                    }
                }
                Foot(vm)
            }
        } else {
            Page(vm.homeScroll) {
                Wordmark()
                Unheard(vm, unheard)
                Asking(vm)
                Rule()
                Questions(vm, unheard)
                Foot(vm)
            }
        }
    }
}

@Composable
private fun Wordmark() {
    Small("Heirloom")
    Gap(24)
}

/** An answer nobody here has heard yet leads the screen. The accent belongs to it alone. */
@Composable
private fun Unheard(vm: AppViewModel, ask: MyAsk?) {
    val share = ask?.share ?: return
    Rise {
        Heading("${share.toName} answered", Title.copy(color = Warm))
        Gap(8)
        BasicText(share.question, style = Prose)
        Gap(20)
        Btn("Listen", Modifier.fillMaxWidth().heightIn(min = 64.dp)) { vm.openAnswer(ask) }
        Rule()
    }
}

@Composable
private fun Asking(vm: AppViewModel) {
    val people = vm.asks.orEmpty().mapNotNull { it.toName }.distinct().take(6)
    Swap(vm.fresh, Modifier.rise(1)) { fresh ->
        Column {
            if (fresh != null) Ready(vm, fresh) else {
                Heading("Ask someone a question")
                Gap(24)
                Field("Who are you asking?", vm.toName, { vm.toName = it }, max = AppViewModel.MAX_NAME, hint = "Mom, Grandpa Joe, Aunt Lindiwe", capitalize = KeyboardCapitalization.Words)
                if (people.isNotEmpty()) {
                    Gap(10)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        people.forEach { name -> Btn(name, kind = Kind.Ghost, style = Quiet) { vm.toName = name } }
                    }
                }
                Gap(20)
                Field("Your question", vm.question, { vm.question = it }, max = AppViewModel.MAX_QUESTION, lines = 2)
                if (vm.question.isEmpty() && vm.prompts.isNotEmpty()) Starter(vm)
                Gap(20)
                Btn(if (vm.sending) "Saving…" else "Get the link", Modifier.fillMaxWidth(), enabled = !vm.sending && vm.toName.isNotBlank() && vm.question.isNotBlank()) { vm.create() }
                if (vm.sending) ProgressLine()
                vm.askError?.let { Status(it) }
                Gap(20)
                BasicText(
                    "They get a link, tap it, and talk. No account, nothing to install. The question and the answer are " +
                        "encrypted on your devices. Only people with the link can open them, and we cannot.",
                    style = Quiet,
                )
            }
        }
    }
}

/** One question to start from. Tapping it takes it; "Another" shows the next. */
@Composable
private fun Starter(vm: AppViewModel) {
    var at by rememberSaveable { mutableIntStateOf(0) }
    val prompt = vm.prompts[at % vm.prompts.size]
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f)) {
            Swap(prompt) { p -> Btn(p, kind = Kind.Plain, style = Quiet.copy(fontStyle = Italic)) { vm.question = p } }
        }
        if (vm.prompts.size > 1) Btn("Another", Modifier.padding(start = 16.dp), kind = Kind.Plain) { at++ }
    }
}

/** After asking: what the relative will see, and one way to send it. The raw link is never shown. */
@Composable
private fun Ready(vm: AppViewModel, fresh: Share) {
    val context = LocalContext.current
    val whatsApp = hasWhatsApp()
    var copied by remember(fresh) { mutableStateOf(false) }
    // The one moment a notice makes sense: a question is on its way. Android stops asking after two refusals.
    if (Build.VERSION.SDK_INT >= 33) {
        val allow = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
        LaunchedEffect(fresh) {
            if (context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                allow.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }
    Heading("Ready for ${fresh.toName}")
    Gap(20)
    Column(Modifier.fillMaxWidth().border(1.dp, Bone.copy(alpha = 0.3f)).padding(18.dp).semantics(mergeDescendants = true) {}) {
        Small("What ${fresh.toName} will see")
        Gap(10)
        BasicText("${vm.firstName.ifBlank { "Someone in your family" }} has a question for you.", style = Quiet)
        Gap(8)
        BasicText(fresh.question, style = Subtitle)
        Gap(8)
        BasicText("Tap the link and just talk. No account, nothing to install.", style = Quiet)
    }
    Gap(20)
    Btn(if (whatsApp) "Send on WhatsApp" else "Send the link", Modifier.fillMaxWidth().heightIn(min = 64.dp)) { sendLink(context, fresh, whatsApp) }
    Gap(4)
    Row(horizontalArrangement = Arrangement.spacedBy(28.dp)) {
        Btn(if (copied) "Copied" else "Copy the link", Modifier.semantics { this[ShareLink] = fresh.url }, kind = Kind.Plain) {
            copy(context, fresh.url)
            copied = true
        }
        if (whatsApp) Btn("Send another way", kind = Kind.Plain) { shareSheet(context, fresh.text) }
    }
    Gap(12)
    BasicText("We will tell you here when ${fresh.toName} answers.", style = Quiet)
    Gap(8)
    Btn("Ask another question", kind = Kind.Plain) { vm.fresh = null }
}

@Composable
private fun Questions(vm: AppViewModel, unheard: MyAsk?) {
    val context = LocalContext.current
    val whatsApp = hasWhatsApp()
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
                    Btn("Make them into a book to print or keep", kind = Kind.Plain) { vm.openBook() }
                }
                Gap(16)
                // The one leading the screen is not said twice.
                asks.filter { it.id != unheard?.id }.forEach { a ->
                    val share = a.share
                    val fresh = a.answeredAt != null && a.id !in vm.heard
                    Column(Modifier.padding(bottom = 36.dp)) {
                        if (share != null) {
                            BasicText(share.question, style = Prose)
                            Gap(4)
                            BasicText(
                                if (a.answeredAt == null) "Sent ${sentDay(a.createdAt)}. Waiting for ${share.toName}."
                                else "${share.toName} answered" + if (a.replies > 0) " · ${a.replies} ${if (a.replies == 1) "reply" else "replies"}" else "",
                                // Warm only while unheard. Once heard, a row is bone.
                                style = if (fresh) Quiet.copy(color = Warm) else Quiet,
                            )
                            if (a.answeredAt != null) {
                                Gap(12)
                                Btn("Listen", Modifier.fillMaxWidth(), kind = if (fresh) Kind.Solid else Kind.Ghost) { vm.openAnswer(a) }
                            } else if (sendAgainDue(a.createdAt)) {
                                Gap(12)
                                Btn("Send again", Modifier.fillMaxWidth(), kind = Kind.Ghost) { sendLink(context, share, whatsApp) }
                            }
                        } else {
                            BasicText("A question you asked on ${askedOn(a.createdAt)}" + if (a.answeredAt != null) " has been answered." else " is waiting for an answer.", style = Prose)
                            Gap(4)
                            BasicText("Asked on another device. Open it there.", style = Quiet)
                        }
                        if (arming == a.id) {
                            Btn("Tap again to remove. The link stops working and any recording is deleted.", kind = Kind.Plain, style = Quiet, color = Bone) {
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
                if (vm.asksFailed) BasicText("This list may be out of date. Please check your connection.", style = Quiet)
            }
        }
    }
}

/** The account, at the very bottom and away from the questions. */
@Composable
private fun Foot(vm: AppViewModel) {
    Gap(96)
    Row(horizontalArrangement = Arrangement.spacedBy(32.dp)) {
        Btn("Sign out", kind = Kind.Plain) { vm.signOut() }
        Btn("Delete my account", kind = Kind.Plain) { vm.deleting = true }
    }
}

// ── deleting the account ────────────────────────────────────────────────────

@Composable
private fun DeleteScreen(vm: AppViewModel) {
    val back = { if (!vm.deleteBusy) { vm.deleting = false; vm.deleteError = null } }
    BackHandler(onBack = back)
    val keyboard = LocalSoftwareKeyboardController.current
    val focus = LocalFocusManager.current
    var password by remember { mutableStateOf("") }
    var sure by remember { mutableStateOf(false) }

    Page {
        Btn("Back", kind = Kind.Plain, enabled = !vm.deleteBusy, onClick = back)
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

// ── one answer ──────────────────────────────────────────────────────────────

private fun clock(s: Int) = "${s / 60}:${(s % 60).toString().padStart(2, '0')}"

/** One control. The first tap fetches, opens and plays; the voice line comes in under it. */
@Composable
private fun Recording(vm: AppViewModel) {
    val haptic = LocalHapticFeedback.current
    Btn(if (vm.playing) "Pause" else "Listen", Modifier.fillMaxWidth().heightIn(min = 64.dp)) {
        haptic.performHapticFeedback(HapticFeedbackType.ContextClick)
        vm.listen()
    }
    if (vm.wantPlay) ProgressLine()
    if (vm.audio == Audio.Failed) BasicText("The recording could not be opened. Please try again.", Modifier.padding(top = 12.dp), Quiet)
    Swap(vm.started) { started ->
        Column {
            if (started) {
                var seeks by remember { mutableIntStateOf(0) }
                val at by produceState(vm.playback(), vm.playing, seeks, vm.voice) {
                    value = vm.playback()
                    while (vm.playing) {
                        delay(50)
                        value = vm.playback()
                    }
                }
                Gap(24)
                // The bars once the sound is measured; until then, and if it cannot be, a plain line.
                Swap(vm.voice?.peaks) { peaks ->
                    VoiceLine(peaks, if (at.second > 0) at.first.toFloat() / at.second else 0f) {
                        vm.seek(it)
                        seeks++
                    }
                }
                Gap(4)
                BasicText(clock(at.first / 1000) + if (at.second > 0) " / ${clock(at.second / 1000)}" else "", style = Mono)
            }
        }
    }
}

/** The words of a spoken answer, or the way to write them down. */
@Composable
private fun Written(vm: AppViewModel, ask: OpenAsk) {
    val words = vm.words
    val transcript = ask.transcript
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
            Btn("Correct the words", kind = Kind.Plain) { vm.editWords() }
        }
        vm.canWrite == true && vm.audio == Audio.Ready -> {
            // The phone can do it, and the member may still rather type.
            Btn("Write it down", kind = Kind.Plain) { vm.writeDown() }
            BasicText("Done on this phone. The recording is not sent anywhere.", style = Quiet)
            Gap(8)
            Btn("Type the words myself", kind = Kind.Plain) { vm.editWords() }
        }
        vm.canWrite == false || vm.audio == Audio.Failed -> {
            if (vm.canWrite == false) BasicText("This phone cannot write recordings down by itself yet.", style = Quiet)
            Btn("Type the words myself", kind = Kind.Plain) { vm.editWords() }
        }
    }
}

/** One of the quiet lines that rise after the answer: bone prose under a hairline. */
@Composable
private fun After(text: String, onClick: () -> Unit) {
    Box(Modifier.fillMaxWidth().height(1.dp).background(Hairline))
    Btn(text, Modifier.fillMaxWidth().heightIn(min = 56.dp), kind = Kind.Plain, style = Prose, color = Bone, onClick = onClick)
}

@Composable
private fun AnswerScreen(vm: AppViewModel) {
    val context = LocalContext.current
    val back = { vm.closeAnswer(); vm.loadAsks() }
    BackHandler(onBack = back)
    val ask = vm.open

    // A typed answer: one soft haptic when it is there to read. A spoken one gives its own on Listen.
    val haptic = LocalHapticFeedback.current
    var felt by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(ask?.answered == true && !ask.hasAudio) {
        if (ask?.answered == true && !ask.hasAudio && !felt) {
            felt = true
            haptic.performHapticFeedback(HapticFeedbackType.Confirm)
        }
    }

    // What comes after waits: 1.4 s once the voice stops (at its end, or paused), or once a
    // typed answer is on the screen. An answer heard before does not make anyone wait again.
    val over = ask != null && ask.answered && (!ask.hasAudio || vm.ended || (vm.started && !vm.playing) || vm.audio == Audio.Failed)
    var after by rememberSaveable { mutableStateOf(vm.heardBefore) }
    LaunchedEffect(over) {
        if (over && !after) {
            delay(1400)
            after = true
        }
    }
    var replying by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(ask?.replies?.size) { replying = false } // sent: the field folds away again

    BoxWithConstraints {
        val wide = maxWidth >= 840.dp
        // On a wide screen the column starts lower, so the name sits in the top third and not against the edge.
        val lift = if (wide) maxHeight * 0.12f else 0.dp
        Page {
            Btn("Back", kind = Kind.Plain, onClick = back)
            Spacer(Modifier.height(16.dp + lift))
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
            Rise { Heading(ask.toName, if (wide) NameWide else Name) }
            Gap(12)
            Rise(2) {
                if (ask.answered) Small("Answered " + vm.current?.answeredAt?.let { askedOn(it) }.orEmpty())
                else Small("Waiting for ${ask.toName}")
            }
            Gap(20)
            Rise(3) { BasicText(ask.question, style = Prose.copy(color = BoneDim)) }
            Gap(36)
            if (!ask.answered) return@Page

            Rise(4) {
                if (ask.hasAudio) Recording(vm)
                if (ask.hasAudio && ask.answerText != null) Gap(24)
                ask.answerText?.let { BasicText(it, style = Prose.copy(fontSize = 21.sp, lineHeight = 33.sp)) }
            }
            if (!after) return@Page

            val words = ask.hasAudio && (ask.transcript != null || vm.words != null || vm.writing)
            Rise {
                if (words) {
                    Gap(32)
                    Written(vm, ask)
                }
                Gap(40)
                ask.replies.forEach { r ->
                    BasicText(
                        buildAnnotatedString {
                            withStyle(SpanStyle(color = BoneDim)) { append("${r.name}: ") }
                            append(r.body)
                        },
                        Modifier.padding(bottom = 20.dp), Prose,
                    )
                }
                Swap(replying) { open ->
                    Column {
                        if (!open) After("Say something back") { replying = true } else {
                            Field("Your name", vm.replyName, { vm.replyName = it }, max = AppViewModel.MAX_NAME, capitalize = KeyboardCapitalization.Words)
                            Gap(20)
                            Field("Say something back to ${ask.toName}", vm.replyBody, { vm.replyBody = it }, max = AppViewModel.MAX_REPLY, lines = 3)
                            Gap(20)
                            Btn(if (vm.replySending) "Sending…" else "Send reply", Modifier.fillMaxWidth(), kind = Kind.Ghost, enabled = !vm.replySending && vm.replyName.isNotBlank() && vm.replyBody.isNotBlank()) { vm.sendReply() }
                            if (vm.replySending) ProgressLine()
                            vm.replyError?.let { Status(it) }
                            Gap(20)
                        }
                    }
                }
                // The system's share sheet, from this phone. The link carries the key: that is how the family opens it.
                vm.current?.share?.let { share -> After("Let the family hear this") { shareSheet(context, share.family) } }
                After("Ask ${ask.toName} another question") { vm.askAgain(ask.toName) }
                Box(Modifier.fillMaxWidth().height(1.dp).background(Hairline))
                if (ask.hasAudio && !words) {
                    Gap(24)
                    Written(vm, ask)
                }
            }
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
                // The cover, before the pages.
                Column(Modifier.fillMaxWidth().border(1.dp, Bone.copy(alpha = 0.3f)).padding(horizontal = 24.dp, vertical = 56.dp).semantics(mergeDescendants = true) {}) {
                    Heading(BOOK_TITLE, Cover)
                    Gap(20)
                    BasicText(bookNames(pages), style = Prose.copy(fontStyle = Italic, color = BoneDim))
                    Gap(56)
                    Small(bookCount(pages))
                }
                Gap(24)
                Btn("Print the book", Modifier.fillMaxWidth()) { printing.value = printBook(context, bookHtml(pages, vm.bookLocked, ::qrDataUri)) }
                Gap(16)
                bookNotes(pages, vm.bookLocked).drop(1).forEach { BasicText(it, Modifier.padding(bottom = 12.dp), Quiet) }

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
