import SwiftUI

extension Ask {
    /// The answer, opened when it is about to be played.
    var voice: VoiceItem {
        let (token, key) = (token, key)
        return VoiceItem(id: id, levels: levels, water: token) { try AskCrypto.open(try await API.shared.sealedAudio(token), key: key) }
    }
}

/// Everyone's voices in one go, oldest first, as a story runs.
struct EveryoneView: View {
    @EnvironmentObject private var model: AppModel
    @State private var at = 0

    /// Anything kept between two people stays out, and so does anyone at rest.
    static func voices(_ people: [PersonAsks]) -> [Ask] {
        people.filter { $0.rest == nil }.flatMap(\.answered).filter { $0.hasAudio && !$0.justUs }
            .sorted { ($0.answeredAt ?? "") < ($1.answeredAt ?? "") }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                BackButton()
                let list = Self.voices(model.people)
                if let now = list.indices.contains(at) ? list[at] : list.first {
                    Text("Everyone together").font(Deep.display(26)).foregroundStyle(Deep.bone).heading()
                    Text(now.toName.fenced).font(Deep.display(48)).foregroundStyle(Deep.bone)
                    Text(now.question).font(Deep.body(19)).foregroundStyle(Deep.bone)
                    VoicePlayerView(items: list.map(\.voice), play: list.count > 1 ? "Hear all \(list.count)" : "Listen", filled: true, onItem: { at = $0 })
                } else {
                    Text("When people answer aloud, you can hear them together here.").font(Deep.body()).foregroundStyle(Deep.bone)
                }
            }
            .deepPage().padding(.bottom, 48)
        }
        .deepScreen()
    }
}

/// One person: their answers, what is still open, and how to leave them in
/// peace. Someone who has died is kept and never chased: no waiting, no
/// suggestions, and heard only when they are chosen.
struct PersonView: View {
    @EnvironmentObject private var model: AppModel
    /// Any one of their questions.
    let id: String
    @State private var name = ""
    @State private var opened = false
    @State private var settling = false
    @State private var showRemovals = false
    @State private var removing: String?
    @State private var failed = false

