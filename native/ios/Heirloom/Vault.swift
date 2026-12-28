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

    static func write(_ name: String, _ data: Data?) {
        let base: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: name,
        ]
        SecItemDelete(base as CFDictionary)
        guard let data else { return }
        var add = base
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(add as CFDictionary, nil)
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

    static func remember(_ askId: String, _ key: String) {
        var keys = all
        keys[askId] = key
        Vault.writeJSON(name, keys)
    }

    static func forget(_ askId: String) {
        var keys = all
        keys[askId] = nil
        Vault.writeJSON(name, keys)
    }

    static func forgetAll() { Vault.write(name, nil) }
}
