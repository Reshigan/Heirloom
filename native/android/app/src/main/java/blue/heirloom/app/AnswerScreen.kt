package blue.heirloom.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** One answer: listen, say something back, and only then what might come next. */
@Composable
fun AnswerScreen(vm: AppViewModel) {
    val back = { vm.closeAnswer(); vm.loadAsks() }
    BackHandler(onBack = back)
    val mine = vm.current ?: return
    val ask = vm.open
    BoxWithConstraints {
        val wide = maxWidth >= 840.dp
        Page {
            Back(onClick = back)
            Gap(12)
            if (ask == null) {
                if (vm.openFailed) {
                    Status("This question could not be opened. Please check your connection and try again.")
                    Gap(16)
                    Btn("Try again", Modifier.fillMaxWidth()) { vm.loadAnswer() }
                } else {
                    ProgressLine()
                }
                return@Page
            }
            Rise {
                Heading(ask.toName, if (wide) NameWide else Name)
                Gap(6)
                BasicText(if (ask.answered) "answered" else "took this answer back", style = Prose.copy(fontSize = 22.sp, lineHeight = 31.sp, color = BoneDim))
                Gap(16)
                Heading(ask.question, Subtitle)
            }
            if (!ask.answered) return@Page
            Gap(20)
            Rise {
                val voice = listOf(vm.voiceOf(mine.copy(levels = ask.levels)))
                if (ask.hasAudio) Player(
                    vm.deck, voice, "Listen",
                    primary = !vm.released, save = Save("${ask.toName} ${ask.question}", ask.audioType),
                )
                if (!vm.released) Btn("Go on without listening", kind = Kind.Plain) { vm.released = true }
                else if (ask.hasAudio && vm.code == null && !(vm.deck.has(voice) && vm.deck.sound == Sound.Failed)) BasicText("Save a copy to be safe. If you lose this phone and the link, we cannot open it for you.", style = Quiet)
                ask.answerText?.let { BasicText(it, style = Prose.copy(fontSize = 21.sp, lineHeight = 35.sp)) }
            }
            // Kept words belong beside the voice. The offer to write them down waits at the end.
            val worded = ask.hasAudio && (ask.transcript != null || vm.words != null || vm.writing)
            if (worded) { Gap(24); Written(vm, ask) }
            if (ask.replies.isNotEmpty()) {
                Rule()
                // What was said back, newest last. A voice shows its ripples; words are set as words.
                ask.replies.forEach { r ->
                    if (r.hasAudio) Player(vm.deck, listOf(vm.voiceOf(mine, r)), "Hear ${r.name}", small = true, save = Save(r.name, r.audioType))
                    r.body?.let { Words(r.name, it) }
                    Gap(12)
                }
            }
            if (vm.released) Rise {
                // Nothing here may invite an answer from someone who has died.
                if (vm.personOf(ask.toName).rest != DIED) {
                    Rule()
                    SayBack(vm, ask)
                    Rule()
                    Next(vm, ask)
                }
                if (ask.hasAudio && !worded) {
                    Rule()
                    Written(vm, ask)
                }
                Rule()
                val context = LocalContext.current
                if (ask.justUs) BasicText("${lead(ask.toName)} asked to keep this between you.", style = Prose)
                else Btn("Share this answer", Modifier.fillMaxWidth(), Kind.Ghost) { mine.share?.let { shareSheet(context, it.answer(ask.hasAudio)) } }
            }
        }
    }
}