    /// By their name once it is known, so that removing a question does not lose the person.
    private var person: PersonAsks? {
        model.people.first { p in p.asks.contains { $0.id == id } || (!name.isEmpty && Remembered.key(p.name) == Remembered.key(name)) }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                BackButton()
                if let p = person {
                    if p.died && !opened && !p.answered.isEmpty { gently(p) } else { page(p) }
                } else {
                    Text("This is not here any more.").font(Deep.body(19)).foregroundStyle(Deep.bone)
                    Button("Your people") { model.path = [] }.buttonStyle(BigButton())
                }
            }
            .deepPage().padding(.bottom, 48)
        }
        .deepScreen()
        .onAppear { name = person?.name ?? "" }
    }

    /// The first screen for someone who has died. Nothing sounds, and nothing is shown at once.
    @ViewBuilder private func gently(_ p: PersonAsks) -> some View {
        Text("\(p.name.fenced)’s voice").font(Deep.display(36)).foregroundStyle(Deep.bone).heading().padding(.top, 24)
        Group {
            if let last = p.answered.first(where: \.hasAudio) ?? p.answered.first {
                Text("This is a recording of \(p.name.fenced), made on \(shortDay(Book.date(last.answeredAt ?? ""))), answering: “\(last.question)”")
            }
            Text("Hearing it may bring up a lot. You can stop at any time, and it will be here whenever you want it.")
        }
        .font(Deep.body(19)).foregroundStyle(Deep.bone)
        Button("Go on") { opened = true }.buttonStyle(BigButton())
        Button("Not now") { model.path = [] }.buttonStyle(BigButton())
    }

    @ViewBuilder private func page(_ p: PersonAsks) -> some View {
        let answered = p.answered
        let spoken = answered.filter(\.hasAudio)
        Text(p.name.fenced).font(Deep.display(52)).minimumScaleFactor(0.6).foregroundStyle(Deep.bone).heading()
            .multilineTextAlignment(.center).frame(maxWidth: .infinity).rise()
        if spoken.count > 1 {
            VoicePlayerView(items: spoken.reversed().map(\.voice), play: "Hear all \(spoken.count)", filled: !p.died)
        } else if answered.isEmpty { VoiceShapeView() }

        ForEach(answered) { a in
            if spoken.count > 1 || a != answered[0] { Divide() }
            HStack(alignment: .top, spacing: 18) {
                VoiceShapeView(levels: a.levels, small: true)
                VStack(alignment: .leading, spacing: 4) {
                    Text(a.question).font(Deep.display(24)).foregroundStyle(Deep.bone).heading()
                    Text(shortDay(Book.date(a.answeredAt ?? ""))
                        + (a.replies > 0 ? ", \(a.replies) \(a.replies == 1 ? "reply" : "replies")" : "")
                        + (a.justUs ? ". Kept between you" : ""))
                        .font(Deep.body()).foregroundStyle(Deep.boneDim)
                    NavigationLink(model.unheard(a) ? "New. Hear it" : a.hasAudio ? "Listen" : "Read it", value: Route.answer(a))
                        .buttonStyle(QuietButton())
                }
            }
        }

        if !p.died {
            ForEach(p.asks.filter { $0.answeredAt == nil }) { a in
                Divide()
                waiting(a, p)
                removal(a)
            }
        }

        Divide()
        if p.rest == nil {
            NavigationLink("Ask \(p.name.fenced) another question", value: Route.compose(name: p.name, question: ""))
                // Second to "Hear all" when that is there: a screen has one filled button.
                .buttonStyle(BigButton(filled: spoken.count <= 1 || p.died))
        }
        peace(p)
        if !answered.isEmpty {
            Divide()
            Button("Remove an answer") { showRemovals.toggle() }.buttonStyle(QuietButton(color: Deep.boneDim))
                .accessibilityValue(showRemovals ? "Open" : "Closed")
            if showRemovals {
                ForEach(answered) { a in
                    Text(a.question).font(Deep.body(19)).foregroundStyle(Deep.bone)
                    removal(a)
                }
            }
        }
    }

    @ViewBuilder private func waiting(_ a: Ask, _ p: PersonAsks) -> some View {
        let who = p.name.fenced
        Text(a.question).font(Deep.display(24)).foregroundStyle(Deep.bone).heading()
        if a.outcome == "declined" {
            say("\(who) would rather not answer this one. That can happen with any question. You could ask something lighter another day, or just say hello.")
        } else if a.outcome == "taken_back" {
            say("\(who) took this answer back.")
        } else if model.marked("resting", a) || p.rest != nil {
            say("Resting. The link still works if \(who) ever wants to answer.")
        } else {
            let late = a.late()
            say(late ? "No answer here yet. Messages get missed, and some questions take time. It can mean busy, unsure, or no. It may help to ask in person or on a call."
                : "Asked \(shortDay(a.createdAt)). There is a place here for \(who)’s voice.")
            SendButton(title: "Send the link", text: askMessage(to: p.name, question: a.question, from: model.me, spoken: false) + " " + a.link.absoluteString)
            if late {
                Button("Let this one rest") { model.setMark("resting", a) }.buttonStyle(QuietButton())
                Link("Record it together, next time you are with them", destination: a.link).buttonStyle(QuietButton())
            }
        }
    }

    private func say(_ s: String) -> some View { Text(s).font(Deep.body()).foregroundStyle(Deep.bone) }

    @ViewBuilder private func removal(_ a: Ask) -> some View {
        if removing == a.id {
            say("Remove this question? The link stops working, and anything recorded for it is deleted for everyone.")
            Button("Keep it") { removing = nil }.buttonStyle(BigButton())
            Button("Yes, remove it") {
                failed = false
                Task { do { try await model.remove(a); removing = nil } catch { failed = true } }
            }
            .buttonStyle(BigButton())
            if failed { Text("That did not work. Please check your connection and try again.").font(Deep.body()).foregroundStyle(Deep.bone) }
        } else {
            Button("Remove") { removing = a.id; failed = false }.buttonStyle(QuietButton(color: Deep.boneDim))
        }
    }

    /// Stopping, for whatever reason, and starting again.
    @ViewBuilder private func peace(_ p: PersonAsks) -> some View {
        let who = p.name.fenced
        if p.rest != nil {
            Button(p.died ? "Undo “\(who) has died”" : "Start asking \(who) again") { model.setRest(p.name, nil) }.buttonStyle(QuietButton())
        } else if settling {
            say("Heirloom will stop waiting for \(who) and stop suggesting questions. They will not play when you hear everyone together. Nothing is deleted, nobody is told, and you can undo it.")
            Button("\(who) has died") { settle(p, "died") }.buttonStyle(BigButton())
            Button("I would like a rest from asking") { settle(p, "quiet") }.buttonStyle(BigButton())
            Button("Never mind") { settling = false }.buttonStyle(QuietButton())
        } else {
            Button("Stop asking \(who)") { settling = true }.buttonStyle(QuietButton())
        }
    }

    private func settle(_ p: PersonAsks, _ rest: String) {
        opened = true // they are already here: the gentle screen is for the next visit
        settling = false
        model.setRest(p.name, rest)
    }
}

