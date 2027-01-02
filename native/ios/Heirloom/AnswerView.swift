import SwiftUI

/// One answered question: the name, the question, one way to hear the voice.
/// What comes next waits until it has been heard once, or passed over.
struct AnswerView: View {
    @EnvironmentObject private var model: AppModel
    let ask: Ask

    @State private var open: OpenAsk?
    @State private var error: String?
    @State private var released = false
    /// The recording has been loaded and decoded on this phone: only then can it be written down.
    @State private var ready = false
    /// Heard on an earlier visit: only then is another question offered before answering back.
    @State private var before = false
    @State private var said: Kind?
    @State private var told = false
    /// The spoken answer written down: what is kept, and what is being edited.
    @State private var words: String?
    @State private var draft: String?
    @State private var writing = false
    @State private var wordsNote: String?

    enum Kind { case voice, text }
    private var who: String { ask.toName.fenced }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                BackButton()
                VStack(alignment: .leading, spacing: 4) {
                    Text(who).font(Deep.display(52)).minimumScaleFactor(0.6).foregroundStyle(Deep.bone).heading()
                    Text("answered").font(Deep.body(22)).foregroundStyle(Deep.boneDim)
                }
                .rise()
                Text(ask.question).font(Deep.display(26)).foregroundStyle(Deep.bone).rise()

