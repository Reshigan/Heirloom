import SwiftUI

/// Erasing the account, from inside the app. Two deliberate steps and the
/// password, because it cannot be undone.
struct DeleteAccountView: View {
    @EnvironmentObject private var model: AppModel
    @State private var password = ""
    @State private var armed = false
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text("Delete my account").font(Deep.display(32)).foregroundStyle(Deep.bone).padding(.top, 16).heading()
                Text("This erases your account and everything in it: your questions, the answers and recordings your family gave, and the replies. The links you sent stop working. It cannot be undone.")
                    .font(Deep.body()).foregroundStyle(Deep.boneDim).lineSpacing(5)
                Text("If you want to keep the answers, make the book and save it first.")
                    .font(Deep.body()).foregroundStyle(Deep.boneDim).lineSpacing(5)

                Field(label: "Your password") {
                    SecureField("", text: $password).textContentType(.password)
                }
                if let error { Text(error).font(Deep.body(17)).foregroundStyle(Deep.warm) }
                if busy { ProgressHair() }

                Button(armed ? "Tap again to delete everything" : "Delete my account") {
                    if armed { Task { await erase() } } else { armed = true }
                }
                .buttonStyle(PrimaryButton())
                .disabled(password.isEmpty || busy)
                if armed {
                    Button("Keep my account") { armed = false }.buttonStyle(QuietButton(color: Deep.warm))
                }
            }
            .deepPage()
            .padding(.bottom, 48)
        }
        .background(Deep.ground.ignoresSafeArea())
        .toolbarBackground(Deep.ground, for: .navigationBar)
        .scrollDismissesKeyboard(.interactively)
        .onChange(of: error) { _, now in Deep.announce(now) }
    }

    private func erase() async {
        busy = true
        error = nil
        defer { busy = false }
        do {
            try await model.deleteAccount(password: password)
        } catch let e as APIError {
            armed = false
            error = e.status == 401 ? "That password is not right." : e.message
        } catch {
            armed = false
            self.error = "We could not reach Heirloom. Please check your connection and try again."
        }
    }
}
