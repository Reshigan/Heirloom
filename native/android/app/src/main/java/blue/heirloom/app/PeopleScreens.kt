package blue.heirloom.app

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** The people a member asks: everyone, one of them, all their voices together, and asking. */

// ── home ────────────────────────────────────────────────────────────────────

@Composable
fun HomeScreen(vm: AppViewModel) {
    val asks = vm.asks
    // Nobody asked yet: the first question is the home screen.
    if (asks != null && asks.isEmpty()) return AskScreen(vm)
    LaunchedEffect(asks != null) { if (asks != null) vm.lookForUnsent() }
    val people = vm.people
    // Nobody at rest is announced. What they said is on their own page, for when it is wanted.
    val news = people.filter { it.rest == null }.flatMap { it.asks }.firstOrNull { unheard(it, vm.kept.marks) }
    BoxWithConstraints {
        // 840 and wider (tablets, unfolded phones): what is new on the left, everyone on the right.
        val wide = maxWidth >= 840.dp && news != null
        Page(max = if (wide) 1232 else 600) {
            Wordmark()
            when {
                asks == null && vm.asksFailed -> {
                    Status("Your people could not be loaded. Please check your connection.")
                    Gap(16)
                    Btn("Try again", Modifier.fillMaxWidth()) { vm.loadAsks() }
                }
                asks == null -> ProgressLine()
                wide -> Row(horizontalArrangement = Arrangement.spacedBy(64.dp)) {
                    Column(Modifier.weight(1f)) { News(vm, news) }
                    Column(Modifier.weight(1f)) { Everybody(vm, people, news) }
                }
                else -> {
                    if (news != null) { News(vm, news); Gap(44) }
                    Everybody(vm, people, news)
                }
            }
            Foot(vm)
        }
    }
}

/** An answer nobody here has heard yet comes before everything. */
@Composable
private fun News(vm: AppViewModel, ask: MyAsk) = Rise {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        VoiceShape(ask.levels)
        Gap(16)
        Heading("${lead(ask.toName.orEmpty())} answered", Title.copy(fontSize = 38.sp, lineHeight = 44.sp, textAlign = TextAlign.Center))
        Gap(8)
        BasicText(ask.question.orEmpty(), style = Prose.copy(textAlign = TextAlign.Center))
        Gap(20)
        Btn(if (ask.hasAudio) "Listen" else "Read it", Modifier.fillMaxWidth()) { vm.openAnswer(ask) }
        Gap(12)
        BasicText(if (ask.hasAudio) "Kept. You can hear it any time." else "Kept. You can read it any time.", style = Quiet.copy(textAlign = TextAlign.Center))
    }
}