/// The recovery code: making one, reading it, or bringing voices back with it.
struct KeepView: View {
    @EnvironmentObject private var model: AppModel
    /// A code was already made on another device. Nil until that is known.
    @State private var elsewhere: Bool?
    @State private var typed = ""
    @State private var busy = false
    @State private var note: String?
    /// "I lost my code" was tapped, and not yet confirmed.
    @State private var lost = false
    @State private var missing: Missing?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                BackButton()
                Text("Keep your voices safe").font(Deep.display(36)).foregroundStyle(Deep.bone).heading()
                Group {
                    if let code = model.code { have(code) }
                    else if let elsewhere { if elsewhere { bringBack } else { make } }
                    else if note == nil { ProgressHair() }
                }
                .font(Deep.body(19)).foregroundStyle(Deep.bone)
                if busy { ProgressHair() }
                if let note { Text(note).font(Deep.body(19)).foregroundStyle(Deep.bone) }
            }
            .deepPage().padding(.bottom, 48)
        }
        .deepScreen()
        .onChange(of: note) { _, now in Deep.announce(now) }
        // Again whenever the code goes: it may have stopped working while this was open.
        .task(id: model.code == nil) { if model.code == nil { await look() } }
    }

    private func look() async {
        do { elsewhere = try await API.shared.backup().blob != nil } catch {
            note = "This could not be checked. Please look at your connection and open this screen again."
        }
    }

    @ViewBuilder private func have(_ code: String) -> some View {
        Text("Your recovery code").font(Deep.display(26)).heading()
        // Two lines of three groups, on solid ground: water behind it would cost a letter.
        // The hyphens are not shown; the copied code keeps them.
        let groups = code.split(separator: "-")
        Text([groups.prefix(3), groups.dropFirst(3)].map { $0.joined(separator: " ") }.joined(separator: "\n"))
            .font(Deep.code(24)).tracking(1.5).lineSpacing(10).lineLimit(2).minimumScaleFactor(0.5)
            .padding(.horizontal, 16).padding(.vertical, 20)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Deep.ground)
            .textSelection(.enabled)
            // Letter by letter, or a screen reader makes words of it.
            .accessibilityLabel(code.map(String.init).joined(separator: " "))
            .privacySensitive()
        Text("Write it down, or save a picture of it, somewhere that is not \(Deep.device). On a new phone, sign in and type it here, and every voice comes back.")
        Text("We cannot see this code and cannot find it for you. Anyone who has it and your password can hear everything.").foregroundStyle(Deep.bone)
        Button("Copy the code") {
            UIPasteboard.general.setItems([["public.utf8-plain-text": code]], options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(600)])
            note = "Copied. Paste it somewhere safe in the next ten minutes."
        }
        .buttonStyle(BigButton())
    }

    @ViewBuilder private var bringBack: some View {
        Text("Bring your voices back").font(Deep.display(26)).heading()
        Text("You made a recovery code on another phone or computer. Type it here.")
        Field(label: "Recovery code", missing: missing) {
            TextField("", text: $typed, axis: .vertical).textInputAutocapitalization(.characters).autocorrectionDisabled()
        }
        Button("Open my voices") {
            missing = typed.count < 24 ? Missing(label: "Recovery code", words: "Type the whole recovery code. It is 24 letters and numbers.") : nil
            if missing == nil { run {
                note = try await model.openBackup(typed) ? "Your voices are back on \(Deep.device)."
                    : "That code did not open your voices. Check each letter and try again."
            } }
        }
        .buttonStyle(BigButton(filled: true)).disabled(busy)
        if lost {
            Text("Make a new code? The old one stops working, and the new one covers only what \(Deep.device) can open. Bring back what you can first.")
            Button("Not yet") { lost = false }.buttonStyle(BigButton())
            Button("Yes, make a new code") { run { try await model.startBackup(replace: true); lost = false } }.buttonStyle(BigButton()).disabled(busy)
        } else {
            Button("I lost my code. Make a new one") { lost = true }.buttonStyle(QuietButton())
        }
    }

    @ViewBuilder private var make: some View {
        Text("Make a recovery code").font(Deep.display(26)).heading()
        Text("Only \(Deep.device) can open the answers you were given. If you lose it, this code brings them back. It takes a minute.")
        if model.locked > 0 {
            Text("To bring in what you asked from another phone or browser, make the code there and type it here.")
        }
        Button("Make my code") { run { try await model.startBackup() } }.buttonStyle(BigButton(filled: true)).disabled(busy)
    }

    private func run(_ what: @escaping () async throws -> Void) {
        busy = true
        note = nil
        Task {
            defer { busy = false }
            do { try await what() } catch let e as APIError where e.status == 409 {
                // Another device was first. Its code is the one to use.
                note = "Another phone or computer saved a copy just now. Please try again."
                await look()
            } catch where model.code != nil {
                note = "The connection dropped. Write the code down; it will start working the next time you open Heirloom with a signal."
            } catch { note = "That did not work. Please check your connection and try again." }
        }
    }
}
