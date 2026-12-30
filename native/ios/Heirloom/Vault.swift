import Foundation
import Security

/// The device's secrets: the session tokens and the per-ask keys. Keychain
/// only, this device only (not synced to iCloud, not in backups to another
/// device): an ask key that left the device would defeat the encryption.
enum Vault {
    private static let service = "blue.heirloom.app"

    static func read(_ name: String) -> Data? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: name,
            kSecReturnData as String: true,
        ]
        var out: AnyObject?
        return SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess ? out as? Data : nil
    }

    /// True when the item is there but cannot be read right now (for example
    /// before the first unlock after a restart). Absent is not unreadable.
    static func unreadable(_ name: String) -> Bool {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: name,
        ]
        let status = SecItemCopyMatching(query as CFDictionary, nil)
        return status != errSecSuccess && status != errSecItemNotFound
    }

    /// Updates in place, so a failed write never leaves the item deleted.
    @discardableResult
    static func write(_ name: String, _ data: Data?) -> Bool {
        let base: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: name,
        ]
        guard let data else {
            let status = SecItemDelete(base as CFDictionary)
            return status == errSecSuccess || status == errSecItemNotFound
        }
        let status = SecItemUpdate(base as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecSuccess { return true }
        guard status == errSecItemNotFound else { return false }
        var add = base
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }

    static func readJSON<T: Decodable>(_ name: String, as type: T.Type) -> T? {
        read(name).flatMap { try? JSONDecoder().decode(T.self, from: $0) }
    }

    static func writeJSON<T: Encodable>(_ name: String, _ value: T?) {
        write(name, value.flatMap { try? JSONEncoder().encode($0) })
    }
}

/// Ask id to key, one store per member: two people sharing a phone must not
/// hold each other's keys. They reach another device only by the recovery code.
struct AskKeys {
    let user: String
    private var name: String { "ask-keys:\(user)" }
    /// The one store everybody shared up to 2.2. Read, never added to.
    private static let shared = "ask-keys"
    private static func read(_ name: String) -> [String: String] { Vault.readJSON(name, as: [String: String].self) ?? [:] }

    var all: [String: String] { Self.read(name) }
    var readable: Bool { !Vault.unreadable(name) }

    /// A key from before is found by the ask's id, which the server gives only
    /// to its owner, and is then moved in with the rest of theirs.
    func key(for askId: String) -> String? {
        if let k = all[askId], AskCrypto.isKey(k) { return k }
        guard let k = Self.read(Self.shared)[askId], AskCrypto.isKey(k) else { return nil }
        add([askId: k])
        return k
    }

    /// Adds what this device was missing. The keys exist nowhere else: if they
    /// cannot be read right now, writing would replace every one of them, so do not.
    @discardableResult
    func add(_ more: [String: String]) -> Bool {
        guard readable else { return false }
        let new = more.filter { AskCrypto.isKey($0.value) }
        return Vault.write(name, try? JSONEncoder().encode(all.merging(new) { here, _ in here }))
    }

    func forget(_ askIds: [String]) {
        for store in [name, Self.shared] where !Vault.unreadable(store) {
            var keys = Self.read(store)
            guard askIds.contains(where: { keys[$0] != nil }) else { continue }
            askIds.forEach { keys[$0] = nil }
            Vault.writeJSON(store, keys)
        }
    }

    /// Everything of this member's, and nothing of anybody else's.
    func forgetAll() {
        forget(Array(all.keys))
        Vault.write(name, nil)
    }
}

/// What this device remembers about one person its member asks. Same fields as
/// the web's people.ts, because the two meet in the recovery copy.
struct Person: Codable, Equatable {
    var relation: String?
    /// When this was last changed, in milliseconds: the newer of two devices wins.
    var at: Double?
    /// "died" or "quiet": no waiting, no suggestions, not in "everyone together".
    var rest: String?
}

/// Names and small marks (heard, hard, resting, unsent). Names are private, so
/// they live beside the keys and leave the device only locked.
struct Remembered: Codable, Equatable {
    var people: [String: Person] = [:]
    /// "ask-heard:<token>" and so on, spelled as the web spells them.
    var marks: Set<String> = []

    // Per member, like the keys.
    private static func name(_ user: String) -> String { "ask-remembered:\(user)" }
    static func key(_ name: String) -> String { name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }

    /// Nil when nothing was ever kept here, or it cannot be read right now.
    static func load(_ user: String) -> Remembered? { Vault.readJSON(name(user), as: Remembered.self) }
    static func readable(_ user: String) -> Bool { !Vault.unreadable(name(user)) }
    func save(_ user: String) { if Self.readable(user) { Vault.writeJSON(Self.name(user), self) } }
    static func forget(_ user: String) { Vault.write(name(user), nil) }

    mutating func merge(people other: [String: Person], marks more: [String]) {
        for (k, p) in other where people[k] == nil || (p.at ?? 0) > (people[k]?.at ?? 0) { people[k] = p }
        marks.formUnion(more.filter(Backup.isMark))
    }
}