@Composable
private fun Everybody(vm: AppViewModel, people: List<PersonAsks>, news: MyAsk?) {
    val context = LocalContext.current
    vm.unsent?.share?.let { share ->
        BasicText("${lead(share.toName)} does not know about your reply yet.", style = Prose)
        Gap(12)
        // Whether it was spoken is not known any more, so the words fit either.
        Btn("Send it to ${share.toName}", Modifier.fillMaxWidth(), Kind.Ghost) { shareSheet(context, share.told(vm.me, "open")) }
        Btn("I told them myself", kind = Kind.Plain) { vm.unsent = null }
        Gap(28)
    }
    Heading("Your people", if (news == null) Title else Subtitle)
    Gap(12)
    people.forEach { p ->
        // One thing to touch, and one thing to a screen reader.
        Row(Modifier.fillMaxWidth().clickable(role = Role.Button) { vm.go(Place.One(p.name)) }.padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            // Their dye, as a thread beside the name: the same colour for this person on every device.
            if (p.answered.isNotEmpty()) Box(Modifier.padding(end = 14.dp).height(56.dp).width(3.dp).background(androidx.compose.ui.graphics.Color(personDye(p.name))))
            VoiceShape(p.latest.levels, small = true)
            Column(Modifier.weight(1f).padding(start = 18.dp)) {
                BasicText(p.name, style = Subtitle.copy(fontSize = 28.sp, lineHeight = 33.sp))
                BasicText(standing(p, vm.kept.marks), style = Quiet)
            }
        }
        Line()
    }
    Gap(28)
    if (vm.locked > 0) {
        BasicText(
            "${vm.locked}${if (people.isEmpty()) "" else " more"} ${if (vm.locked == 1) "question was" else "questions were"} asked from another phone or browser. " +
                "Everything is safe. Your recovery code opens them here.",
            style = Prose,
        )
        Gap(12)
        Btn("Use my recovery code", Modifier.fillMaxWidth(), Kind.Ghost) { vm.go(Place.Keep) }
        Gap(28)
    }
    if (news == null) thisWeek(people, vm.kept.marks)?.let { p ->
        val question = vm.questions.fresh(p.asks.mapNotNull { it.question }, vm.personOf(p.name).relation ?: vm.questions.guess(p.name))
        Heading("This week, you could ask ${lead(p.name)}", Subtitle)
        Gap(8)
        BasicText(question, style = Prose)
        Gap(16)
        Btn("Ask ${lead(p.name)} this", Modifier.fillMaxWidth(), Kind.Ghost) { vm.askAgain(p.name, question) }
        Gap(28)
    }
    Btn("Ask a question", Modifier.fillMaxWidth(), if (news == null) Kind.Solid else Kind.Ghost) { vm.go(Place.Asking) }
    if (together(people).size > 1) {
        Gap(16)
        Btn("Hear everyone together", Modifier.fillMaxWidth(), Kind.Ghost) { vm.go(Place.Everyone) }
    }
    if (people.any { it.answered.isNotEmpty() }) {
        Gap(16)
        Btn("Make a book of the answers", Modifier.fillMaxWidth(), Kind.Ghost) { vm.go(Place.Book) }
        Btn(if (vm.code != null) "Your recovery code" else "If you lose this phone, you lose these voices. Make a recovery code", kind = Kind.Plain) { vm.go(Place.Keep) }
        val n = people.sumOf { it.answered.size }
        Gap(12)
        BasicText(if (n == 1) "The water here is made from your answer. Each new one changes it." else "The water here is made from your $n answers. It is the only one like it.", style = Quiet)
    }
    if (vm.asksFailed) Status("This list may be out of date. Please check your connection.")
}

/** Oldest first, as a story runs. Someone at rest, and anything kept between two people, stays out. */
private fun together(people: List<PersonAsks>) =
    people.filter { it.rest == null }.flatMap { it.spoken }.filter { !it.justUs }.sortedBy { it.answeredAt }

@Composable
fun Line() = Box(Modifier.fillMaxWidth().height(1.dp).background(Hairline))

/** The account, at the very bottom and away from the voices. */
@Composable
private fun Foot(vm: AppViewModel) {
    if (vm.recorder.into != null) return // while a voice is being recorded, nothing but the recording
    Gap(72)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(32.dp)) {
        Btn("Sign out", kind = Kind.Plain) { vm.signOut() }
        Btn("Delete my account", kind = Kind.Plain) { vm.go(Place.Deleting) }
    }
}

// ── asking ──────────────────────────────────────────────────────────────────

@Composable
fun AskScreen(vm: AppViewModel) {
    val first = vm.asks?.isEmpty() == true && vm.fresh == null
    val back = { vm.go(Place.Home) }
    BackHandler(enabled = !first, onBack = back)
    val fresh = vm.fresh
    // Each has a scroll of its own: "Ready for" is read from the top.
    if (fresh != null) Page { Back(onClick = back); Gap(12); Ready(vm, fresh) }
    else Page {
        if (first) Wordmark() else { Back(onClick = back); Gap(12) }
        Asking(vm)
        if (first) Foot(vm)
    }
}

