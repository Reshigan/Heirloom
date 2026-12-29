import SwiftUI

struct AuthView: View {
    @EnvironmentObject private var model: AppModel
    @State private var creating = false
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

    // iOS covers a new-password field with its own strong-password offer,
    // which swallows the UI tests' typing. Debug builds under test skip it.
    #if DEBUG
    private static let underTest = ProcessInfo.processInfo.environment["HEIRLOOM_API"] != nil
    #else
    private static let underTest = false
    #endif

    private var ready: Bool {
        if tempToken != nil { return code.count >= 6 }
        let base = email.contains("@") && password.count >= 8
        return creating ? base && !firstName.isEmpty && !lastName.isEmpty && accepted : base
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                Text("Heirloom").font(Deep.label).tracking(4).textCase(.uppercase).foregroundStyle(Deep.warm)
                    .padding(.top, 48)
                Text("Ask someone you love a question.")
                    .font(Deep.display(34)).foregroundStyle(Deep.bone).heading().rise()
                HowItWorks()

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
                        .textContentType(Self.underTest ? nil : creating ? .newPassword : .password)
                    }
                    Button(showPassword ? "Hide password" : "Show password") { showPassword.toggle() }
                        .buttonStyle(QuietButton(color: Deep.boneDim))
                    if creating {
                        Toggle(isOn: $accepted) {
                            Text("I accept the [Terms](https://heirloom.blue/terms) and [Privacy Policy](https://heirloom.blue/privacy).")
                                .font(Deep.body(16)).foregroundStyle(Deep.boneDim)
                        }
                        .tint(Deep.warm)
                    }
                }

                if let error {
                    Text(error).font(Deep.body(17)).foregroundStyle(Deep.warm).accessibilityAddTraits(.isStaticText)
                }
                if busy { ProgressHair() }

                Button(tempToken != nil ? "Continue" : creating ? "Create my account" : "Sign in") { Task { await submit() } }
                    .buttonStyle(PrimaryButton())
                    .disabled(!ready || busy)

                if tempToken == nil {
                    Button(creating ? "I already have an account" : "I am new here") {
                        creating.toggle()
                        error = nil
                    }
                    .buttonStyle(QuietButton(color: Deep.boneDim))
                    if !creating {
                        Link("I forgot my password", destination: URL(string: "https://heirloom.blue/forgot-password")!)
                            .buttonStyle(QuietButton(color: Deep.boneDim))
                    }
                } else {
                    // The code step must have a way back: wrong account, or the code ran out.
                    Button("Start again") {
                        tempToken = nil
                        code = ""
                        error = nil
                    }
                    .buttonStyle(QuietButton(color: Deep.boneDim))
                }
            }
            .deepPage()
            .padding(.bottom, 48)
        }
        .scrollDismissesKeyboard(.interactively)
        .onChange(of: error) { _, now in Deep.announce(now) }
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
