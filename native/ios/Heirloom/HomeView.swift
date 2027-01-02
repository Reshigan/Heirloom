import SwiftUI

/// Home: an answer nobody has heard yet comes before everything. Then the
/// people asked, each with the shape of their voice. Then one question more.
struct HomeView: View {
    @EnvironmentObject private var model: AppModel
    /// A reply they saved but may not have sent on. Said once more here, then never again.
    @State private var unsent: Ask?
    @State private var inView = false

    /// Asking the very first question, from here. It stays until they leave it,
    /// or the message to send would vanish the moment the question exists.
    @State private var first = false

    private var nobody: Bool { model.loaded && model.asks.isEmpty && model.locked == 0 }

    var body: some View {
        GeometryReader { space in
            let people = model.people
            if nobody || first {
                ComposeView(done: { first = false }) { foot }.refreshable { await model.loadAsks() }
            } else {
                ScrollView {
                    if space.size.width >= 840, !people.isEmpty {
                        // Tablets and unfolded phones: what is new on the left, the people on the right.
                        HStack(alignment: .top, spacing: 56) {
                            VStack(alignment: .leading, spacing: 20) { Wordmark(); news(people); told; next(people); foot }.frame(maxWidth: 480, alignment: .leading)
                            VStack(alignment: .leading, spacing: 20) { list(people); elsewhere(people) }.frame(maxWidth: 480, alignment: .leading)
                        }
                        .padding(32).frame(maxWidth: .infinity)
                    } else {
                        VStack(alignment: .leading, spacing: 20) {
                            Wordmark()
                            news(people)
                            told
                            list(people)
                            elsewhere(people)
                            next(people)
                            foot
                        }
                        .deepPage().padding(.vertical, 24)
                    }
                }
                .refreshable { await model.loadAsks() }
            }
        }
        .deepScreen()
        .onChange(of: nobody, initial: true) { _, now in if now { first = true } }
        .onAppear { inView = true; remind() }
        .onDisappear { inView = false; unsent = nil }
        .onChange(of: model.asks) { _, _ in remind() }
        .onChange(of: model.listError) { _, now in Deep.announce(now) }
    }

    private func remind() {
        guard inView, unsent == nil,
              let ask = model.asks.first(where: { model.marked("unsent", $0) && model.person($0.toName).rest == nil }) else { return }
        unsent = ask
        model.setMark("unsent", ask, false)
    }

    /// The one place on home the accent is spent: a voice nobody has heard yet.
    @ViewBuilder private func news(_ people: [PersonAsks]) -> some View {
        if let ask = people.lazy.filter({ $0.rest == nil }).flatMap(\.asks).first(where: model.unheard) {
            VStack(spacing: 14) {
                VoiceShapeView(levels: ask.levels)
                Text("\(ask.toName.fenced) answered").font(Deep.display(40)).foregroundStyle(Deep.bone).heading()
                Text(ask.question).font(Deep.body(19)).foregroundStyle(Deep.bone)
                NavigationLink(ask.hasAudio ? "Listen" : "Read it", value: Route.answer(ask)).buttonStyle(BigButton(filled: true))
                Text("Kept. You can \(ask.hasAudio ? "hear" : "read") it any time.").font(Deep.body()).foregroundStyle(Deep.boneDim)
            }
            .multilineTextAlignment(.center)
            .padding(.bottom, 20)
            .rise()
        }
    }

    @ViewBuilder private var told: some View {
        if let ask = unsent {
            VStack(alignment: .leading, spacing: 12) {
                Text("\(ask.toName.fenced) does not know about your reply yet.").font(Deep.body(19)).foregroundStyle(Deep.bone)
                SendButton(title: "Send the link", text: "\(ask.toName), it’s \(model.me). I listened to your answer and left you a reply. Tap the link to hear it. \(ask.replyLink)", onSent: { unsent = nil })
                Button("I told them myself") { unsent = nil }.buttonStyle(QuietButton())
            }
            .padding(.bottom, 16)
        }
    }

