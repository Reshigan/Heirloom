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

    private var creating: Bool { step == .account }
    private var name: String { toName.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var asked: String { question.trimmingCharacters(in: .whitespacesAndNewlines) }

    private var ready: Bool {
        if tempToken != nil { return code.count >= 6 }
        let base = email.contains("@") && password.count >= 8
        return creating ? base && !firstName.isEmpty && !lastName.isEmpty && accepted : base
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                switch step {
                case .question: ask
                case .account, .signIn: account
                }
            }
            .deepPage()
            .padding(.top, 48)
            .padding(.bottom, 48)
        }
        // Each step starts at its top, not where the last one was scrolled to.
        .id(step)
        .scrollDismissesKeyboard(.interactively)
        .onChange(of: error) { _, now in Deep.announce(now) }
    }

    private func go(_ to: Step) {
        Deep.dropKeyboard()
        error = nil
        step = to
    }

    // MARK: the question

    @ViewBuilder private var ask: some View {
        Text("Heirloom").font(Deep.display(24)).foregroundStyle(Deep.warm)
        VStack(alignment: .leading, spacing: 12) {
            Text("Ask someone you love one question.")
                .font(Deep.display(34)).dynamicTypeSize(...DynamicTypeSize.accessibility2).foregroundStyle(Deep.bone).heading().rise()
            Text("They tap a link and talk. They need no app and no account.")
                .font(Deep.body(18)).foregroundStyle(Deep.bone)
        }
        WhoField(toName: $toName)
        QuestionField(question: $question, name: name, relation: Questions.guess(name))
        Button("Ask this question") { go(.account) }
            .buttonStyle(BigButton(filled: true))
            .disabled(name.isEmpty || asked.isEmpty)
        Button("I already have an account") { go(.signIn) }
            .buttonStyle(QuietButton(color: Deep.boneDim))
    }

    // MARK: the account, new or known

    @ViewBuilder private var account: some View {
        if creating {
            Text("“\(asked)”").font(Deep.body(20)).foregroundStyle(Deep.bone)
                .accessibilityLabel("Your question for \(name): \(asked)")
        }
        Text(creating ? "Now somewhere for the answer to come back to." : "Welcome back.")
            .font(Deep.display(34)).dynamicTypeSize(...DynamicTypeSize.accessibility2).foregroundStyle(Deep.bone).heading().rise()

        if tempToken != nil {
            Field(label: "The 6-digit code from your authenticator app") {
                TextField("", text: $code).keyboardType(.numberPad).textContentType(.oneTimeCode)
            }
        } else {
            if creating {
                Field(label: "Your first name") { TextField("", text: $firstName).textContentType(.givenName) }
                Field(label: "Your last name") { TextField("", text: $lastName).textContentType(.familyName) }
            }
            Field(label: "Email") {
                TextField("", text: $email).keyboardType(.emailAddress).textContentType(.username)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
            }
            Field(label: creating ? "Choose a password (8 characters or more)" : "Password") {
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
                Toggle(isOn: $accepted) {
                    Text("I accept the [terms](https://heirloom.blue/terms) and the [privacy notice](https://heirloom.blue/privacy).")
                        .font(Deep.body()).foregroundStyle(Deep.boneDim)
                }
                .tint(Deep.warm)
            }
        }

        if let error {
            Text(error).font(Deep.body()).foregroundStyle(Deep.warm).accessibilityAddTraits(.isStaticText)
        }
        if busy { ProgressHair() }

        Button(tempToken != nil ? "Continue" : creating ? "Keep my question and go on" : "Sign in") { Task { await submit() } }
            .buttonStyle(BigButton(filled: true))
            .disabled(!ready || busy)

        if tempToken != nil {
            // The code step must have a way back: wrong account, or the code ran out.
            Button("Start again") {
                tempToken = nil
                code = ""
                error = nil
            }
            .buttonStyle(QuietButton(color: Deep.boneDim))
        } else if creating {
            Button("Back") { go(.question) }.buttonStyle(QuietButton(color: Deep.boneDim))
        } else {
            Link("I forgot my password", destination: URL(string: "https://heirloom.blue/forgot-password")!)
                .buttonStyle(QuietButton(color: Deep.boneDim))
            Button("I am new here") { go(.question) }.buttonStyle(QuietButton(color: Deep.boneDim))
        }
    }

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
