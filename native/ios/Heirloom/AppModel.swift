import Foundation
import SwiftUI
import UserNotifications

/// One of the member's questions, opened on this device (or locked if its key is elsewhere).
struct Ask: Identifiable, Hashable {
    let id: String
    let token: String
    let key: String?
    let question: String
    let toName: String
    let answeredAt: String?
    let replies: Int
    var createdAt = Date()
    /// False when the answer was typed. Unknown for an ask not yet reloaded.
    var hasAudio = true

    var link: URL? { key.map { AskCrypto.link(token: token, key: $0) } }

    /// "Sent yesterday. Waiting for Gogo."
    func waiting(now: Date = Date()) -> String {
        let cal = Calendar.current
        let day = cal.isDate(createdAt, inSameDayAs: now) ? "today"
            : cal.isDate(createdAt, inSameDayAs: now.addingTimeInterval(-86400)) ? "yesterday"
            : createdAt.formatted(.dateTime.day().month(.wide))
        return "Sent \(day). Waiting for \(toName)."
    }

    /// A nudge is offered only once the question has sat for three days.
    func canSendAgain(now: Date = Date()) -> Bool {
        answeredAt == nil && key != nil && now.timeIntervalSince(createdAt) >= 3 * 86400
    }
}

/// Where the member can go from home.
enum Route: Hashable { case answer(Ask), book, deleteAccount }

/// One local notice, two days after an answer is first heard: "Ask Gogo
/// another question?" Written on this device, because the server cannot read
/// names. Only when notices are already allowed; this never asks.
enum Reminder {
    private static func id(_ name: String) -> String { "ask-again:" + name.lowercased() }

    static var delay: TimeInterval {
        #if DEBUG
        if let s = ProcessInfo.processInfo.environment["HEIRLOOM_REMINDER_SECONDS"], let t = TimeInterval(s) { return t }
        #endif
        return 2 * 86400
    }

    static func schedule(_ name: String) async {
        let center = UNUserNotificationCenter.current()
        guard !name.isEmpty, await center.notificationSettings().authorizationStatus == .authorized else { return }
        let content = UNMutableNotificationContent()
        content.body = "Ask \(name) another question?"
        content.userInfo = ["askName": name]
        try? await center.add(UNNotificationRequest(
            identifier: id(name), content: content,
            trigger: UNTimeIntervalNotificationTrigger(timeInterval: delay, repeats: false)))
    }

    static func cancel(_ name: String) {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [id(name)])
    }

    static func cancelAll() { UNUserNotificationCenter.current().removeAllPendingNotificationRequests() }
}

@MainActor
final class AppModel: ObservableObject {
    @Published var signedIn = false
    @Published var firstName = ""
    @Published var asks: [Ask] = []
    @Published var loadingAsks = false
    @Published var listError: String?
    @Published var path: [Route] = []
    /// A name to put in the ask form: from "ask again" or the reminder.
    @Published var askName: String?
    /// Answers already listened to or read on this device. Device-local, like the keys.
    @Published private(set) var heard: Set<String> = Set(UserDefaults.standard.stringArray(forKey: "heard-asks") ?? [])

    /// Answered, openable here, and not yet heard: these lead the home screen.
    var unheard: [Ask] { asks.filter { $0.answeredAt != nil && $0.key != nil && !heard.contains($0.id) } }

    func markHeard(_ ask: Ask) {
        guard heard.insert(ask.id).inserted else { return }
        UserDefaults.standard.set(Array(heard), forKey: "heard-asks")
        Task { await Reminder.schedule(ask.toName) }
    }

    /// Back to the ask form with the name filled in.
    func askAgain(_ name: String) {
        askName = name
        path = []
    }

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
        path = []
        signedIn = false
        // No relative's name on the lock screen of a signed-out phone.
        Reminder.cancelAll()
    }

    /// The account is gone, and so are the keys: there is nothing left for them to open.
    func deleteAccount(password: String) async throws {
        try await API.shared.deleteAccount(password: password)
        asks = []
        path = []
        signedIn = false
        heard = []
        UserDefaults.standard.removeObject(forKey: "heard-asks")
        Reminder.cancelAll()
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
                           answeredAt: row.answeredAt, replies: row.replies,
                           createdAt: Book.date(row.createdAt) ?? Date(), hasAudio: row.hasAudio ?? true)
            }
            // The first list on this install: answers already here are not news.
            if UserDefaults.standard.object(forKey: "heard-asks") == nil {
                heard = Set(asks.filter { $0.answeredAt != nil }.map(\.id))
                UserDefaults.standard.set(Array(heard), forKey: "heard-asks")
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
            throw APIError(status: 0, message: "\(Deep.Device) could not keep the question's key. Restart it, open Heirloom and ask again.")
        }
        let made = Ask(id: created.id, token: created.token, key: key, question: question,
                       toName: toName, answeredAt: nil, replies: 0)
        asks.insert(made, at: 0)
        Reminder.cancel(toName)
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
