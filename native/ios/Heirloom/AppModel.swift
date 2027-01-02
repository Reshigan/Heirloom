import Foundation
import SwiftUI
import UserNotifications

/// One of the member's questions, opened on this device.
struct Ask: Identifiable, Hashable {
    let id: String
    let token: String
    let key: String
    let question: String
    let toName: String
    var answeredAt: String?
    var replies = 0
    var createdAt = Date()
    var hasAudio = false
    var levels: [Double]?
    /// "declined" or "taken_back".
    var outcome: String?
    /// The person who answered asked for it to stay between the two of them.
    var justUs = false

    var link: URL { AskCrypto.link(token: token, key: key) }
    /// The marker makes the page greet them by name. It opens nothing by itself.
    var replyLink: String { link.absoluteString.replacingOccurrences(of: "#", with: "?r=1#") }

    /// Long enough that waiting is no longer the likely story.
    func late(now: Date = Date()) -> Bool { now.timeIntervalSince(createdAt) >= 21 * 86400 }
}

/// Everything asked of one person.
struct PersonAsks: Identifiable, Hashable {
    let name: String
    var asks: [Ask]
    var rest: String?
    /// One of their questions stands for them, so no name is needed as an id.
    var id: String { asks[0].id }
    var died: Bool { rest == "died" }
    var answered: [Ask] { asks.filter { $0.answeredAt != nil } }
    /// The shape people know them by: the newest voice, or the newest answer.
    var latest: Ask { answered.first { $0.levels != nil } ?? answered.first ?? asks[0] }
}

/// "30 December", with the year once it is not this one.
func shortDay(_ date: Date?) -> String {
    guard let date else { return "" }
    let style = Date.FormatStyle.dateTime.day().month(.wide)
    return date.formatted(Calendar.current.isDate(date, equalTo: Date(), toGranularity: .year) ? style : style.year())
}

/// What the message says when a question is sent. A message that sounds like
/// the asker is the best proof it is not a trick, so they can change it.
func askMessage(to: String, question: String, from: String, spoken: Bool) -> String {
    "\(to), it’s \(from). May I ask you something? “\(question)” \(spoken ? "I recorded myself asking it. " : "")"
        + "You can answer by voice from this link, whenever it suits you. If you are not sure this is from me, phone me first."
}

/// Where the member can go from home.
enum Route: Hashable {
    case compose(name: String, question: String)
    /// One person, by any of their questions.
    case person(String)
    case answer(Ask)
    case everyone, book, keep, deleteAccount
}