                if let error {
                    Text(error).font(Deep.body()).foregroundStyle(Deep.bone)
                    Button("Try again") { Task { await load() } }.buttonStyle(BigButton())
                } else if let open { answer(open) } else { ProgressHair() }
            }
            .deepPage().padding(.bottom, 48)
        }
        .deepScreen()
        .task {
            before = model.marked("heard", ask)
            released = before
            await load()
        }
        .onChange(of: error) { _, now in Deep.announce(now) }
    }

    @ViewBuilder private func answer(_ open: OpenAsk) -> some View {
        if open.hasAudio {
            VoicePlayerView(items: [VoiceItem(id: ask.id, levels: open.levels, water: ask.token, load: ask.voice.load)], filled: !released, eager: true,
                            saveAs: "\(ask.toName) \(ask.question)",
                            // The keys are in this device's keychain and in the link, nowhere else.
                            saveNote: released && model.code == nil ? "Save a copy to be safe. If you lose \(Deep.device) and the link, we cannot open it for you." : nil,
                            between: open.justUs, link: ask.link,
                            onReady: { ready = true },
                            onEnded: { released = true; model.markHeard(ask) },
                            // Nobody has to sit through it to go on. It is only not called heard:
                            // home still leads with it, and so does another device.
                            onReleased: { released = true })
                .rise()
            if !released { Button("Go on without listening") { released = true }.buttonStyle(QuietButton()) }
            if released { written(open) } else if let words { prose(words) }
        }
        if let text = open.answerText { prose(text).rise() }

        if !open.replies.isEmpty {
            Divide()
            ForEach(open.replies) { r in
                if r.hasAudio {
                    VoicePlayerView(items: [voice(r)], play: "Hear \(r.name.fenced)", small: true, saveAs: r.name, between: open.justUs, link: ask.link)
                } else if let body = r.body {
                    (Text("\(r.name.fenced): ").foregroundColor(Deep.boneDim) + Text(body)).font(Deep.body(19)).foregroundStyle(Deep.bone)
                }
            }
        }

        if released {
            // Nothing here may invite an answer from someone who has died.
            if model.person(ask.toName).rest != "died" {
                Divide()
                back(open)
                next
            }
            Divide()
            if open.justUs {
                Text("\(who) asked to keep this between you.").font(Deep.body(19)).foregroundStyle(Deep.bone)
            } else {
                // The link carries the key: whoever gets it can hear the voice. That is the point.
                SendButton(title: "Share this answer",
                           text: "\(ask.toName) answered: “\(ask.question)” Tap to \(open.hasAudio ? "listen" : "read it"). \(ask.link.absoluteString)")
            }
        }
    }

    private func prose(_ s: String) -> some View {
        Text(s).font(Deep.body(21)).foregroundStyle(Deep.bone).lineSpacing(8).textSelection(.enabled)
    }

    private func voice(_ r: OpenAsk.Reply) -> VoiceItem {
        let (token, key) = (ask.token, ask.key)
        return VoiceItem(id: r.id, levels: r.levels) {
            try AskCrypto.open(try await API.shared.sealedAudio(token, reply: r.id), key: key)
        }
    }

    // MARK: answering back

    @ViewBuilder private func back(_ open: OpenAsk) -> some View {
        if told {
            Text("Good. Nothing more to do.").font(Deep.body(19)).foregroundStyle(Deep.bone)
        } else if let said {
            // They have no account and we have no way to reach them. Only a message from family can.
            Text("Your reply is saved. \(who) does not know yet.").font(Deep.body(19)).foregroundStyle(Deep.bone)
            SendButton(title: "Send it to \(who)",
                       text: "\(ask.toName), it’s \(model.me). I listened to your answer and left you a reply. Tap the link to \(said == .voice ? "hear" : "read") it. \(ask.replyLink)",
                       filled: true, onSent: tell)
            Button("I told them myself", action: tell).buttonStyle(QuietButton())
        } else {
            Text("Say something back to \(who)").font(Deep.display(28)).foregroundStyle(Deep.bone).heading()
            SayBack(ask: ask, name: open.fromName) { kind in
                said = kind
                model.markHeard(ask) // they have answered it
                model.setMark("unsent", ask)
                Deep.announce("Your reply is saved. \(ask.toName) does not know yet.")
                Task { await load() }
            }
        }
    }

    private func tell() {
        told = true
        model.setMark("unsent", ask, false)
    }

    /// One question to ask next. Only after answering back, or on a later
    /// visit: straight after listening it would feel like not being heard.
    @ViewBuilder private var next: some View {
        if model.person(ask.toName).rest == nil {
            Divide()
            if model.marked("hard", ask) {
                Text("There is no need to ask anything more. “Thank you for telling me” is enough, or a call when you are ready.")
                    .font(Deep.body(19)).foregroundStyle(Deep.bone)
            } else if said == nil, !before {
                Button("This was a hard one to hear") { model.markHard(ask) }.buttonStyle(QuietButton())
            } else {
                let question = Questions.next(after: ask.question)
                Text("When you are ready, you could ask").font(Deep.display(28)).foregroundStyle(Deep.bone).heading()
                Text(question).font(Deep.body(21)).foregroundStyle(Deep.bone)
                Button("Ask \(who) this") { model.compose(ask.toName, question) }.buttonStyle(BigButton())
                Button("Not after this one") { model.markHard(ask) }.buttonStyle(QuietButton())
            }
        }
    }

    // MARK: the words of a spoken answer

    @ViewBuilder private func written(_ open: OpenAsk) -> some View {
        if let text = draft {
            Field(label: "\(ask.toName)’s words") {
                TextField("", text: Binding(get: { text }, set: { draft = $0.capped(Scribe.limit) }), axis: .vertical).lineLimit(3...14)
            }
            Button("Keep these words") { Task { await keepWords() } }.buttonStyle(BigButton()).disabled(writing)
            Button("Not now") { draft = nil; wordsNote = nil }.buttonStyle(QuietButton(color: Deep.boneDim))
        } else if let words {
            prose(words)
            Button("Correct the words") { draft = words }.buttonStyle(QuietButton(color: Deep.boneDim))
        } else if ready {
            VStack(alignment: .leading, spacing: 0) {
                Button("Write down what they said") { Task { await writeDown() } }.buttonStyle(QuietButton()).disabled(writing)
                Text("Done on \(Deep.device). The recording is not sent anywhere.").font(Deep.body()).foregroundStyle(Deep.boneDim)
            }
        }
        if writing { ProgressHair() }
        if let wordsNote { Text(wordsNote).font(Deep.body()).foregroundStyle(Deep.bone) }
    }

    private func writeDown() async {
        writing = true
        wordsNote = nil
        defer { writing = false }
        do {
            draft = try await Scribe.write(audio: try await ask.voice.load())
        } catch is APIError {
            wordsNote = "The recording could not be loaded. Please check your connection and try again."
        } catch Scribe.Failure.notAllowed {
            wordsNote = "Heirloom is not allowed to use speech recognition. You can allow it in Settings, or type the words here."
            draft = ""
        } catch {
            // No on-device recogniser, a format it cannot read, or nothing heard.
            wordsNote = "\(Deep.Device) cannot write this recording down by itself. You can type the words here."
            draft = ""
        }
        Deep.announce(wordsNote)
    }

    private func keepWords() async {
        guard let text = draft?.trimmingCharacters(in: .whitespacesAndNewlines) else { return }
        writing = true
        defer { writing = false }
        do {
            try await API.shared.saveTranscript(ask.id, sealed: text.isEmpty ? nil : try AskCrypto.sealText(text, key: ask.key))
            words = text.isEmpty ? nil : text
            draft = nil
            wordsNote = nil
        } catch {
            wordsNote = "The words were not kept. Please try again."
            Deep.announce(wordsNote)
        }
    }

    private func load() async {
        error = nil
        do {
            let sealed = try await API.shared.publicAsk(ask.token)
            let now = try OpenAsk(sealed, key: ask.key)
            guard now.answeredAt != nil else {
                error = "This answer was taken back."
                return
            }
            open = now
            words = now.transcript
            // Words are heard by being read.
            if !now.hasAudio { released = true; model.markHeard(ask) }
        } catch let e as APIError where e.status == 404 {
            error = "This is not here any more."
        } catch is AskCrypto.Failure {
            error = "This answer could not be opened on \(Deep.device)."
        } catch {
            // After a reply the answer is already on screen: it stays.
            if open == nil { self.error = "The answer could not be loaded. Please check your connection and try again." }
        }
    }
}

