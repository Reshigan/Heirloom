import CryptoKit
import Foundation

/// End-to-end encryption for the Ask loop. Must stay byte-compatible with
/// `cloudflare/frontend/src/lib/askCrypto.ts` (see docs/NATIVE_APP_SPEC.md):
/// AES-256-GCM, sealed form = 12-byte iv, ciphertext, 16-byte tag, which is
/// exactly CryptoKit's `combined` representation.
enum AskCrypto {
    static let prefix = "e2e:v1:"

    enum Failure: Error { case badKey, notSealed, badText }

    /// A new key as the 43-character base64url string that rides in the link.
    static func newKey() -> String {
        SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }.base64URL
    }

    static func isKey(_ s: String?) -> Bool {
        guard let s else { return false }
        return s.range(of: "^[A-Za-z0-9_-]{43}$", options: .regularExpression) != nil
    }

    private static func symmetric(_ key: String) throws -> SymmetricKey {
        guard isKey(key), let raw = Data(base64URL: key), raw.count == 32 else { throw Failure.badKey }
        return SymmetricKey(data: raw)
    }

    static func seal(_ plain: Data, key: String) throws -> Data {
        guard let combined = try AES.GCM.seal(plain, using: symmetric(key)).combined else { throw Failure.badKey }
        return combined
    }

    /// Throws if the key is wrong or the bytes were altered.
    static func open(_ sealed: Data, key: String) throws -> Data {
        let k = try symmetric(key)
        do { return try AES.GCM.open(AES.GCM.SealedBox(combined: sealed), using: k) } catch { throw Failure.badKey }
    }

    static func sealText(_ text: String, key: String) throws -> String {
        prefix + (try seal(Data(text.utf8), key: key)).base64EncodedString()
    }

    static func openText(_ sealed: String, key: String) throws -> String {
        guard sealed.hasPrefix(prefix), let bytes = Data(base64Encoded: String(sealed.dropFirst(prefix.count))) else {
            throw Failure.notSealed
        }
        guard let text = String(data: try open(bytes, key: key), encoding: .utf8) else { throw Failure.badText }
        return text
    }

    /// The link a relative opens. The key rides after the #, which no browser sends to a server.
    static func link(token: String, key: String) -> URL {
        URL(string: "https://heirloom.blue/q/\(token)#\(key)")!
    }
}

extension Data {
    var base64URL: String {
        base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    init?(base64URL s: String) {
        var b64 = s.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while b64.count % 4 != 0 { b64 += "=" }
        self.init(base64Encoded: b64)
    }
}