/** Who, and what: the same two fields before there is an account and after. */
@Composable
fun ColumnScope.AskFields(vm: AppViewModel, needs: Needs, starters: Int = 0) { // [starters]: more room over the questions to start from
    val name = vm.toName.trim()
    Field(WHO, vm.toName, { vm.toName = it }, max = AppViewModel.MAX_NAME, hint = "Their name", capitalize = KeyboardCapitalization.Words, needs = needs)
    val known = vm.people.filter { it.rest == null }.map { it.name }.take(6)
    if (name.isEmpty() && known.isNotEmpty()) {
        Gap(10)
        Choices { known.forEach { n -> Btn(n, kind = Kind.Ghost) { vm.toName = n } } }
    }
    val relation = vm.personOf(name).relation ?: vm.questions.guess(name)
    var changing by rememberSaveable { mutableStateOf(false) }
    if (vm.signedIn && name.length > 1) {
        Gap(16)
        if (relation == null || changing) {
            BasicText("Who are they to you?", style = Quiet)
            Gap(8)
            Choices {
                vm.questions.relations.forEach { r ->
                    Btn(r.label, Modifier.semantics { selected = r.id == relation }, Kind.Ghost) {
                        vm.setPerson(name, vm.personOf(name).copy(relation = r.id))
                        changing = false
                    }
                }
            }
        } else FlowRow(horizontalArrangement = Arrangement.spacedBy(14.dp), itemVerticalAlignment = Alignment.CenterVertically) {
            BasicText("${vm.questions.label(relation)}.", style = Quiet)
            Btn("Change", kind = Kind.Plain) { changing = true }
        }
    }
    Gap(24)
    Field(WHAT, vm.question, { vm.question = it }, max = AppViewModel.MAX_QUESTION, lines = 2, hint = "Write it as you would say it", needs = needs)
    // Under the headline at ordinary sizes: see the first screen.
    if (LocalDensity.current.fontScale >= 1.3f) { Gap(10); BasicText(HELPER, style = Quiet) }
    // Two to start from, so the button under them stays near. The rest are one tap away.
    var more by rememberSaveable { mutableStateOf(false) }
    if (vm.question.isEmpty()) {
        Gap(starters)
        val all = vm.questions.starters(relation)
        all.take(if (more) all.size else 2).forEach { q ->
            Btn(q, Modifier.fillMaxWidth(), Kind.Plain, style = Prose) { needs.clear(WHAT); vm.question = q }
            Line()
        }
        if (!more && all.size > 2) Btn("More questions", kind = Kind.Plain) { more = true }
    }
}

const val WHO = "Who would you like to ask?"
const val WHAT = "Your question"

@Composable
private fun ColumnScope.Asking(vm: AppViewModel) {
    val name = vm.toName.trim()
    val written = name.isNotEmpty() && vm.question.isNotBlank()
    val needs = remember { Needs() }
    Heading("Ask someone a question")
    Gap(24)
    AskFields(vm, needs)
    if (written) {
        Gap(24)
        Field("Why you are asking them. You can leave this out.", vm.why, { vm.why = it }, max = AppViewModel.MAX_WHY)
        Gap(28)
        Heading("Let $name hear you ask it", Subtitle)
        Gap(8)
        BasicText("Your own voice says more than the words. You can leave this out.", style = Quiet)
        Gap(16)
        SayIt(vm, vm.askAloud, "Say it aloud", AppViewModel.MAX_QUESTION_SECONDS)
    }
    Gap(28)
    // Not while they are speaking: the one button then is the one that ends it.
    if (vm.recorder.into == null) Btn(if (vm.sending) "Saving…" else "Ask this question", Modifier.fillMaxWidth(), enabled = !vm.sending) {
        if (needs.met(Triple(vm.toName.isNotBlank(), WHO, "Write who you would like to\u00A0ask."), Triple(vm.question.isNotBlank(), WHAT, "Write your question, or tap one of the questions below."))) vm.create()
    }
    if (vm.sending) ProgressLine()
    vm.askError?.let { Status(it) }
    if (vm.recorder.into != null) return // nor this: the recording is the whole screen until it ends
    Gap(20)
    BasicText("The question and the answer are encrypted on your devices. Only people with the link can open them, and we cannot.", style = Quiet)
}

@Composable
private fun Choices(content: @Composable () -> Unit) =
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { content() }

/** After asking: the words they can change, and one way to send them. */
@Composable
private fun Ready(vm: AppViewModel, fresh: Share) {
    val context = LocalContext.current
    var message by rememberSaveable(fresh.url) { mutableStateOf(fresh.message(vm.me)) }
    var copied by rememberSaveable(fresh.url) { mutableStateOf(false) }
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
    vm.askError?.let { Status(it) }
    Gap(20)
    Field("The message. Change it so it sounds like you.", message, { message = it }, max = 1000, lines = 4)
    Gap(20)
    Btn("Send the link", Modifier.fillMaxWidth()) { vm.step(fresh.url, "shared"); shareSheet(context, "$message ${fresh.url}") }
    Gap(16)
    Btn(if (copied) "Copied. Paste it into a message." else "Copy the message and link", Modifier.fillMaxWidth().semantics { this[ShareLink] = fresh.url }, Kind.Ghost) {
        copy(context, "$message ${fresh.url}")
        copied = true
    }
    Gap(20)
    BasicText("${lead(fresh.toName)} needs no app and no account.", style = Quiet)
    Gap(12)
    BasicText("Ask the way you would normally ask them. You can call first, or be with them when they open it. We will never message them.", style = Prose)
    Gap(20)
    // Answering happens on the web page the link opens, so that is where this goes.
    Btn("With them now? Record it together on this phone", Modifier.fillMaxWidth(), Kind.Ghost) { view(context, fresh.url) }
    Btn("Your people", kind = Kind.Plain) { vm.go(Place.Home) }
}