    @ViewBuilder private func list(_ people: [PersonAsks]) -> some View {
        Text("Your people").font(Deep.display(32)).foregroundStyle(Deep.bone).heading()
        if let e = model.listError {
            Text(e).font(Deep.body()).foregroundStyle(Deep.bone)
            Button("Try again") { Task { await model.loadAsks() } }.buttonStyle(BigButton())
        } else if !model.loaded { ProgressHair() }
        VStack(spacing: 0) {
            ForEach(people) { p in
                NavigationLink(value: Route.person(p.id)) {
                    HStack(spacing: 18) {
                        // Their dye, as a thread beside the name.
                        if !p.answered.isEmpty {
                            Rectangle().fill(Deep.dye(p.name)).frame(width: 3).padding(.trailing, -4).accessibilityHidden(true)
                        }
                        VoiceShapeView(levels: p.latest.levels, small: true)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(p.name.fenced).font(Deep.display(28)).foregroundStyle(Deep.bone)
                            Text(model.standing(p)).font(Deep.body()).foregroundStyle(Deep.boneDim)
                        }
                        .multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                    }
                    .padding(.vertical, 12)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isButton)
                Rectangle().fill(Deep.rule).frame(height: 1)
            }
        }
    }

    @ViewBuilder private func elsewhere(_ people: [PersonAsks]) -> some View {
        if model.locked > 0 {
            Text("\(model.locked)\(people.isEmpty ? "" : " more") \(model.locked == 1 ? "question was" : "questions were") asked from another phone or browser. Everything is safe. Open them there, or bring them here with your recovery code.")
                .font(Deep.body()).foregroundStyle(Deep.bone)
            NavigationLink("Use my recovery code", value: Route.keep).buttonStyle(BigButton())
        }
    }

    @ViewBuilder private func next(_ people: [PersonAsks]) -> some View {
        if model.loaded {
            let answered = people.flatMap(\.answered)
            if !people.contains(where: { $0.rest == nil && $0.asks.contains(where: model.unheard) }), let week = model.thisWeek {
                VStack(alignment: .leading, spacing: 12) {
                    Text("This week, you could ask \(week.name.fenced)").font(Deep.display(28)).foregroundStyle(Deep.bone).heading()
                    Text(week.question).font(Deep.body(21)).foregroundStyle(Deep.bone)
                    NavigationLink("Ask \(week.name.fenced) this", value: Route.compose(name: week.name, question: week.question)).buttonStyle(BigButton())
                }
                .padding(.vertical, 16)
            }
            NavigationLink("Ask a question", value: Route.compose(name: "", question: ""))
                .buttonStyle(BigButton(filled: !answered.contains(where: model.unheard))).padding(.top, 8)
            if EveryoneView.voices(people).count > 1 {
                NavigationLink("Hear everyone together", value: Route.everyone).buttonStyle(BigButton())
            }
            if !answered.isEmpty {
                NavigationLink("Make a book of the answers", value: Route.book).buttonStyle(BigButton())
                NavigationLink(model.code != nil ? "Your recovery code"
                    : "If you lose \(Deep.device), you lose these voices. Make a recovery code", value: Route.keep)
                    .buttonStyle(QuietButton())
                Text(answered.count == 1 ? "The water here is made from your answer. Each new one changes it."
                    : "The water here is made from your \(answered.count) answers. It is the only one like it.")
                    .font(Deep.body()).foregroundStyle(Deep.boneDim).padding(.top, 12)
            }
        }
    }

    /// Leaving, at the very bottom and quiet.
    private var foot: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button("Sign out") { model.signOut() }.buttonStyle(QuietButton(color: Deep.boneDim))
            NavigationLink("Delete my account", value: Route.deleteAccount).buttonStyle(QuietButton(color: Deep.boneDim))
        }
        .padding(.top, 48)
    }
}

// MARK: - asking

struct ComposePage: View {
    let name, question: String
    var body: some View {
        ComposeView(name: name, question: question, back: true).deepScreen()
    }
}

