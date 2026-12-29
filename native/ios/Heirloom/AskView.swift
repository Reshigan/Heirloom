import SwiftUI

/// Home: an answer not yet heard leads; then ask a question, share its link,
/// and see the questions already asked.
struct AskView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.openURL) private var openURL
    @State private var toName = ""
    @State private var question = ""
    @State private var prompts: [StarterPrompts.Prompt] = []
    @State private var prompt = 0
    @State private var sending = false
    @State private var error: String?
    @State private var made: Ask?
    @State private var copied = false
    @State private var arming: String?

    private var ready: Bool {
        !toName.trimmingCharacters(in: .whitespaces).isEmpty && question.trimmingCharacters(in: .whitespaces).count >= 3
    }

    var body: some View {
        GeometryReader { space in
            ScrollView {
                // 840 and wider (tablets, unfolded phones): asking on the left,
                // the questions on the right.
                if space.size.width >= 840 {
                    VStack(alignment: .leading, spacing: 0) {
                        HStack(alignment: .top, spacing: 48) {
                            VStack(alignment: .leading, spacing: 20) { news; asking }
                                .frame(maxWidth: 560, alignment: .leading)
                            VStack(alignment: .leading, spacing: 20) { list }.padding(.top, 16)
                                .frame(maxWidth: 560, alignment: .leading)
                        }
                        foot
                    }
                    .padding(.horizontal, 32).padding(.bottom, 32)
                    .frame(maxWidth: .infinity)
                } else {
                    VStack(alignment: .leading, spacing: 20) {
                        news
                        asking
                        Rectangle().fill(Deep.rule).frame(height: 1).padding(.top, 20)
                        list
                        foot
                    }
                    .deepPage()
                    .padding(.bottom, 32)
                }
            }
        }
        .deepScreen()
        .refreshable { await model.loadAsks() }
        .onChange(of: error) { _, now in Deep.announce(now) }
        .onChange(of: model.listError) { _, now in Deep.announce(now) }
        // "Ask Gogo another question", from an answer or from the reminder.
        .onChange(of: model.askName, initial: true) { _, name in
            guard let name else { return }
            toName = name
            made = nil
            model.askName = nil
        }
        .task {
            if prompts.isEmpty { prompts = ((try? await API.shared.starterPrompts()) ?? []).shuffled() }
        }
    }

    // MARK: an answer is waiting

    /// The one place on home the accent is spent: a voice nobody has heard yet.
    @ViewBuilder private var news: some View {
        ForEach(model.unheard) { ask in
            VStack(alignment: .leading, spacing: 12) {
                Text("\(ask.toName) answered").font(Deep.display(34)).foregroundStyle(Deep.bone).heading()
                Text(ask.question).font(Deep.body(18)).foregroundStyle(Deep.boneDim).lineSpacing(4)
                NavigationLink(value: Route.answer(ask)) { Text(ask.hasAudio ? "Listen" : "Read") }
                    .buttonStyle(PrimaryButton(filled: true)).padding(.top, 4)
            }
            .padding(.top, 20).padding(.bottom, 12)
            .rise()
        }
    }

    private var asking: some View {
        VStack(alignment: .leading, spacing: 20) {
            Text(made.map { "Ready for \($0.toName)" } ?? "Ask someone a question")
                .font(Deep.display(28)).foregroundStyle(Deep.bone).padding(.top, 16).heading().rise()
            Group {
                if let made, let link = made.link {
                    shareCard(made, link).transition(.opacity)
                } else {
                    form.transition(.opacity)
                }
            }
            .animation(Deep.swap, value: made)
        }
    }

    // MARK: the form

    @ViewBuilder private var form: some View {
        Field(label: "Who are you asking?") {
            TextField("", text: $toName, prompt: Text("Mom, Grandpa Joe, Aunt Lindiwe").foregroundStyle(Deep.bone.opacity(0.5)))
                .onChange(of: toName) { _, v in if v.utf16.count > 60 { toName = v.capped(60) } }
        }
        if !model.people.isEmpty {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(model.people, id: \.self) { name in
                        Button(name) { toName = name }
                            .font(Deep.body(17))
                            .foregroundStyle(Deep.bone)
                            .padding(.horizontal, 14).frame(minHeight: 48)
                            .overlay(Rectangle().stroke(Deep.bone.opacity(toName == name ? 0.9 : 0.3), lineWidth: 1))
                    }
                }
            }
        }
        Field(label: "Your question") {
            TextField("", text: $question, axis: .vertical).lineLimit(1...6)
                .onChange(of: question) { _, v in if v.utf16.count > 300 { question = v.capped(300) } }
        }
        // One suggestion at a time, quiet; "Another" turns to the next.
        if !prompts.isEmpty {
            let text = prompts[prompt % prompts.count].prompt_text
            VStack(alignment: .leading, spacing: 0) {
                Text(text).font(Deep.italic(17)).foregroundStyle(Deep.boneDim).lineSpacing(3)
                    .id(text).transition(.opacity)
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 24) { starterActions(text) }
                    VStack(alignment: .leading, spacing: 0) { starterActions(text) }
                }
            }
            .animation(Deep.swap, value: prompt)
        }
        if let error { Text(error).font(Deep.body(17)).foregroundStyle(Deep.warm) }
        if sending { ProgressHair() }
        Button("Get the link") { Task { await send() } }
            .buttonStyle(PrimaryButton())
            .disabled(!ready || sending)
        Text("They get a link, tap it, and talk. No account, nothing to install. Only people with the link can open the answer, and we cannot.")
            .font(Deep.body(16)).foregroundStyle(Deep.boneDim).lineSpacing(4)
    }

    @ViewBuilder private func starterActions(_ text: String) -> some View {
        Button("Use this question") { question = text.capped(300) }.buttonStyle(QuietButton(color: Deep.boneDim))
        Button("Another") { prompt += 1 }.buttonStyle(QuietButton(color: Deep.boneDim))
    }

    private func send() async {
        sending = true
        error = nil
        defer { sending = false }
        do {
            made = try await model.ask(toName: toName.trimmingCharacters(in: .whitespaces),
                                       question: question.trimmingCharacters(in: .whitespaces))
            question = ""
            copied = false
        } catch let e as APIError {
            error = e.message
        } catch {
            self.error = "That did not send. Please check your connection and try again."
        }
    }

    // MARK: after asking

    @ViewBuilder private func shareCard(_ ask: Ask, _ link: URL) -> some View {
        let message = "I have a question for you. Tap this and just talk: \(link.absoluteString)"
        // What the relative will see when they open it.
        VStack(alignment: .leading, spacing: 10) {
            Text("What \(ask.toName) will see").font(Deep.label).tracking(2).textCase(.uppercase).foregroundStyle(Deep.boneDim)
            Text("\(model.firstName.isEmpty ? "Someone in your family" : model.firstName) has a question for you.")
                .font(Deep.body(16)).foregroundStyle(Deep.boneDim)
            Text(ask.question).font(Deep.display(24)).foregroundStyle(Deep.bone)
            Text("Tap the link and just talk. No account, nothing to install.")
                .font(Deep.body(16)).foregroundStyle(Deep.boneDim)
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(Rectangle().stroke(Deep.bone.opacity(0.3), lineWidth: 1))
        .accessibilityElement(children: .combine)
        .rise()
        // The app itself, never wa.me: a web address would hand the link's key
        // to WhatsApp's server whenever the app is not installed.
        if UIApplication.shared.canOpenURL(URL(string: "whatsapp://send")!) {
            Button("Send on WhatsApp") {
                var c = URLComponents(string: "whatsapp://send")!
                c.queryItems = [URLQueryItem(name: "text", value: message)]
                if let url = c.url { openURL(url) }
            }
            .buttonStyle(PrimaryButton())
            ShareLink(item: message) { Text("Send another way") }.buttonStyle(QuietButton())
        } else {
            ShareLink(item: message) { Text("Send the link").frame(maxWidth: .infinity) }
                .buttonStyle(PrimaryButton())
        }
        Text("We will tell you here when \(ask.toName) answers.")
            .font(Deep.body(17)).foregroundStyle(Deep.boneDim)
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 24) { afterActions(link) }
            VStack(alignment: .leading, spacing: 0) { afterActions(link) }
        }
        // The walk-through test reads the link here; nobody else sees or hears it.
        .background(alignment: .topLeading) {
            if Deep.underTest {
                Text(link.absoluteString).font(.system(size: 1)).foregroundStyle(.clear)
                    .frame(width: 1, height: 1).clipped().accessibilityIdentifier("ask-link")
            }
        }
    }

    @ViewBuilder private func afterActions(_ link: URL) -> some View {
        Button(copied ? "Copied" : "Copy the link") {
            UIPasteboard.general.string = link.absoluteString
            copied = true
            Deep.announce("Link copied")
        }
        .buttonStyle(QuietButton(color: Deep.boneDim))
        Button("Ask another question") { made = nil }.buttonStyle(QuietButton(color: Deep.boneDim))
    }

    // MARK: the list

    @ViewBuilder private var list: some View {
        Text("Your questions").font(Deep.display(24)).foregroundStyle(Deep.bone).heading()
        if model.asks.contains(where: { $0.answeredAt != nil && $0.key != nil }) {
            NavigationLink("Make them into a book to print or keep", value: Route.book)
                .buttonStyle(QuietButton())
        }
        if model.loadingAsks { ProgressHair() }
        if let e = model.listError { Text(e).font(Deep.body(17)).foregroundStyle(Deep.warm) }
        if model.asks.isEmpty && !model.loadingAsks && model.listError == nil {
            HowItWorks()
        }
        ForEach(model.asks) { ask in
            VStack(alignment: .leading, spacing: 6) {
                if ask.key == nil {
                    Text("Asked on another device. Open it there.").font(Deep.body(17)).foregroundStyle(Deep.boneDim)
                } else {
                    Text(ask.question).font(Deep.body(19)).foregroundStyle(Deep.bone)
                    Text(status(ask)).font(Deep.body(16)).foregroundStyle(Deep.boneDim)
                }
                // Side by side where they fit; stacked at large text sizes.
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 24) { actions(ask) }
                    VStack(alignment: .leading, spacing: 0) { actions(ask) }
                }
                if arming == ask.id {
                    Text("The link stops working and any recording is deleted.")
                        .font(Deep.body(15)).foregroundStyle(Deep.boneDim)
                }
            }
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .overlay(alignment: .bottom) { Rectangle().fill(Deep.rule).frame(height: 1) }
            .transition(.opacity)
        }
        .animation(Deep.swap, value: model.asks)
        // An armed Remove does not wait for ever for a stray tap.
        .task(id: arming) {
            guard arming != nil else { return }
            try? await Task.sleep(for: .seconds(6))
            if !Task.isCancelled { arming = nil }
        }
    }

    /// Leaving, at the very bottom and quiet: never under a question.
    private var foot: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 24) { footActions }
            VStack(alignment: .leading, spacing: 0) { footActions }
        }
        .padding(.top, 72)
    }

    @ViewBuilder private var footActions: some View {
        Button("Sign out") { model.signOut() }.buttonStyle(QuietButton(color: Deep.boneDim))
        NavigationLink("Delete my account", value: Route.deleteAccount).buttonStyle(QuietButton(color: Deep.boneDim))
    }

    @ViewBuilder private func actions(_ ask: Ask) -> some View {
        if ask.key != nil, ask.answeredAt != nil {
            // Warm until it has been heard; bone after.
            NavigationLink(ask.hasAudio ? "Listen" : "Read", value: Route.answer(ask))
                .buttonStyle(QuietButton(color: model.heard.contains(ask.id) ? Deep.bone : Deep.warm))
        } else if ask.canSendAgain(), let link = ask.link {
            ShareLink(item: "I have a question for you. Tap this and just talk: \(link.absoluteString)") { Text("Send again") }
                .buttonStyle(QuietButton())
        }
        Button(arming == ask.id ? "Tap again to remove" : "Remove") {
            if arming == ask.id {
                arming = nil
                Task { await model.remove(ask) }
            } else {
                arming = ask.id
                Deep.announce("Tap again to remove. The link stops working and any recording is deleted.")
            }
        }
        .buttonStyle(QuietButton(color: Deep.boneDim))
        if arming == ask.id {
            Button("Keep it") { arming = nil }.buttonStyle(QuietButton())
        }
    }

    private func status(_ ask: Ask) -> String {
        guard ask.answeredAt != nil else { return ask.waiting() }
        switch ask.replies {
        case 0: return "\(ask.toName) answered"
        case 1: return "\(ask.toName) answered · 1 reply"
        default: return "\(ask.toName) answered · \(ask.replies) replies"
        }
    }
}
