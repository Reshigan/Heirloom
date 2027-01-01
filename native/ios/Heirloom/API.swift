import Foundation

struct Session: Codable {
    var token: String
    var refreshToken: String
    var firstName: String

    /// The member's id, read from the session token itself (its `sub`), so
    /// that whoever signed in before this was needed has one too.
    var userId: String? {
        let parts = token.split(separator: ".")
        guard parts.count == 3, let body = Data(base64URL: String(parts[1])) else { return nil }
        return (try? JSONSerialization.jsonObject(with: body) as? [String: Any])?["sub"] as? String
    }
}

struct APIError: LocalizedError {
    let status: Int
    let message: String
    var errorDescription: String? { message }
}

// Wire shapes (docs/NATIVE_APP_SPEC.md). Content fields arrive sealed.
struct AuthUser: Decodable { let firstName: String? }
struct AuthResponse: Decodable {
    let user: AuthUser?
    let token: String?
    let refreshToken: String?
    let requiresTwoFactor: Bool?
    let tempToken: String?
}
struct CreatedAsk: Decodable {
    struct Ask: Decodable { let id: String; let token: String }
    let ask: Ask
}
struct SealedAskList: Decodable {
    struct Row: Decodable {
        let id, token, question, toName: String
        let answeredAt: String?
        let createdAt: String
        let replies: Int
        let hasAudio: Bool?
        let shape, outcome: String?
        let justUs: Bool?
    }
    let asks: [Row]
}
struct SealedPublicAsk: Decodable {
    /// A reply is words or a voice: `body` is null when it was spoken.
    struct Reply: Decodable {
        let id: String?
        let name: String
        let body: String?
        let hasAudio: Bool?
        let shape: String?
    }
    let question, toName, fromName: String
    let answeredAt: String?
    let answerText: String?
    let hasAudio: Bool
    let transcript: String?
    let shape: String?
    let justUs: Bool?
    let replies: [Reply]
}
/// `version` is 0 when there is no copy yet. It is what the next save must name.
struct StoredBackup: Decodable { let blob: String?; let version: Int }

/// A recording and its shape, both already sealed on this phone.
struct SealedVoice {
    let bytes: Data
    let shape: String?
    init(_ take: Take, key: String) throws {
        bytes = try AskCrypto.seal(take.audio, key: key)
        shape = try take.levels.map { try AskCrypto.sealText(VoiceShape.encode($0), key: key) }
    }
    /// The bytes say nothing to the server, so what they are rides in the address.
    var query: [String: String?] { ["type": Take.type, "shape": shape] }
}