/// Voice first, typing beside it at the same size.
private struct SayBack: View {
    @EnvironmentObject private var model: AppModel
    let ask: Ask
    let name: String
    let onSaid: (AnswerView.Kind) -> Void
    @State private var typing = false
    @State private var take: Take?
    @State private var text = ""
    @State private var sending = false
    @State private var error: String?
    @State private var missing: Missing?

    private var reply: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if typing {
                Field(label: "Your reply", missing: missing) {
                    TextField("", text: $text, axis: .vertical).lineLimit(3...8)
                        .onChange(of: text) { _, v in if v.utf16.count > 500 { text = v.capped(500) } }
                }
            } else {
                SayIt(take: $take, label: "Answer with my voice", maxSeconds: 180, about: "Say something back to \(ask.toName.fenced)", again: false)
            }
            if take == nil {
                Button(typing ? "I would rather record" : "Type my reply") { typing.toggle() }.buttonStyle(BigButton())
            }
            if let error { Text(error).font(Deep.body()).foregroundStyle(Deep.bone) }
            if typing || take != nil {
                Button(sending ? "Sending…" : "Send my reply") {
                    missing = typing && reply.isEmpty ? Missing(label: "Your reply", words: "Write your reply first.") : nil
                    if missing == nil { Task { await send() } }
                }
                .buttonStyle(BigButton(filled: true)).disabled(sending)
                if sending { ProgressHair() }
            }
            if !typing, take != nil { Button("Record it again") { take = nil }.buttonStyle(QuietButton()).disabled(sending) }
        }
        .onChange(of: error) { _, now in Deep.announce(now) }
    }

    private func send() async {
        sending = true
        error = nil
        defer { sending = false }
        do {
            let sealedName = try AskCrypto.sealText(name, key: ask.key)
            if !typing, let take {
                try await API.shared.reply(ask.token, sealedName: sealedName, voice: SealedVoice(take, key: ask.key))
                onSaid(.voice)
            } else {
                try await API.shared.reply(ask.token, sealedName: sealedName, sealedBody: try AskCrypto.sealText(reply, key: ask.key))
                onSaid(.text)
            }
        } catch let e as APIError where e.status == 409 || e.status == 429 {
            error = e.message // the server's own plain reason: too many, or too fast
        } catch {
            self.error = "Your reply did not send. Please check your connection and try again."
        }
    }
}