/// One local notice, two days after an answer is first heard: "Ask Rose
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
    /// The stored session has been looked for. Until then nothing signed-out is shown.
    @Published var ready = false
    @Published var firstName = ""
    @Published var asks: [Ask] = [] { didSet { WaterView.memories = MemoryWater(asks, fresh: unheard) } }
    /// Asked from another phone or browser: this one does not hold their keys.
    @Published var locked = 0
    @Published var loaded = false
    @Published var listError: String?
    @Published var path: [Route] = []
    /// What this device remembers beside the questions: who people are, what was heard.
    @Published private(set) var remembered = Remembered()
    @Published private(set) var code: String?
    private var userId = ""
    private var keys: AskKeys { AskKeys(user: userId) }
    /// The links of this member's own questions: only their marks go in the copy.
    private var tokens: Set<String> = []

    var me: String { firstName.isEmpty ? "me" : firstName }

    // MARK: what is remembered

    func marked(_ mark: String, _ ask: Ask) -> Bool { remembered.marks.contains("ask-\(mark):\(ask.token)") }
    func setMark(_ mark: String, _ ask: Ask, _ on: Bool = true) {
        let m = "ask-\(mark):\(ask.token)"
        guard remembered.marks.contains(m) != on else { return }
        if on { remembered.marks.insert(m) } else { remembered.marks.remove(m) }
        remembered.save(userId)
    }
    func person(_ name: String) -> Person { remembered.people[Remembered.key(name)] ?? Person() }
    private func change(_ name: String, _ edit: (inout Person) -> Void) {
        var p = person(name)
        edit(&p)
        p.at = (Date().timeIntervalSince1970 * 1000).rounded()
        remembered.people[Remembered.key(name)] = p
        remembered.save(userId)
    }
    func setRelation(_ name: String, _ id: String) { change(name) { $0.relation = id } }
    /// "died", "quiet", or nil to start again. Nobody at rest is ever suggested.
    func setRest(_ name: String, _ rest: String?) {
        change(name) { $0.rest = rest }
        if rest != nil { Reminder.cancel(name) }
    }

    /// Answered, and not yet heard: these lead the home screen.
    /// Someone who has died is never announced.
    func unheard(_ ask: Ask) -> Bool { ask.answeredAt != nil && !marked("heard", ask) && person(ask.toName).rest != "died" }

    func markHeard(_ ask: Ask) {
        guard !marked("heard", ask) else { return }
        setMark("heard", ask)
        guard person(ask.toName).rest == nil, !marked("hard", ask) else { return }
        Task { await Reminder.schedule(ask.toName) }
    }
    /// This device cannot know a hard answer from an easy one. Once told, it suggests nothing.
    func markHard(_ ask: Ask) {
        setMark("hard", ask)
        setMark("heard", ask) // nobody says that of an answer they have not taken in
        Reminder.cancel(ask.toName)
    }

    // MARK: people

    /// Everyone asked, the person with news first.
    var people: [PersonAsks] {
        var out: [PersonAsks] = []
        for a in asks { // newest first, as the server sends them
            if let i = out.firstIndex(where: { Remembered.key($0.name) == Remembered.key(a.toName) }) { out[i].asks.append(a) }
            else { out.append(PersonAsks(name: a.toName, asks: [a], rest: person(a.toName).rest)) }
        }
        return out.filter { $0.asks.contains(where: unheard) } + out.filter { !$0.asks.contains(where: unheard) }
    }

    /// What is true about one person right now, in one line.
    func standing(_ p: PersonAsks) -> String {
        let n = p.answered.count
        if p.died { return n > 0 ? "\(n) \(n == 1 ? "answer" : "answers"), kept" : "Kept here" }
        if p.asks.contains(where: unheard) { return "A new answer to hear" }
        if let open = p.asks.first, open.answeredAt == nil, p.rest == nil {
            if open.outcome == "declined" { return "Would rather not answer the last one" }
            if open.outcome == "taken_back" { return "Took an answer back" }
            if !marked("resting", open) { return open.late() ? "No answer here yet" : "Asked \(shortDay(open.createdAt))" }
        }
        return n > 0 ? "\(n) \(n == 1 ? "answer" : "answers")" : "No answers yet"
    }

    /// Who to ask this week, or nobody. Quiet for six days after any question.
    /// Then whoever answered and has waited longest: never someone at rest,
    /// still being waited for, or whose last answer was hard to hear.
    var thisWeek: (name: String, question: String)? {
        guard let newest = asks.map(\.createdAt).max(), Date().timeIntervalSince(newest) >= 6 * 86400 else { return nil }
        guard let p = people.filter({ $0.rest == nil && $0.asks[0].answeredAt != nil && !marked("hard", $0.asks[0]) })
            .min(by: { $0.asks[0].createdAt < $1.asks[0].createdAt }) else { return nil }
        return (p.name, Questions.fresh(asked: p.asks.map(\.question), relation: person(p.name).relation ?? Questions.guess(p.name)))
    }

    /// The ask form, with what is already known filled in.
    func compose(_ name: String, _ question: String = "") { path = [.compose(name: name, question: question)] }

    func start() async {
        #if DEBUG
        // Hosting the unit tests: stay still. The host shares the keychain and the API with the
        // tests, and with no HEIRLOOM_API it would call the live service with a test session.
        if ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil { return }
        #endif
        Scratch.clear()
        #if DEBUG
        // The UI tests' new phone: the account is known here, its keys are not.
        if ProcessInfo.processInfo.environment["HEIRLOOM_NEW_PHONE"] != nil {
            let user = await API.shared.current?.userId ?? ""
            AskKeys(user: user).forgetAll()
            Remembered.forget(user)
            Backup.forgetCode(user)
        }
        #endif
        if let s = await API.shared.current {
            firstName = s.firstName
            userId = s.userId ?? ""
            code = Backup.savedCode(userId)
            signedIn = true
            ready = true
            await Push.enable(asking: false)
            await loadAsks()
        }
        ready = true
    }

    func didSignIn() async {
        let session = await API.shared.current
        firstName = session?.firstName ?? ""
        userId = session?.userId ?? ""
        code = Backup.savedCode(userId)
        signedIn = true
        await Push.enable(asking: false)
        await loadAsks()
    }

    func signOut() {
        Task { await API.shared.signOut() }
        // Keys stay: signing back in on this device should still open the
        // member's questions. They are useless without the account's list.
        leave()
        // No relative's name on the lock screen of a signed-out phone.
        Reminder.cancelAll()
    }

    /// The account is gone, and so are the keys: there is nothing left for them to open.
    func deleteAccount(password: String) async throws {
        try await API.shared.deleteAccount(password: password)
        leave()
        UserDefaults.standard.removeObject(forKey: "heard-asks")
        Reminder.cancelAll()
    }

    private func leave() {
        asks = []
        locked = 0
        loaded = false
        path = []
        code = nil
        userId = ""
        tokens = []
        remembered = Remembered()
        signedIn = false
    }

    func loadAsks() async {
        let kept = Remembered.load(userId)
        if let kept { remembered = kept }
        // The locked copy first, so another device's questions open here.
        // Offline, this device still has its own.
        let user = userId
        try? await pullBackup()
        do {
            let rows = try await API.shared.asks()
            guard signedIn, userId == user else { return } // signed out while it loaded
            asks = rows.compactMap { row in
                guard let key = keys.key(for: row.id),
                      let question = try? AskCrypto.openText(row.question, key: key),
                      let toName = try? AskCrypto.openText(row.toName, key: key) else { return nil }
                return Ask(id: row.id, token: row.token, key: key, question: question, toName: toName,
                           answeredAt: row.answeredAt, replies: row.replies,
                           createdAt: Book.date(row.createdAt) ?? Date(), hasAudio: row.hasAudio ?? false,
                           levels: row.shape.flatMap { VoiceShape.decode(try? AskCrypto.openText($0, key: key)) },
                           outcome: row.outcome, justUs: row.justUs ?? false)
            }
            locked = rows.count - asks.count
            tokens = Set(rows.map(\.token))
            if kept == nil, Remembered.readable(userId) { carryOver() }
            loaded = true
            listError = nil
            Task { try? await pushBackup() } // or the next time this opens
        } catch let e as APIError where e.status == 401 {
            signOut()
        } catch {
            listError = "Your people could not be loaded. Please check your connection."
        }
    }

    /// The first list after an update from 2.2 or before: what had been heard
    /// was kept by id. With no such list, answers this phone can already open
    /// are not news. (Ones it cannot open yet are left alone: they may be.)
    private func carryOver() {
        let old = UserDefaults.standard.stringArray(forKey: "heard-asks").map(Set.init)
        for a in asks where a.answeredAt != nil && (old?.contains(a.id) ?? true) {
            remembered.marks.insert("ask-heard:\(a.token)")
        }
        remembered.save(userId)
        UserDefaults.standard.removeObject(forKey: "heard-asks")
    }

    // MARK: the recovery code (Backup.swift)

    private struct WrongCode: Error {}

    /// The copy, unless somebody else signed in while it came: what one member
    /// can open must never be merged into what another one keeps.
    private func stored() async throws -> StoredBackup {
        let user = userId
        let copy = try await API.shared.backup()
        guard userId == user, signedIn else { throw CancellationError() }
        return copy
    }

    /// Adds what this device was missing.
    private func merge(_ blob: String, _ code: String) throws {
        guard let copy = try? Backup.open(blob, code: code) else { throw WrongCode() }
        guard keys.add(copy.keys) else { throw AskCrypto.Failure.badKey }
        remembered.merge(people: copy.people, marks: copy.marks)
        remembered.save(userId)
    }

    private func push(_ code: String, version: Int) async throws {
        // Keys that cannot be read right now would be saved as none at all.
        guard keys.readable, Remembered.readable(userId) else { throw AskCrypto.Failure.badKey }
        // Only this member's own: marks are named by link, and a link is not theirs because it was seen here.
        let own = remembered.marks.filter { m in Backup.isMark(m) && tokens.contains(String(m[m.index(after: m.firstIndex(of: ":")!)...])) }
        try await API.shared.putBackup(
            Backup.lock(Backup.Copy(keys: keys.all, people: remembered.people, marks: Array(own)), code: code), version: version)
    }

    /// Reads, merges and saves; once more if another device saved in between.
    private func level(_ code: String, again: Bool = true) async throws {
        let stored = try await stored()
        if let blob = stored.blob { try merge(blob, code) }
        do { try await push(code, version: stored.version) } catch let e as APIError where e.status == 409 && again {
            try await level(code, again: false)
        }
    }

    private func pullBackup() async throws {
        // The copy there is still the old one, which a new code is about to replace.
        guard let code, !Backup.replacing(userId) else { return }
        guard let blob = try await stored().blob else { return }
        do { try merge(blob, code) } catch is WrongCode {
            // Another device made a new code, so this one is dead paper. Forget
            // it: the screen then asks for the new one, and nobody trusts a code that fails.
            Backup.forgetCode(userId)
            self.code = nil
        }
    }
    private func pushBackup() async throws {
        guard let code else { return }
        guard Backup.replacing(userId) else { return try await level(code) }
        try await push(code, version: try await stored().version)
        Backup.setReplacing(false, for: userId)
    }

    /// Makes a code. It is kept on this phone before the copy is saved, so an
    /// answer lost on the way back can never leave a copy nobody holds the code
    /// to. If the save fails, the code stays and the next opening saves again.
    /// `replace`: the old code is lost, and stops working.
    func startBackup(replace: Bool = false) async throws {
        let fresh = Backup.newCode(), user = userId
        let version = replace ? try await stored().version : 0
        guard Backup.keep(fresh, for: user) else { throw AskCrypto.Failure.badKey }
        Backup.setReplacing(replace, for: user)
        defer { code = Backup.savedCode(user) }
        do { try await push(fresh, version: version) } catch let e as APIError where e.status == 409 {
            Backup.forgetCode(user) // another device was first
            throw e
        }
        Backup.setReplacing(false, for: user)
    }

    /// False when the code does not open the copy.
    func openBackup(_ typed: String) async throws -> Bool {
        let tidy = Backup.tidy(typed)
        // Nothing stored: saving now would lock everything under whatever was typed.
        guard try await stored().blob != nil else { return false }
        do { try await level(tidy) } catch is WrongCode { return false }
        guard Backup.keep(tidy, for: userId) else { throw AskCrypto.Failure.badKey }
        Backup.setReplacing(false, for: userId)
        code = tidy
        await loadAsks()
        return true
    }

    // MARK: asking

    /// Makes the key here, seals, sends, keeps the key. `spoken` is false when
    /// the voice did not upload: the written question is already safe by then.
    func ask(toName: String, question: String, why: String, take: Take?) async throws -> (ask: Ask, spoken: Bool) {
        let key = AskCrypto.newKey(), keys = keys
        let created = try await API.shared.createAsk(
            sealedQuestion: try AskCrypto.sealText(question, key: key),
            sealedToName: try AskCrypto.sealText(toName, key: key),
            sealedWhy: why.isEmpty ? nil : try AskCrypto.sealText(why, key: key))
        guard keys.add([created.id: key]) else {
            // Without the key kept, the answer could never be opened: take the question back.
            try? await API.shared.removeAsk(created.id)
            throw APIError(status: 0, message: "\(Deep.Device) could not keep the question's key. Restart it, open Heirloom and ask again.")
        }
        var spoken = false
        if let take {
            spoken = (try? await API.shared.sayQuestion(created.id, SealedVoice(take, key: key))) != nil
        }
        let made = Ask(id: created.id, token: created.token, key: key, question: question, toName: toName)
        asks.insert(made, at: 0)
        tokens.insert(made.token)
        Reminder.cancel(toName)
        Task {
            await Push.enable(asking: true)
            try? await pushBackup()
        }
        return (made, spoken)
    }

    func remove(_ ask: Ask) async throws {
        try await API.shared.removeAsk(ask.id)
        keys.forget([ask.id])
        asks.removeAll { $0.id == ask.id }
    }
}

