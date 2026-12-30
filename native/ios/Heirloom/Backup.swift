import CryptoKit
import Foundation

/// One code that brings every voice back after a lost phone. The same format
/// as `cloudflare/frontend/src/lib/askBackup.ts`, so a code made on the web
/// opens here and the other way round.
///
/// It locks a copy of the ask keys, with what is remembered beside them, under
/// a code made here. The server keeps the locked copy and never sees the code,
/// so nobody can recover a lost one. The screen says so.
enum Backup {
    struct Copy: Codable { var keys: [String: String]; var people: [String: Person]; var marks: [String] }

    // No I, L, O or U: read aloud or copied by hand, they are mistaken for others.
    private static let letters = Array("0123456789ABCDEFGHJKMNPQRSTVWXYZ")

    static func isMark(_ s: String) -> Bool {
        s.range(of: "^ask-(heard|hard|resting):[A-Za-z0-9_-]+$", options: .regularExpression) != nil
    }

    /// Six groups of four: 120 bits from the system's secure generator.
    static func newCode() -> String { tidy(String((0..<24).map { _ in letters.randomElement()! })) }

    /// What someone typed, as it was made: case, spaces and look-alike letters forgiven.
    static func tidy(_ typed: String) -> String {
        let clean = Array(typed.uppercased()
            .replacingOccurrences(of: "O", with: "0")
            .replacingOccurrences(of: "[IL]", with: "1", options: .regularExpression)
            .replacingOccurrences(of: "[^0-9A-Z]", with: "", options: .regularExpression))
        return stride(from: 0, to: clean.count, by: 4)
            .map { String(clean[$0..<min($0 + 4, clean.count)]) }.joined(separator: "-")
    }

    /// The code is 120 random bits, so one hash is enough: there is nothing to guess.
    private static func key(_ code: String) -> String {
        Data(SHA256.hash(data: Data("heirloom-backup:\(code)".utf8))).base64URL
    }

    static func lock(_ copy: Copy, code: String) throws -> String {
        try AskCrypto.sealText(String(decoding: JSONEncoder().encode(copy), as: UTF8.self), key: key(code))
    }

    /// Throws if the code is wrong.
    static func open(_ blob: String, code: String) throws -> Copy {
        try JSONDecoder().decode(Copy.self, from: Data(AskCrypto.openText(blob, key: key(code)).utf8))
    }

    // MARK: this device's code, one per member: two people sharing a phone must never share a code

    private static func slot(_ user: String) -> String { "ask-code:\(user)" }
    static func savedCode(_ user: String) -> String? { Vault.read(slot(user)).flatMap { String(data: $0, encoding: .utf8) } }
    static func keep(_ code: String, for user: String) -> Bool { Vault.write(slot(user), Data(code.utf8)) }
    static func forgetCode(_ user: String) { Vault.write(slot(user), nil); setReplacing(false, for: user) }

    /// A new code was made for a lost one, and the old copy has not been written
    /// over yet. Until it is, the new code must not be judged against the old copy.
    static func replacing(_ user: String) -> Bool { Vault.read(slot(user) + ":new") != nil }
    static func setReplacing(_ on: Bool, for user: String) { Vault.write(slot(user) + ":new", on ? Data([1]) : nil) }
}