/** Voice first, typing beside it at the same size. */
@Composable
private fun SayBack(vm: AppViewModel, ask: OpenAsk) {
    val context = LocalContext.current
    val telling = vm.telling
    if (vm.toldThem) return BasicText("Good. Nothing more to do.", style = Prose)
    if (telling != null) {
        // They have no account and we have no way to reach them. Only a message from the member can.
        Status("Your reply is saved. ${ask.toName} does not know yet.")
        Gap(16)
        Btn("Send it to ${ask.toName}", Modifier.fillMaxWidth()) { vm.tellDone(inPerson = false); shareSheet(context, telling) }
        Btn("I told them myself", kind = Kind.Plain) { vm.tellDone(inPerson = true) }
        return
    }
    var typing by rememberSaveable { mutableStateOf(false) }
    val take = vm.replyAloud.take
    val recording = vm.recorder.into != null
    Heading("Say something back to ${ask.toName}", Subtitle)
    Gap(16)
    if (typing) Field("Your reply", vm.replyBody, { vm.replyBody = it }, max = AppViewModel.MAX_REPLY, lines = 3)
    else SayIt(vm, vm.replyAloud, "Answer with my voice", AppViewModel.MAX_REPLY_SECONDS) { Send(vm, typing = false) }
    if (recording) return
    if (take == null) {
        Gap(16)
        Btn(if (typing) "I would rather record" else "Type my reply", Modifier.fillMaxWidth(), Kind.Ghost, enabled = !vm.replySending) { typing = !typing }
    }
    if (typing) Send(vm, typing = true)
}

@Composable
private fun Send(vm: AppViewModel, typing: Boolean) {
    Gap(16)
    vm.replyError?.let { Status(it); Gap(16) }
    Btn(if (vm.replySending) "Sending…" else "Send my reply", Modifier.fillMaxWidth(), enabled = !vm.replySending && (!typing || vm.replyBody.isNotBlank())) { vm.sendReply(typing) }
    if (vm.replySending) ProgressLine()
}

/**
 * One question to ask next, about the same person. Only after answering back,
 * or on a later visit: straight after listening it would feel like not being
 * heard. This phone cannot know a hard answer from an easy one, so the member
 * can say, and then nothing is suggested.
 */
@Composable
private fun Next(vm: AppViewModel, ask: OpenAsk) {
    val token = vm.current?.token ?: return
    if (vm.marked("hard", token)) {
        BasicText("There is no need to ask anything more. “Thank you for telling me” is enough, or a call when you are ready.", style = Prose)
        return
    }
    // Nothing is suggested for someone who has died, or while they rest from asking.
    if (vm.personOf(ask.toName).rest != null || (vm.telling == null && !vm.heardBefore)) return Btn("This was a hard one to hear", kind = Kind.Plain) { vm.markHard() }
    val next = vm.questions.next(ask.question)
    Heading("When you are ready, you could ask", Subtitle)
    Gap(12)
    BasicText(next, style = Prose.copy(fontSize = 21.sp, lineHeight = 31.sp))
    Gap(16)
    Btn("Ask ${ask.toName} this", Modifier.fillMaxWidth(), Kind.Ghost) { vm.askAgain(ask.toName, next) }
    Btn("Not after this one", kind = Kind.Plain) { vm.markHard() }
}

/** The words of a spoken answer, or the way to write them down. */
@Composable
private fun Written(vm: AppViewModel, ask: OpenAsk) {
    val words = vm.words
    val transcript = ask.transcript
    Column {
        when {
            words != null -> {
                Field("What ${ask.toName} said", words, { vm.words = it }, max = MAX_TRANSCRIPT, lines = 4)
                vm.wordsNote?.let { Status(it) }
                Gap(16)
                Btn(
                    if (vm.wordsSaving) "Keeping…" else "Keep these words", Modifier.fillMaxWidth(), Kind.Ghost,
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
                BasicText("Written down on this phone", style = Quiet)
                Gap(8)
                BasicText(transcript, style = Prose)
                Btn("Correct the words", kind = Kind.Plain) { vm.editWords() }
            }
            vm.canWrite == true -> {
                // The phone can do it, and the member may still rather type.
                Btn("Write it down", kind = Kind.Plain) { vm.writeDown() }
                BasicText("Done on this phone. The recording is not sent anywhere.", style = Quiet)
                Btn("Type the words myself", kind = Kind.Plain) { vm.editWords() }
            }
            else -> {
                if (vm.canWrite == false) BasicText("This phone cannot write recordings down by itself yet.", style = Quiet)
                Btn("Type the words myself", kind = Kind.Plain) { vm.editWords() }
            }
        }
    }
}