/// One question with its answer and everything said back, opened on this device.
struct OpenAsk {
    struct Reply: Identifiable {
        let id, name: String
        /// Nil when it was spoken.
        let body: String?
        let hasAudio: Bool
        let levels: [Double]?
    }
    let fromName: String
    let answeredAt: String?
    let answerText: String?
    let transcript: String?
    let hasAudio, justUs: Bool
    let levels: [Double]?
    let replies: [Reply]

    init(_ s: SealedPublicAsk, key: String) throws {
        func open(_ v: String?) throws -> String? { try v.map { try AskCrypto.openText($0, key: key) } }
        func shape(_ v: String?) -> [Double]? { VoiceShape.decode(try? open(v)) }
        fromName = s.fromName
        answeredAt = s.answeredAt
        answerText = try open(s.answerText)
        transcript = try open(s.transcript)
        hasAudio = s.hasAudio
        justUs = s.justUs ?? false
        levels = shape(s.shape)
        // One reply that cannot be opened must not take the answer down with it.
        replies = s.replies.enumerated().compactMap { i, r in
            guard let name = try? open(r.name) else { return nil }
            let body = try? open(r.body)
            guard body != nil || r.hasAudio == true else { return nil }
            return Reply(id: r.id ?? "\(i)", name: name, body: body, hasAudio: r.hasAudio ?? false, levels: shape(r.shape))
        }
    }
}