// ── one person ──────────────────────────────────────────────────────────────

@Composable
fun PersonScreen(vm: AppViewModel, name: String) {
    val back = { vm.go(Place.Home) }
    BackHandler(onBack = back)
    val person = vm.people.firstOrNull { nameKey(it.name) == nameKey(name) }
    BoxWithConstraints {
        val big = if (maxWidth >= 840.dp) NameWide else Name
        Page {
            Back(onClick = back)
            Gap(12)
            when {
                person == null -> BasicText("This is not here any more.", style = Prose)
                !vm.pastGentle -> Gentle(person, { vm.pastGentle = true }, back)
                else -> Person(vm, person, big)
            }
        }
    }
}

/** Before the voice of someone who has died: what it is, and a way not to. */
@Composable
private fun ColumnScope.Gentle(person: PersonAsks, onOpen: () -> Unit, onNotNow: () -> Unit) {
    val last = person.spoken.firstOrNull() ?: person.answered.firstOrNull()
    Heading("${lead(person.name)}’s voice")
    Gap(16)
    if (last != null) {
        BasicText("This is ${if (last.hasAudio) "a recording of" else "an answer from"} ${person.name}, made on ${day(last.answeredAt!!)}, answering: “${last.question}”", style = Prose)
        Gap(12)
    }
    BasicText("Hearing it may bring up a lot. You can stop at any time, and it will be here whenever you want it.", style = Prose)
    Gap(24)
    Btn("Go on", Modifier.fillMaxWidth(), Kind.Ghost, onClick = onOpen)
    Gap(16)
    Btn("Not now", Modifier.fillMaxWidth(), Kind.Ghost, onClick = onNotNow)
}