/// The edge API. Holds the session; refreshes it once on a 401.
actor API {
    static let shared = API()
    #if DEBUG
    // Debug builds only: the UI tests point the app at a local worker.
    private let base = URL(string: ProcessInfo.processInfo.environment["HEIRLOOM_API"] ?? "https://api.heirloom.blue/api")!
    #else
    private let base = URL(string: "https://api.heirloom.blue/api")!
    #endif
    private var session: Session? = Vault.readJSON("session", as: Session.self)

    var current: Session? { session }

    private func store(_ s: Session?) {
        session = s
        Vault.writeJSON("session", s)
    }

    private func request(_ method: String, _ path: String, json: [String: Any]? = nil, bytes: Data? = nil, auth: Bool) -> URLRequest {
        var r = URLRequest(url: URL(string: base.absoluteString + path)!)
        r.httpMethod = method
        if let bytes {
            r.httpBody = bytes
            r.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        }
        if let json {
            r.httpBody = try? JSONSerialization.data(withJSONObject: json)
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        if auth, let t = session?.token { r.setValue("Bearer \(t)", forHTTPHeaderField: "Authorization") }
        return r
    }

    private enum Refreshed { case ok, signedOut, failed }

    private func send(_ method: String, _ path: String, json: [String: Any]? = nil, bytes: Data? = nil, auth: Bool = true, retried: Bool = false) async throws -> Data {
        let (data, response) = try await URLSession.shared.data(for: request(method, path, json: json, bytes: bytes, auth: auth))
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401, auth, !retried {
            switch await refresh() {
            case .ok: return try await send(method, path, json: json, bytes: bytes, auth: auth, retried: true)
            // The server is unwell, not the session: keep the member signed in.
            case .failed: throw APIError(status: 0, message: "We could not reach Heirloom. Please try again.")
            case .signedOut: break
            }
        }
        guard (200..<300).contains(status) else {
            let message = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
            throw APIError(status: status, message: message ?? "Something went wrong. Please try again.")
        }
        return data
    }

    private var stepped = Set<String>()

    /// A step of the loop happened (the link was sent on, the answer was heard).
    /// The server keeps the first time only, and no content. `link` is an ask's
    /// token, or any text holding its link; the key after the # is never sent.
    func step(_ link: String, _ step: String) {
        let found = link.range(of: #"/q/[A-Za-z0-9_-]+"#, options: .regularExpression).map { String(link[$0].dropFirst(3)) }
        let token = found ?? (link.contains("/") || link.contains(" ") ? "" : link)
        guard !token.isEmpty, stepped.insert("\(token):\(step)").inserted else { return }
        Task { _ = try? await send("POST", "/asks/public/\(token)/step", json: ["step": step], auth: false) } // counting must never break the app
    }

    /// The refresh token works once. Several calls can get a 401 together, so
    /// they all wait on the same refresh instead of each spending the token.
    private var refreshing: Task<Refreshed, Never>?

    private func refresh() async -> Refreshed {
        if let refreshing { return await refreshing.value }
        guard let old = session else { return .signedOut }
        let r = request("POST", "/auth/refresh", json: ["refreshToken": old.refreshToken], auth: false)
        let task = Task<Refreshed, Never> { [weak self] in
            guard let (data, response) = try? await URLSession.shared.data(for: r) else { return .failed }
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            if status == 200, let fresh = try? JSONDecoder().decode(AuthResponse.self, from: data),
               let token = fresh.token, let refreshToken = fresh.refreshToken {
                await self?.store(Session(token: token, refreshToken: refreshToken, firstName: old.firstName))
                return .ok
            }
            // Only a refusal ends the session; a 5xx or a rate limit does not.
            guard (400...403).contains(status) else { return .failed }
            await self?.store(nil)
            return .signedOut
        }
        refreshing = task
        let result = await task.value
        refreshing = nil
        return result
    }

    private func get<T: Decodable>(_ path: String, auth: Bool = true) async throws -> T {
        try JSONDecoder().decode(T.self, from: try await send("GET", path, auth: auth))
    }

    // MARK: auth

    /// Returns a temp token when the account needs its two-factor code.
    func signIn(email: String, password: String) async throws -> String? {
        try adopt(try await send("POST", "/auth/login", json: ["email": email, "password": password], auth: false))
    }

    func verifyTwoFactor(tempToken: String, code: String) async throws {
        _ = try adopt(try await send("POST", "/auth/verify-2fa", json: ["tempToken": tempToken, "code": code], auth: false))
    }

    func signUp(email: String, password: String, firstName: String, lastName: String) async throws {
        _ = try adopt(try await send("POST", "/auth/register", json: [
            "email": email, "password": password, "firstName": firstName, "lastName": lastName,
            "acceptedTerms": true, "source": "ios",
        ], auth: false))
    }

    private func adopt(_ data: Data) throws -> String? {
        let r = try JSONDecoder().decode(AuthResponse.self, from: data)
        if r.requiresTwoFactor == true { return r.tempToken }
        guard let token = r.token, let refreshToken = r.refreshToken else {
            throw APIError(status: 0, message: "Something went wrong. Please try again.")
        }
        store(Session(token: token, refreshToken: refreshToken, firstName: r.user?.firstName ?? ""))
        return nil
    }

    /// Kept so sign-out can stop notices to this phone even after a relaunch.
    private var pushToken: String? = Vault.read("push-token").flatMap { String(data: $0, encoding: .utf8) }

    func registerPush(_ token: String) async {
        guard session != nil else { return }
        pushToken = token
        Vault.write("push-token", Data(token.utf8))
        _ = try? await send("POST", "/push/register", json: ["token": token, "platform": "ios"])
    }

    /// Signed out here at once; the server is told in the background, so
    /// signing out never waits on the network.
    func signOut() {
        var bye = [request("POST", "/auth/logout", auth: true)]
        if let pushToken { bye.insert(request("DELETE", "/push/unregister", json: ["token": pushToken], auth: true), at: 0) }
        store(nil)
        Task.detached { for r in bye { _ = try? await URLSession.shared.data(for: r) } }
    }

    /// Erases the account on the server, then everything this phone holds for it.
    func deleteAccount(password: String) async throws {
        let user = session?.userId ?? ""
        // retried: a wrong password is a 401 here, not an expired session.
        _ = try await send("DELETE", "/settings/account", json: ["password": password, "confirmation": "DELETE"], retried: true)
        store(nil)
        AskKeys(user: user).forgetAll()
        Remembered.forget(user)
        Backup.forgetCode(user)
        Vault.write("push-token", nil)
        pushToken = nil
    }

    // MARK: asks

    /// Sealed text is base64: its + and / must be escaped or they arrive as something else.
    private func query(_ items: [String: String?]) -> String {
        let plain = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.")
        return "?" + items.compactMap { k, v in
            v.map { "\(k)=\($0.addingPercentEncoding(withAllowedCharacters: plain) ?? "")" }
        }.joined(separator: "&")
    }

    func createAsk(sealedQuestion: String, sealedToName: String, sealedWhy: String?) async throws -> CreatedAsk.Ask {
        var body = ["question": sealedQuestion, "toName": sealedToName]
        body["why"] = sealedWhy
        return try JSONDecoder().decode(CreatedAsk.self, from: try await send("POST", "/asks", json: body)).ask
    }

    /// The asker saying the question aloud, beside the written one.
    func sayQuestion(_ askId: String, _ voice: SealedVoice) async throws {
        _ = try await send("PUT", "/asks/\(askId)/question" + query(voice.query), bytes: voice.bytes)
    }

    /// The member's keys, locked with a code only they hold (Backup.swift).
    func backup() async throws -> StoredBackup { try await get("/asks/backup") }
    /// 409 when another device saved since `version` was read.
    func putBackup(_ blob: String, version: Int) async throws {
        _ = try await send("PUT", "/asks/backup", json: ["blob": blob, "version": version])
    }

    func asks() async throws -> [SealedAskList.Row] { (try await get("/asks") as SealedAskList).asks }

    func removeAsk(_ id: String) async throws { _ = try await send("DELETE", "/asks/\(id)") }

    /// The words of a spoken answer, sealed on this phone. Nil clears them.
    func saveTranscript(_ askId: String, sealed: String?) async throws {
        _ = try await send("PUT", "/asks/\(askId)/transcript", json: ["text": sealed ?? NSNull()])
    }

    /// v=2: this app can open spoken replies. Without it the server leaves them out.
    func publicAsk(_ token: String) async throws -> SealedPublicAsk { try await get("/asks/public/\(token)?v=2", auth: false) }

    /// The answer, or one spoken reply to it.
    func sealedAudio(_ token: String, reply: String? = nil) async throws -> Data {
        try await send("GET", "/asks/public/\(token)/audio" + (reply.map { "/reply/\($0)" } ?? ""), auth: false)
    }

    // from=asker: nobody needs telling about a reply the asker made themselves.
    func reply(_ token: String, sealedName: String, sealedBody: String) async throws {
        _ = try await send("POST", "/asks/public/\(token)/replies" + query(["from": "asker"]),
                           json: ["name": sealedName, "body": sealedBody], auth: false)
    }

    func reply(_ token: String, sealedName: String, voice: SealedVoice) async throws {
        let q = voice.query.merging(["name": sealedName, "from": "asker"]) { a, _ in a }
        _ = try await send("POST", "/asks/public/\(token)/replies" + query(q), bytes: voice.bytes, auth: false)
    }
}
