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

/// Ask id to key. ponytail: one device only, like the web's localStorage.
/// Cross-device needs a per-account key the server cannot read.
enum AskKeys {
    private static let name = "ask-keys"
    private static var all: [String: String] { Vault.readJSON(name, as: [String: String].self) ?? [:] }

    static func key(for askId: String) -> String? {
        let k = all[askId]
        return AskCrypto.isKey(k) ? k : nil
    }

    /// The keys exist nowhere else. If they cannot be read right now, writing
    /// would replace every one of them with a single key, so do not write.
    @discardableResult
    static func remember(_ askId: String, _ key: String) -> Bool {
        guard !Vault.unreadable(name) else { return false }
        var keys = all
        keys[askId] = key
        return Vault.write(name, try? JSONEncoder().encode(keys))
    }

    static func forget(_ askId: String) {
        guard !Vault.unreadable(name) else { return }
        var keys = all
        keys[askId] = nil
        Vault.writeJSON(name, keys)
    }

    static func forgetAll() { Vault.write(name, nil) }
}
