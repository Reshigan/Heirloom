import SwiftUI

/// Erasing the account, from inside the app. Two deliberate steps and the
/// password, because it cannot be undone.
struct DeleteAccountView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var password = ""
    @State private var armed = false
    @State private var busy = false
    @State private var error: String?

    private let gone = [
        "Your Heirloom account.",
        "Every question you asked.",
        "Every answer your family gave, and every reply.",
        "Every recording of their voices.",
    ]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                // Staying is the one warm thing on this screen.
                Button("Keep my account") { dismiss() }.buttonStyle(QuietButton(color: Deep.warm)).disabled(busy)
                Text("Delete my account").font(Deep.display(32)).foregroundStyle(Deep.bone).heading()
                VStack(alignment: .leading, spacing: 8) {
                    Text("This deletes, for good:").font(Deep.body()).foregroundStyle(Deep.bone)
                    ForEach(gone, id: \.self) { line in
                        Text(line).font(Deep.body()).foregroundStyle(Deep.boneDim)
                            .padding(.leading, 14)
                            .overlay(alignment: .leading) { Rectangle().fill(Deep.bone.opacity(0.3)).frame(width: 1) }
                    }
                }
                Text("The links you sent stop working. This cannot be undone, and we cannot bring any of it back.")
                    .font(Deep.body()).foregroundStyle(Deep.boneDim).lineSpacing(5)
                Text("If you want to keep the answers, make the book and save it first.")
                    .font(Deep.body()).foregroundStyle(Deep.boneDim).lineSpacing(5)

                Field(label: "Your password") {
                    SecureField("", text: $password).textContentType(.password)
                        .onChange(of: password) { _, _ in armed = false }
                }
                if let error { Text(error).font(Deep.body(17)).foregroundStyle(Deep.bone) }
                if busy { ProgressHair() }

                if armed {
                    Text("Are you sure? This is the last step.").font(Deep.body()).foregroundStyle(Deep.bone)
                }
                Button(armed ? "Yes, delete it all for good" : "Delete my account and everything in it") {
                    if armed { Task { await erase() } } else { armed = true }
                }
                .buttonStyle(DangerButton())
                .disabled(password.isEmpty || busy)
            }
            .deepPage()
            .padding(.bottom, 48)
        }
        .deepScreen()
        .onChange(of: error) { _, now in Deep.announce(now) }
        .onChange(of: armed) { _, now in if now { Deep.announce("Are you sure? This is the last step.") } }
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

/// Deleting is offered plainly, in bone: the accent is for what the family keeps.
private struct DangerButton: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Deep.action).tracking(1.4).textCase(.uppercase).multilineTextAlignment(.center)
            .foregroundStyle(Deep.bone.opacity(enabled ? 1 : 0.62))
            .padding(.horizontal, 12).padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 52)
            .overlay(Rectangle().stroke(Deep.bone.opacity(enabled ? 0.5 : 0.25), lineWidth: 1))
            .background(configuration.isPressed ? Deep.bone.opacity(0.1) : .clear)
            .contentShape(Rectangle())
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}
