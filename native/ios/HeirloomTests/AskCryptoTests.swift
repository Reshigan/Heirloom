import AVFoundation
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

    func testBookKeepsWordsAsWordsAndRendersPages() throws {
        let page = BookPage(id: "1", question: "Where <b>were</b> you born?", toName: "Gogo & Co",
                            answeredAt: "2026-12-28 10:00:00", answerText: "<script>alert(1)</script>",
                            listenLink: URL(string: "https://heirloom.blue/q/t#k"), replies: [("Thandi", "\"Thank you\"")])
        let text = Book.text([page])
        // Their words stay words: markup-looking text is printed as written.
        XCTAssertTrue(text.string.contains("<script>alert(1)</script>"))
        XCTAssertTrue(text.string.contains("Gogo & Co"))
        var codes = 0
        text.enumerateAttribute(.attachment, in: NSRange(location: 0, length: text.length)) { v, _, _ in if v != nil { codes += 1 } }
        XCTAssertEqual(codes, 1)
        XCTAssertTrue(Book.day("2026-12-28 10:00:00").contains("2026"))

        // Render to PDF the way the print sheet does.
        let renderer = UIPrintPageRenderer()
        renderer.addPrintFormatter(Book.formatter([page]), startingAtPageAt: 0)
        let paper = CGRect(x: 0, y: 0, width: 595, height: 842)
        renderer.setValue(paper, forKey: "paperRect")
        renderer.setValue(paper.insetBy(dx: 0, dy: 0), forKey: "printableRect")
        let pdf = NSMutableData()
        UIGraphicsBeginPDFContextToData(pdf, paper, nil)
        XCTAssertGreaterThan(renderer.numberOfPages, 0)
        for i in 0..<renderer.numberOfPages {
            UIGraphicsBeginPDFPage()
            renderer.drawPage(at: i, in: UIGraphicsGetPDFContextBounds())
        }
        UIGraphicsEndPDFContext()
        XCTAssertGreaterThan(pdf.length, 2000)
        if let out = ProcessInfo.processInfo.environment["BOOK_PDF_OUT"] { pdf.write(toFile: out, atomically: true) }
    }

    // What browsers hand us. MediaRecorder writes fragmented MP4 (AAC); the
    // web page now prefers it because it is the one format every phone plays.
    func testPlaysWhatBrowsersRecord() throws {
        func fixture(_ name: String, _ ext: String) throws -> Data {
            try Data(contentsOf: try XCTUnwrap(Bundle(for: Self.self).url(forResource: name, withExtension: ext)))
        }
        for (name, ext) in [("browser", "mp4"), ("plain", "m4a")] {
            let player = try AVAudioPlayer(data: try fixture(name, ext))
            XCTAssertTrue(player.prepareToPlay(), "\(name).\(ext) did not prepare")
            XCTAssertEqual(player.duration, 3, accuracy: 0.5, "\(name).\(ext) has no usable duration")
        }
        // WebM/Opus (older Chrome, Firefox) is the known gap: the app must
        // fail cleanly and offer the link, which the answer screen does.
        XCTAssertThrowsError(try AVAudioPlayer(data: try fixture("browser", "webm")))
    }

    // The voice line is drawn from the sound itself, measured in memory.
    func testVoiceShapeIsMeasuredFromTheRecording() throws {
        func fixture(_ name: String, _ ext: String) throws -> Data {
            try Data(contentsOf: try XCTUnwrap(Bundle(for: Self.self).url(forResource: name, withExtension: ext)))
        }
        for (name, ext) in [("browser", "mp4"), ("plain", "m4a")] {
            let peaks = try XCTUnwrap(VoiceShape.peaks(try fixture(name, ext)), "\(name).\(ext) gave no shape")
            XCTAssertEqual(peaks.count, RecordingPlayer.bars)
            XCTAssertEqual(peaks.max() ?? 0, 1, accuracy: 0.001, "\(name).\(ext) is not scaled to its loudest moment")
            XCTAssertTrue(peaks.allSatisfy { (0...1).contains($0) })
        }
        // What cannot be decoded gives no shape; the player then draws as it plays.
        XCTAssertNil(VoiceShape.peaks(try fixture("browser", "webm")))
        XCTAssertNil(VoiceShape.peaks(Data("not audio".utf8)))

        // Silence, then a tone at half strength, then at full: the bars say so.
        let rate = 8000
        var wav = Data()
        func le<T: FixedWidthInteger>(_ v: T) { withUnsafeBytes(of: v.littleEndian) { wav.append(contentsOf: $0) } }
        wav.append(contentsOf: Array("RIFF".utf8)); le(UInt32(36 + rate * 6)); wav.append(contentsOf: Array("WAVEfmt ".utf8))
        le(UInt32(16)); le(UInt16(1)); le(UInt16(1)); le(UInt32(rate)); le(UInt32(rate * 2)); le(UInt16(2)); le(UInt16(16))
        wav.append(contentsOf: Array("data".utf8)); le(UInt32(rate * 6))
        for i in 0..<rate * 3 {
            let loud = i < rate ? 0.0 : i < rate * 2 ? 5000.0 : 10000.0
            le(Int16(loud * sin(Double(i) * 2 * .pi * 440 / Double(rate))))
        }
        let shape = try XCTUnwrap(VoiceShape.peaks(wav))
        XCTAssertEqual(shape[5], 0, accuracy: 0.01)
        XCTAssertEqual(shape[28], 0.5, accuracy: 0.03)
        XCTAssertEqual(shape[50], 1, accuracy: 0.01)
    }

    func testWaitingWordsAndWhenSendAgainIsOffered() {
        let now = Date()
        func ask(daysOld: Double, answered: Bool = false) -> Ask {
            Ask(id: "1", token: "t", key: "k", question: "q", toName: "Gogo", answeredAt: answered ? "2026-12-28 10:00:00" : nil,
                replies: 0, createdAt: now.addingTimeInterval(-daysOld * 86400))
        }
        XCTAssertEqual(ask(daysOld: 0).waiting(now: now), "Sent today. Waiting for Gogo.")
        XCTAssertEqual(ask(daysOld: 1).waiting(now: now), "Sent yesterday. Waiting for Gogo.")
        XCTAssertFalse(ask(daysOld: 2.9).canSendAgain(now: now))
        XCTAssertTrue(ask(daysOld: 3).canSendAgain(now: now))
        XCTAssertFalse(ask(daysOld: 9, answered: true).canSendAgain(now: now))
    }
}
