import Foundation
import SwiftUI

/// One of the member's questions, opened on this device (or locked if its key is elsewhere).
struct Ask: Identifiable, Equatable {
    let id: String
    let token: String
    let key: String?
    let question: String
    let toName: String
    let answeredAt: String?
    let replies: Int

    var link: URL? { key.map { AskCrypto.link(token: token, key: $0) } }
}

@MainActor
final class AppModel: ObservableObject {
    @Published var signedIn = false
    @Published var firstName = ""
    @Published var asks: [Ask] = []
    @Published var loadingAsks = false
    @Published var listError: String?

    func start() async {
        if let s = await API.shared.current {
            signedIn = true
            firstName = s.firstName
            await Push.enable(asking: false)
            await loadAsks()
        }
    }

    func didSignIn() async {
        firstName = await API.shared.current?.firstName ?? ""
        signedIn = true
        await Push.enable(asking: false)
        await loadAsks()
    }

    func signOut() {
        Task { await API.shared.signOut() }
        // Keys stay: signing back in on this device should still open the
        // member's questions. They are useless without the account's list.
        asks = []
        signedIn = false
    }

    /// The account is gone, and so are the keys: there is nothing left for them to open.
    func deleteAccount(password: String) async throws {
        try await API.shared.deleteAccount(password: password)
        asks = []
        signedIn = false
    }

    func loadAsks() async {
        loadingAsks = asks.isEmpty
        defer { loadingAsks = false }
        do {
            let rows = try await API.shared.asks()
            asks = rows.map { row in
                let key = AskKeys.key(for: row.id)
                let question = key.flatMap { try? AskCrypto.openText(row.question, key: $0) }
                let toName = key.flatMap { try? AskCrypto.openText(row.toName, key: $0) }
                return Ask(id: row.id, token: row.token, key: question == nil ? nil : key,
                           question: question ?? "", toName: toName ?? "",
                           answeredAt: row.answeredAt, replies: row.replies)
            }
            listError = nil
        } catch let e as APIError where e.status == 401 {
            signOut()
        } catch {
            listError = "Your questions could not be loaded. Please check your connection."
        }
    }

    /// Makes the key here, seals, sends, keeps the key. Returns the ask to share.
    func ask(toName: String, question: String) async throws -> Ask {
        let key = AskCrypto.newKey()
        let created = try await API.shared.createAsk(
            sealedQuestion: try AskCrypto.sealText(question, key: key),
            sealedToName: try AskCrypto.sealText(toName, key: key))
        guard AskKeys.remember(created.id, key) else {
            // Without the key kept, the answer could never be opened: take the question back.
            try? await API.shared.removeAsk(created.id)
            throw APIError(status: 0, message: "This phone could not keep the question's key. Restart the phone, open Heirloom and ask again.")
        }
        let made = Ask(id: created.id, token: created.token, key: key, question: question,
                       toName: toName, answeredAt: nil, replies: 0)
        asks.insert(made, at: 0)
        Task { await Push.enable(asking: true) }
        return made
    }

    func remove(_ ask: Ask) async {
        do {
            try await API.shared.removeAsk(ask.id)
            AskKeys.forget(ask.id)
            asks.removeAll { $0.id == ask.id }
        } catch {
            listError = "That question could not be removed. Please try again."
        }
    }

    /// People asked before, most recent first: one tap to ask them again.
    var people: [String] {
        var seen = Set<String>()
        return asks.map(\.toName).filter { !$0.isEmpty && seen.insert($0).inserted }.prefix(6).map { $0 }
    }
}
