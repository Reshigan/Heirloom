import XCTest
@testable import Heirloom

final class AskCryptoTests: XCTestCase {
    // native/test-vector.json: sealed by the web algorithm.
    let key = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"
    let sealed = "e2e:v1:AAECAwQFBgcICQoLEGq3b+WSo2itNf/ukYEXGPCzp02fDn8bSgKSpWgZINtvMMKVxKQtCRLqTB0wH7cqKpnqMd2X4Q=="

    func testOpensWhatTheWebSealed() throws {
        XCTAssertEqual(try AskCrypto.openText(sealed, key: key), "What was the house you grew up in like?")
    }

    func testRoundTripAndWrongKey() throws {
        let k = AskCrypto.newKey()
        XCTAssertTrue(AskCrypto.isKey(k))
        let s = try AskCrypto.sealText("Samp and beans — every Sunday.", key: k)
        XCTAssertTrue(s.hasPrefix("e2e:v1:"))
        XCTAssertFalse(s.contains("Samp"))
        XCTAssertEqual(try AskCrypto.openText(s, key: k), "Samp and beans — every Sunday.")
        XCTAssertThrowsError(try AskCrypto.openText(s, key: AskCrypto.newKey()))
        XCTAssertThrowsError(try AskCrypto.openText("plain words", key: k))
    }

    func testBytesAreIvThenCiphertextThenTag() throws {
        let k = AskCrypto.newKey()
        let plain = Data([1, 2, 3, 4, 5])
        let s = try AskCrypto.seal(plain, key: k)
        XCTAssertEqual(s.count, 12 + plain.count + 16)
        XCTAssertEqual(try AskCrypto.open(s, key: k), plain)
    }
}