/// One question for one person, written and, if you like, spoken. The whole
/// screen: it scrolls, and its one button stays at the foot.
struct ComposeView<Foot: View>: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.openURL) private var openURL
    @State private var toName: String
    @State private var question: String
    @State private var why = ""
    @State private var take: Take?
    @State private var changing = false
    @State private var sending = false
    @State private var error: String?
    @State private var made: Ask?
    @State private var message = ""
    @State private var copied = false
    @State private var missing: Missing?

    private let done: (() -> Void)?
    private let back: Bool
    private let foot: Foot

    init(name: String = "", question: String = "", back: Bool = false, done: (() -> Void)? = nil, @ViewBuilder foot: () -> Foot) {
        self.done = done
        self.back = back
        self.foot = foot()
        _toName = State(initialValue: name)
        _question = State(initialValue: question)
    }

    private var name: String { toName.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var asked: String { question.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var relation: String? { model.person(name).relation ?? Questions.guess(name) }

    var body: some View {
        // The button is under the page, not over it: nothing scrolls behind it.
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if back { BackButton().padding(.bottom, -12) }
                    if let made { ready(made).transition(.opacity) } else { form.transition(.opacity) }
                    foot
                }
                .deepPage().padding(.top, back ? 0 : 16).padding(.bottom, 48)
                .animation(Deep.swap, value: made)
            }
            .pageProxy()
            if made == nil {
                PinnedButton(title: sending ? "Saving…" : "Ask this question", busy: sending, note: error) {
                    missing = name.isEmpty ? Missing(label: "Who would you like to ask?", words: "Write who you would like to\u{00A0}ask.")
                        : asked.isEmpty ? Missing(label: "Your question", words: "Write your question, or tap one of the questions below.") : nil
                    if missing == nil { Task { await send() } }
                }
            }
        }
        .onChange(of: error) { _, now in Deep.announce(now) }
    }

    // MARK: the form

    @ViewBuilder private var form: some View {
        if !back { Wordmark() }
        AskHead()
        WhoField(toName: $toName, missing: missing).onChange(of: toName) { _, _ in changing = false }
        if name.count > 1 { who }
        QuestionField(question: $question, name: name, relation: relation, missing: missing)
        if !name.isEmpty, !asked.isEmpty {
            Field(label: "Why you are asking them. You can leave this out.") {
                TextField("", text: $why, axis: .vertical).lineLimit(1...4)
                    .onChange(of: why) { _, v in if v.utf16.count > 200 { why = v.capped(200) } }
            }
            VStack(alignment: .leading, spacing: 12) {
                Text("Let \(name.fenced) hear you ask it").font(Deep.display(26)).foregroundStyle(Deep.bone).heading()
                Text("Your own voice says more than the words. You can leave this out.").font(Deep.body()).foregroundStyle(Deep.boneDim)
                SayIt(take: $take, label: "Say it aloud", maxSeconds: 60, about: asked)
            }
        }
        // "Ask this question" is pinned under the page: see `body`.
        Text("The question and the answer are encrypted on your devices. Only people with the link can open them, and we cannot.")
            .font(Deep.body()).foregroundStyle(Deep.boneDim)
    }

    /// Who they are to the asker: guessed from the word, or said once.
    @ViewBuilder private var who: some View {
        if let relation, !changing, let label = Questions.relations.first(where: { $0.id == relation })?.label {
            HStack(spacing: 14) {
                Text("\(label).").font(Deep.body()).foregroundStyle(Deep.boneDim)
                Button("Change") { changing = true }.buttonStyle(QuietButton())
            }
        } else {
            VStack(alignment: .leading, spacing: 10) {
                Text("Who are they to you?").font(Deep.body()).foregroundStyle(Deep.boneDim)
                Flow {
                    ForEach(Questions.relations) { r in
                        Choice(label: r.label, on: r.id == relation) { model.setRelation(name, r.id); changing = false; Deep.dropKeyboard() }
                    }
                }
            }
        }
    }

    private func send() async {
        Deep.dropKeyboard()
        sending = true
        error = nil
        defer { sending = false }
        do {
            let (ask, spoken) = try await model.ask(
                toName: name, question: asked, why: why.trimmingCharacters(in: .whitespacesAndNewlines), take: take)
            if take != nil, !spoken { error = "Your voice did not upload, so the link carries the written question only." }
            message = askMessage(to: ask.toName, question: ask.question, from: model.me, spoken: spoken)
            made = ask
            take = nil
        } catch let e as APIError {
            error = e.message
        } catch {
            self.error = "That did not save. Please check your connection and try again."
        }
    }

    // MARK: ready to send

    @ViewBuilder private func ready(_ ask: Ask) -> some View {
        Text("Ready for \(ask.toName.fenced)").font(Deep.display(36)).foregroundStyle(Deep.bone).heading().rise()
        if let error { Text(error).font(Deep.body()).foregroundStyle(Deep.bone) }
        Field(label: "The message. Change it so it sounds like you.") {
            TextField("", text: $message, axis: .vertical).lineLimit(3...12)
        }
        VStack(spacing: 14) {
            SendButton(title: "Send the link", text: "\(message) \(ask.link.absoluteString)", filled: true)
            Button(copied ? "Copied. Paste it into a message." : "Copy the message and link") {
                // The link carries the key, so it is not offered to other devices, and does not stay for ever.
                UIPasteboard.general.setItems([["public.utf8-plain-text": "\(message) \(ask.link.absoluteString)"]],
                                              options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(3600)])
                copied = true
                Deep.announce("Copied")
            }
            .buttonStyle(BigButton())
        }
        Text("\(ask.toName.fenced) needs no app and no account.").font(Deep.body()).foregroundStyle(Deep.boneDim)
        Text("Ask the way you would normally ask them. You can call first, or be with them when they open it. We will never message them.")
            .font(Deep.body()).foregroundStyle(Deep.bone)
        // Answering is the web page's work, so this phone opens the same link they would.
        Button("With them now? Record it together on \(Deep.device)") { openURL(ask.link) }.buttonStyle(BigButton())
        Button("Your people") { if let done { done() } else { model.path = [] } }.buttonStyle(QuietButton())
            // The walk-through test reads the link here; nobody else sees or hears it.
            .background(alignment: .topLeading) {
                if Deep.underTest {
                    Text(ask.link.absoluteString).font(.system(size: 1)).foregroundStyle(.clear)
                        .frame(width: 1, height: 1).clipped().accessibilityIdentifier("ask-link")
                }
            }
    }

}