@Composable
private fun ColumnScope.Person(vm: AppViewModel, person: PersonAsks, big: TextStyle) {
    val context = LocalContext.current
    val name = person.name
    val died = person.rest == DIED
    var settling by rememberSaveable { mutableStateOf(false) }
    var removing by rememberSaveable { mutableStateOf<String?>(null) }
    var clearing by rememberSaveable { mutableStateOf(false) }
    val removal: @Composable (MyAsk) -> Unit = { a ->
        if (removing == a.id) {
            BasicText("Remove this question? The link stops working, and anything recorded for it is deleted for everyone.", style = Prose)
            Gap(12)
            Btn("Keep it", Modifier.fillMaxWidth(), Kind.Ghost) { removing = null }
            Gap(12)
            Btn("Yes, remove it", Modifier.fillMaxWidth(), Kind.Ghost) { removing = null; vm.deck.stop(); vm.remove(a.id) }
        } else Btn("Remove", kind = Kind.Plain) { removing = a.id }
        if (vm.removeFailed == a.id) Status("That did not work. Please check your connection and try again.")
    }

    // As on the iPhone: the name in the middle, their voices under it, one filled button, then each answer.
    BasicText(name, Modifier.fillMaxWidth().semantics { heading() }, big.copy(textAlign = TextAlign.Center))
    Gap(16)
    if (person.spoken.size > 1) Player(vm.deck, person.spoken.reversed().map(vm::voiceOf), "Hear all ${person.spoken.size}", primary = !died)
    else if (person.answered.isEmpty()) Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) { VoiceShape(null) }

    person.answered.forEachIndexed { i, a ->
        if (i > 0 || person.spoken.size > 1) Rule()
        Row(verticalAlignment = Alignment.Top) {
            VoiceShape(a.levels, small = true)
            Column(Modifier.weight(1f).padding(start = 18.dp)) {
                Heading(a.question.orEmpty(), Subtitle)
                Gap(4)
                BasicText(
                    day(a.answeredAt!!) + (if (a.replies > 0) ", ${a.replies} ${if (a.replies == 1) "reply" else "replies"}" else "") + if (a.justUs) ". Kept between you" else "",
                    style = Quiet,
                )
                Btn(if (unheard(a, vm.kept.marks)) "New. ${if (a.hasAudio) "Hear" else "Read"} it" else if (a.hasAudio) "Listen" else "Read it", kind = Kind.Plain) { vm.openAnswer(a) }
            }
        }
    }

    if (!died) person.asks.filter { it.answeredAt == null }.forEach { a ->
        Rule()
        Heading(a.question.orEmpty(), Subtitle)
        Gap(12)
        when {
            a.outcome == "declined" -> BasicText("${lead(name)} would rather not answer this one. That can happen with any question. You could ask something lighter another day, or just say hello.", style = Prose)
            a.outcome == "taken_back" -> BasicText("${lead(name)} took this answer back.", style = Prose)
            person.rest != null || vm.marked("resting", a.token) -> BasicText("Resting. The link still works if $name ever wants to answer.", style = Quiet)
            else -> {
                val late = daysSince(a.createdAt) >= LATE_DAYS
                BasicText(
                    if (late) "No answer here yet. Messages get missed, and some questions take time. It can mean busy, unsure, or no. It may help to ask in person or on a call."
                    else "Asked ${day(a.createdAt)}. There is a place here for $name’s voice.",
                    style = Quiet,
                )
                Gap(16)
                Btn("Send the link again", Modifier.fillMaxWidth(), Kind.Ghost) { a.share?.let { vm.step(it.url, "shared"); shareSheet(context, "${it.message(vm.me)} ${it.url}") } }
                if (late) {
                    Btn("Let this one rest", kind = Kind.Plain) { vm.mark("resting", a) }
                    Btn("Record it together, next time you are with them", kind = Kind.Plain) { a.share?.let { view(context, it.url) } }
                }
            }
        }
        removal(a)
    }

    Rule()
    // Outlined under a filled "Hear all": a screen has one filled button.
    if (person.rest == null) Btn("Ask $name another question", Modifier.fillMaxWidth(), if (person.spoken.size > 1) Kind.Ghost else Kind.Solid) { vm.askAgain(name) }
    when {
        person.rest != null -> Btn(if (died) "Undo “$name has died”" else "Start asking $name again", kind = Kind.Plain) { vm.setPerson(name, vm.personOf(name).copy(rest = null)) }
        settling -> {
            Gap(20)
            BasicText("Heirloom will stop waiting for $name and stop suggesting questions. They will not play when you hear everyone together. Nothing is deleted, only your own devices know, and you can undo it.", style = Prose)
            Gap(16)
            Btn("${lead(name)} has died", Modifier.fillMaxWidth(), Kind.Ghost) { settling = false; vm.setPerson(name, vm.personOf(name).copy(rest = DIED)) }
            Gap(12)
            Btn("I would like a rest from asking", Modifier.fillMaxWidth(), Kind.Ghost) { settling = false; vm.setPerson(name, vm.personOf(name).copy(rest = QUIET)) }
            Btn("Never mind", kind = Kind.Plain) { settling = false }
        }
        else -> Btn("Stop asking $name", kind = Kind.Plain) { settling = true }
    }
    if (person.answered.isNotEmpty()) {
        Btn("Remove an answer", kind = Kind.Plain) { clearing = !clearing }
        if (clearing) person.answered.forEach { a ->
            Gap(12)
            BasicText(a.question.orEmpty(), style = Prose)
            removal(a)
        }
    }
}

// ── everyone ────────────────────────────────────────────────────────────────

@Composable
fun EveryoneScreen(vm: AppViewModel) {
    val back = { vm.go(Place.Home) }
    BackHandler(onBack = back)
    val list = together(vm.people)
    val tracks = list.map(vm::voiceOf)
    Page {
        Back(onClick = back)
        Gap(12)
        if (list.isEmpty()) return@Page BasicText("When people answer aloud, you can hear them together here.", style = Prose)
        val now = list[if (vm.deck.has(tracks)) vm.deck.index.coerceAtMost(list.lastIndex) else 0]
        Heading("Everyone together", Subtitle)
        Gap(16)
        Heading(now.toName.orEmpty(), Name)
        Gap(8)
        BasicText(now.question.orEmpty(), style = Prose)
        Gap(16)
        Player(vm.deck, tracks, if (list.size > 1) "Hear all ${list.size}" else "Listen", primary = true)
    }
}
