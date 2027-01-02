import SwiftUI

/// Signed out. The question comes first; the account is asked for only once
/// there is something to keep. The draft stays in memory on this device.
struct AuthView: View {
    private enum Step { case question, account, signIn }

    @EnvironmentObject private var model: AppModel
    @State private var step = Step.question
    @State private var toName = ""
    @State private var question = ""
    @State private var email = ""
    @State private var password = ""
    @State private var firstName = ""
    @State private var lastName = ""
    @State private var accepted = false
    @State private var tempToken: String?
    @State private var code = ""
    @State private var showPassword = false
    @State private var busy = false
    @State private var error: String?
    @State private var missing: Missing?
    @Environment(\.dynamicTypeSize) private var type

    private var creating: Bool { step == .account }
    private var name: String { toName.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var asked: String { question.trimmingCharacters(in: .whitespacesAndNewlines) }

    private let codeLabel = "The 6-digit code from your authenticator app"
    private var passwordLabel: String { creating ? "Choose a password (8 characters or more)" : "Password" }

    /// The first thing still to fill in, top to bottom. Nil when the button can do its work.
    private var lacking: Missing? {
        if step == .question {
            if name.isEmpty { return Missing(label: "Who would you like to ask?", words: "Write who you would like to\u{00A0}ask.") }
            if asked.isEmpty { return Missing(label: "Your question", words: "Write your question, or tap one of the questions below.") }
            return nil
        }
        if tempToken != nil { return code.count >= 6 ? nil : Missing(label: codeLabel, words: "Write the 6-digit code.") }
        if creating, firstName.isEmpty { return Missing(label: "Your first name", words: "Write your first name.") }
        if creating, lastName.isEmpty { return Missing(label: "Your last name", words: "Write your last name.") }
        if !email.contains("@") { return Missing(label: "Email", words: "Write your email address.") }
        if password.count < 8 {
            return Missing(label: passwordLabel, words: creating ? "Choose a password of 8 characters or more." : "Write your password. It has 8 characters or more.")
        }
        return nil
    }

    var body: some View {
        // The button is under the page, not over it: nothing scrolls behind it.
        VStack(spacing: 0) {
            ScrollView {
                // Close enough that the button is on the first screen of the smallest iPhone.
                VStack(alignment: .leading, spacing: 16) {
                    switch step {
                    case .question: ask
                    case .account, .signIn: account
                    }
                }
                .deepPage()
                .padding(.top, creating ? 0 : step == .question ? 16 : 48)
                .padding(.bottom, 48)
            }
            // Each step starts at its top, not where the last one was scrolled to.
            .id(step)
            .scrollDismissesKeyboard(.interactively)
            .pageProxy()
            if step == .question {
                PinnedButton(title: "Ask this question") {
                    missing = lacking
                    if missing == nil { go(.account) }
                }
            } else {
                PinnedButton(title: tempToken != nil ? "Continue" : creating ? "Keep my question" : "Sign in", busy: busy, note: error) {
                    missing = lacking
                    if missing != nil { return }
                    // The tick box cannot take the keyboard, so this one is said from here.
                    if creating, tempToken == nil, !accepted {
                        error = "Accept the terms and the privacy notice to go on."
                        return
                    }
                    Task { await submit() }
                }
            }
        }
        // Solid ground behind the clock, so scrolled text is cut clean and never blurred.
        .overlay(alignment: .top) {
            Color.clear.frame(maxWidth: .infinity).frame(height: 0).background(Deep.ground, ignoresSafeAreaEdges: .top)
        }
        .onChange(of: error) { _, now in Deep.announce(now) }
    }

    private func go(_ to: Step) {
        // The keyboard goes at once, with the page it belonged to. Sliding it away while `.id(step)` takes the
        // scroll view down left UIKit with animations it never reported as ended (two of 32 in the trace).
        UIView.performWithoutAnimation { Deep.dropKeyboard() }
        error = nil
        missing = nil
        step = to
    }

    // MARK: the question

    @ViewBuilder private var ask: some View {
        Wordmark()
        // The same words as the ask form a member sees: it is the same form.
        AskHead()
        WhoField(toName: $toName, missing: missing)
        QuestionField(question: $question, name: name, relation: Questions.guess(name), missing: missing)
        // "Ask this question" is pinned under the page: see `body`.
        Button("I already have an account") { go(.signIn) }
            .buttonStyle(QuietButton(color: Deep.boneDim))
    }

    // MARK: the account, new or known

    @ViewBuilder private var account: some View {
        if creating {
            // The way back is where it is on every other screen: top left.
            Button("Back") { go(.question) }.buttonStyle(QuietButton(color: Deep.boneDim)).padding(.bottom, -4)
            // At the accessibility sizes the headline takes the room: the question is one "Back" away.
            if !type.isAccessibilitySize {
                Text("“\(asked)”").font(Deep.body(20)).foregroundStyle(Deep.bone)
                    .accessibilityLabel("Your question for \(name): \(asked)")
            }
        }
        Text(creating ? "Now somewhere for the answer to come back to." : "Welcome back.")
            // The same cap as AskHead: the longest word stays whole on the narrowest iPhone.
            .font(Deep.display(34)).dynamicTypeSize(...DynamicTypeSize.accessibility1).lineLimit(4).minimumScaleFactor(0.75).foregroundStyle(Deep.bone).heading().rise()

        if tempToken != nil {
            Field(label: codeLabel, missing: missing) {
                TextField("", text: $code).keyboardType(.numberPad).textContentType(.oneTimeCode)
            }
        } else {
            if creating {
                Field(label: "Your first name", missing: missing) { TextField("", text: $firstName).textContentType(.givenName) }
                Field(label: "Your last name", missing: missing) { TextField("", text: $lastName).textContentType(.familyName) }
            }
            Field(label: "Email", missing: missing) {
                TextField("", text: $email).keyboardType(.emailAddress).textContentType(.username)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
            }
            Field(label: passwordLabel, missing: missing) {
                Group {
                    if showPassword {
                        TextField("", text: $password).textInputAutocapitalization(.never).autocorrectionDisabled()
                    } else {
                        SecureField("", text: $password)
                    }
                }
                .textContentType(Deep.underTest ? nil : creating ? .newPassword : .password)
            }
            Button(showPassword ? "Hide password" : "Show password") { showPassword.toggle() }
                .buttonStyle(QuietButton(color: Deep.boneDim))
            if creating {
                HStack(alignment: .center, spacing: 14) {
                    Button { tick() } label: { TickBox(on: accepted).frame(width: 28, height: 48).contentShape(Rectangle()) }
                        .buttonStyle(.plain)
                        .accessibilityLabel("I accept the terms and the privacy notice")
                        .accessibilityValue(accepted ? "Ticked" : "Not ticked")
                    // The words tick it too; the two links in them still open.
                    Text(Deep.linked("I accept the [terms](https://heirloom.blue/terms) and the [privacy notice](https://heirloom.blue/privacy)."))
                        .font(Deep.body()).foregroundStyle(Deep.boneDim)
                        .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading).contentShape(Rectangle())
                        .onTapGesture { tick() }
                }
            }
        }

        // The main button, and anything that went wrong, are pinned under the page: see `body`.
        if tempToken != nil {
            // The code step must have a way back: wrong account, or the code ran out.
            Button("Start again") {
                tempToken = nil
                code = ""
                error = nil
            }
            .buttonStyle(QuietButton(color: Deep.boneDim))
        } else if !creating {
            Link("I forgot my password", destination: URL(string: "https://heirloom.blue/forgot-password")!)
                .buttonStyle(QuietButton(color: Deep.boneDim))
            Button("I am new here") { go(.question) }.buttonStyle(QuietButton(color: Deep.boneDim))
        }
    }

    /// The last thing on the form: the keyboard goes, so the whole of it and the button are in view.
    private func tick() { accepted.toggle(); Deep.dropKeyboard() }

    private func submit() async {
        busy = true
        error = nil
        defer { busy = false }
        do {
            if let temp = tempToken {
                try await API.shared.verifyTwoFactor(tempToken: temp, code: code)
            } else if creating {
                try await API.shared.signUp(email: email.trimmingCharacters(in: .whitespaces), password: password,
                                            firstName: firstName, lastName: lastName)
                // Straight on to the ask form, with what they wrote already in it.
                model.compose(name, asked)
            } else if let temp = try await API.shared.signIn(email: email.trimmingCharacters(in: .whitespaces), password: password) {
                tempToken = temp
                return
            }
            password = ""
            await model.didSignIn()
        } catch let e as APIError {
            error = e.message
        } catch {
            self.error = "We could not reach Heirloom. Please check your connection and try again."
        }
    }
}