extension ComposeView where Foot == EmptyView {
    init(name: String = "", question: String = "", back: Bool = false, done: (() -> Void)? = nil) {
        self.init(name: name, question: question, back: back, done: done) { EmptyView() }
    }
}

/// Not drawn at the accessibility sizes: the pinned button would cut it. The label above says what goes in.
private func hint(_ s: String) -> Text { Text(s).foregroundStyle(Deep.boneDim) }

/// Who the question is for. Also the first thing a newcomer sees, before any account.
struct WhoField: View {
    @EnvironmentObject private var model: AppModel
    @Binding var toName: String
    var missing: Missing? = nil
    @Environment(\.dynamicTypeSize) private var type
    private var name: String { toName.trimmingCharacters(in: .whitespacesAndNewlines) }
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Field(label: "Who would you like to ask?", missing: missing) {
                TextField("", text: $toName, prompt: type.isAccessibilitySize ? nil : hint("Their name"))
                    .autocorrectionDisabled()
                    .onChange(of: toName) { _, v in if v.utf16.count > 60 { toName = v.capped(60) } }
            }
            let known = model.people.filter { $0.rest == nil }.prefix(6)
            if name.isEmpty, !known.isEmpty {
                Flow { ForEach(known) { p in Choice(label: p.name.fenced, on: false) { toName = p.name } } }
            }
        }
    }
}

/// The question, with a few to start from while it is empty.
struct QuestionField: View {
    @Binding var question: String
    let name: String
    let relation: String?
    var missing: Missing? = nil
    /// Two to start from; the rest are one tap away, so the button stays on the first screen.
    @State private var more = false
    @Environment(\.dynamicTypeSize) private var type
    var body: some View {
        let all = Questions.about(relation)
        VStack(alignment: .leading, spacing: 6) {
            Field(label: "Your question", missing: missing) {
                TextField("", text: $question, prompt: type.isAccessibilitySize ? nil : hint("Write it as you would say it"), axis: .vertical).lineLimit((type.isAccessibilitySize ? 3 : 2)...8)
                    .onChange(of: question) { _, v in if v.utf16.count > 300 { question = v.capped(300) } }
            }
            // Under the headline at ordinary sizes: see AskHead.
            if type.isAccessibilitySize { AskHead.help.padding(.top, 10) }
            if question.isEmpty {
                VStack(spacing: 0) {
                    ForEach(all.prefix(more ? all.count : 2), id: \.self) { q in
                        Button { question = q; Deep.dropKeyboard() } label: {
                            Text(q).font(Deep.body(19)).foregroundStyle(Deep.bone).multilineTextAlignment(.leading)
                                .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading).contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        Rectangle().fill(Deep.rule).frame(height: 1)
                    }
                }
                // On the shortest iPhone the first line would rest on the pinned button's edge and read as a rule.
                .padding(.top, UIScreen.main.bounds.height <= 667 && !type.isAccessibilitySize ? -6 : 0)
                .accessibilityElement(children: .contain)
                .accessibilityLabel(name.isEmpty ? "Questions to start with" : "Questions for \(name)")
                if !more, all.count > 2 { Button("More questions") { more = true }.buttonStyle(QuietButton(height: 48)) }
            }
        }
    }
}

/// One of a few short answers.
struct Choice: View {
    let label: String
    let on: Bool
    let pick: () -> Void
    var body: some View {
        Button(action: pick) {
            Text(label).font(Deep.body()).multilineTextAlignment(.leading)
                .foregroundStyle(on ? Deep.ground : Deep.bone)
                .padding(.horizontal, 16).padding(.vertical, 8).frame(minHeight: 60)
                .background(on ? Deep.bone : .clear)
                .overlay(Rectangle().strokeBorder(Deep.bone.opacity(0.4), lineWidth: 1))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// Lays its children side by side and wraps, at any text size.
struct Flow: Layout {
    private func place(_ width: CGFloat, _ subviews: Subviews) -> (points: [CGRect], height: CGFloat) {
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0
        let rects = subviews.map { v -> CGRect in
            let s = v.sizeThatFits(ProposedViewSize(width: width, height: nil))
            if x > 0, x + s.width > width { x = 0; y += row + 8; row = 0 }
            defer { x += s.width + 8; row = max(row, s.height) }
            return CGRect(x: x, y: y, width: min(s.width, width), height: s.height)
        }
        return (rects, y + row)
    }
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? 320
        return CGSize(width: width, height: place(width, subviews).height)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (v, r) in zip(subviews, place(bounds.width, subviews).points) {
            v.place(at: CGPoint(x: bounds.minX + r.minX, y: bounds.minY + r.minY), proposal: ProposedViewSize(r.size))
        }
    }
}
