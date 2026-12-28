import Foundation

struct Session: Codable {
    var token: String
    var refreshToken: String
    var firstName: String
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
struct StarterPrompts: Decodable {
    struct Prompt: Decodable, Identifiable { let id: String; let prompt_text: String }
    let prompts: [Prompt]
}
struct CreatedAsk: Decodable {
    struct Ask: Decodable { let id: String; let token: String }
    let ask: Ask
}
struct SealedAskList: Decodable {
    struct Row: Decodable { let id, token, question, toName: String; let answeredAt: String?; let createdAt: String; let replies: Int }
    let asks: [Row]
}
struct SealedPublicAsk: Decodable {
    struct Reply: Decodable { let name, body, createdAt: String }
    let question, toName, fromName: String
    let answeredAt: String?
    let answerText: String?
    let hasAudio: Bool
    let audioType: String?
    let replies: [Reply]
}
private struct Empty: Decodable {}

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

    private func request(_ method: String, _ path: String, json: [String: Any]? = nil, auth: Bool) -> URLRequest {
        var r = URLRequest(url: URL(string: base.absoluteString + path)!)
        r.httpMethod = method
        if let json {
            r.httpBody = try? JSONSerialization.data(withJSONObject: json)
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        if auth, let t = session?.token { r.setValue("Bearer \(t)", forHTTPHeaderField: "Authorization") }
        return r
    }

    private func send(_ method: String, _ path: String, json: [String: Any]? = nil, auth: Bool = true, retried: Bool = false) async throws -> Data {
        let (data, response) = try await URLSession.shared.data(for: request(method, path, json: json, auth: auth))
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401, auth, !retried, try await refresh() {
            return try await send(method, path, json: json, auth: auth, retried: true)
        }
        guard (200..<300).contains(status) else {
            let message = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
            throw APIError(status: status, message: message ?? "Something went wrong. Please try again.")
        }
        return data
    }

    private func refresh() async throws -> Bool {
        guard let old = session else { return false }
        let (data, response) = try await URLSession.shared.data(
            for: request("POST", "/auth/refresh", json: ["refreshToken": old.refreshToken], auth: false))
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              let fresh = try? JSONDecoder().decode(AuthResponse.self, from: data),
              let token = fresh.token, let refreshToken = fresh.refreshToken else {
            store(nil)
            return false
        }
        store(Session(token: token, refreshToken: refreshToken, firstName: old.firstName))
        return true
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

    /// Remembered so sign-out can stop notices to this phone.
    private var pushToken: String?

    func registerPush(_ token: String) async {
        guard session != nil else { return }
        pushToken = token
        _ = try? await send("POST", "/push/register", json: ["token": token, "platform": "ios"])
    }

    func signOut() async {
        if let pushToken { _ = try? await send("DELETE", "/push/unregister", json: ["token": pushToken]) }
        _ = try? await send("POST", "/auth/logout")
        store(nil)
    }

    // MARK: asks

    func starterPrompts() async throws -> [StarterPrompts.Prompt] {
        (try await get("/threads/starter-prompts?audience=parent") as StarterPrompts).prompts
    }

    func createAsk(sealedQuestion: String, sealedToName: String) async throws -> CreatedAsk.Ask {
        try JSONDecoder().decode(CreatedAsk.self, from: try await send(
            "POST", "/asks", json: ["question": sealedQuestion, "toName": sealedToName])).ask
    }

    func asks() async throws -> [SealedAskList.Row] { (try await get("/asks") as SealedAskList).asks }

    func removeAsk(_ id: String) async throws { _ = try await send("DELETE", "/asks/\(id)") }

    func publicAsk(_ token: String) async throws -> SealedPublicAsk { try await get("/asks/public/\(token)", auth: false) }

    func sealedAudio(_ token: String) async throws -> Data { try await send("GET", "/asks/public/\(token)/audio", auth: false) }

    func reply(_ token: String, sealedName: String, sealedBody: String) async throws {
        _ = try await send("POST", "/asks/public/\(token)/replies", json: ["name": sealedName, "body": sealedBody], auth: false)
    }
}
