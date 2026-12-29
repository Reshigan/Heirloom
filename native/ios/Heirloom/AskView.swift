import SwiftUI

/// Home: ask a question, share its link, and see the questions already asked.
struct AskView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.openURL) private var openURL
    @State private var toName = ""
    @State private var question = ""
    @State private var prompts: [StarterPrompts.Prompt] = []
    @State private var sending = false
    @State private var error: String?
    @State private var made: Ask?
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
                    HStack(alignment: .top, spacing: 48) {
                        asking.frame(maxWidth: 560, alignment: .leading)
                        VStack(alignment: .leading, spacing: 20) { list }.padding(.top, 16)
                            .frame(maxWidth: 560, alignment: .leading)
                    }
                    .padding(.horizontal, 32).padding(.bottom, 48)
                    .frame(maxWidth: .infinity)
                } else {
                    VStack(alignment: .leading, spacing: 20) {
                        asking
                        Rectangle().fill(Deep.rule).frame(height: 1).padding(.top, 20)
                        list
                    }
                    .deepPage()
                    .padding(.bottom, 48)
                }
            }
        }
        .background(Deep.ground.ignoresSafeArea())
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await model.loadAsks() }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Sign out") { model.signOut() }.buttonStyle(QuietButton(color: Deep.boneDim))
            }
        }
        .toolbarBackground(Deep.ground, for: .navigationBar)
        .onChange(of: error) { _, now in Deep.announce(now) }
        .onChange(of: model.listError) { _, now in Deep.announce(now) }
        .task {
            if prompts.isEmpty { prompts = Array(((try? await API.shared.starterPrompts()) ?? []).prefix(4)) }
        }
    }

    private var asking: some View {
        VStack(alignment: .leading, spacing: 20) {
            Text("Ask someone a question").font(Deep.display(32)).foregroundStyle(Deep.bone).padding(.top, 16).heading().rise()
            Text("They get a link, tap it, and talk. No account, nothing to install. Only people with the link can open the answer, and we cannot.")
                .font(Deep.body()).foregroundStyle(Deep.boneDim).lineSpacing(5).rise(1)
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
                            .foregroundStyle(toName == name ? Deep.warm : Deep.bone)
                            .padding(.horizontal, 14).frame(minHeight: 48)
                            .overlay(Rectangle().stroke(toName == name ? Deep.warm : Deep.bone.opacity(0.3), lineWidth: 1))
                    }
                }
            }
        }
        Field(label: "Your question") {
            TextField("", text: $question, axis: .vertical).lineLimit(2...6)
                .onChange(of: question) { _, v in if v.utf16.count > 300 { question = v.capped(300) } }
        }
        if !prompts.isEmpty {
            Text("Or start with one of these:").font(Deep.body(16)).foregroundStyle(Deep.boneDim)
            ForEach(prompts) { p in
                Button { question = p.prompt_text.capped(300) } label: {
                    Text(p.prompt_text).font(Deep.body(17)).foregroundStyle(Deep.warm)
                        .multilineTextAlignment(.leading).frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
                }
            }
        }
        if let error { Text(error).font(Deep.body(17)).foregroundStyle(Deep.warm) }
        if sending { ProgressHair() }
        Button("Get the link") { Task { await send() } }
            .buttonStyle(PrimaryButton())
            .disabled(!ready || sending)
    }

    private func send() async {
        sending = true
        error = nil
        defer { sending = false }
        do {
            made = try await model.ask(toName: toName.trimmingCharacters(in: .whitespaces),
                                       question: question.trimmingCharacters(in: .whitespaces))
            question = ""
        } catch let e as APIError {
            error = e.message
        } catch {
            self.error = "That did not send. Please check your connection and try again."
        }
    }

    // MARK: after asking

    @ViewBuilder private func shareCard(_ ask: Ask, _ link: URL) -> some View {
        let message = "I have a question for you. Tap this and just talk: \(link.absoluteString)"
        Text("Your question for \(ask.toName) is ready. Send them the link.")
            .font(Deep.body(19)).foregroundStyle(Deep.bone)
        // What the relative will see when they open it.
        VStack(alignment: .leading, spacing: 10) {
            Text("What \(ask.toName) will see").font(Deep.label).tracking(2).textCase(.uppercase).foregroundStyle(Deep.warm)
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
        }
        ShareLink(item: message) {
            Text("Share another way").frame(maxWidth: .infinity)
        }
        .buttonStyle(PrimaryButton())
        Text(link.absoluteString).font(Deep.label).foregroundStyle(Deep.boneDim).textSelection(.enabled)
            .accessibilityIdentifier("ask-link")
        Text("Keep this link. The answer opens on this device, or anywhere the whole link is opened.")
            .font(Deep.body(16)).foregroundStyle(Deep.boneDim)
        Button("Ask another question") { made = nil }.buttonStyle(QuietButton(color: Deep.warm))
    }

    // MARK: the list

    @ViewBuilder private var list: some View {
        Text("Your questions").font(Deep.display(22)).foregroundStyle(Deep.bone).heading()
        if model.asks.contains(where: { $0.answeredAt != nil && $0.key != nil }) {
            NavigationLink("Make them into a book to print or keep") { BookView() }
                .buttonStyle(QuietButton(color: Deep.warm))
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
        NavigationLink("Delete my account") { DeleteAccountView() }
            .buttonStyle(QuietButton(color: Deep.boneDim)).padding(.top, 24)
    }

    @ViewBuilder private func actions(_ ask: Ask) -> some View {
        if ask.key != nil, ask.answeredAt != nil {
            NavigationLink("Open the answer") { AnswerView(ask: ask) }.buttonStyle(QuietButton(color: Deep.warm))
        } else if let link = ask.link {
            ShareLink(item: "I have a question for you. Tap this and just talk: \(link.absoluteString)") { Text("Send again") }
                .buttonStyle(QuietButton(color: Deep.warm))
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
            Button("Keep it") { arming = nil }.buttonStyle(QuietButton(color: Deep.warm))
        }
    }

    private func status(_ ask: Ask) -> String {
        guard ask.answeredAt != nil else { return "Waiting for \(ask.toName)" }
        switch ask.replies {
        case 0: return "\(ask.toName) answered"
        case 1: return "\(ask.toName) answered · 1 reply"
        default: return "\(ask.toName) answered · \(ask.replies) replies"
        }
    }
}
