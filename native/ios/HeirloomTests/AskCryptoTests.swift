import AVFoundation
import PDFKit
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
        let s = try AskCrypto.sealText("Lemon cake — every Sunday.", key: k)
        XCTAssertTrue(s.hasPrefix("e2e:v1:"))
        XCTAssertFalse(s.contains("Lemon"))
        XCTAssertEqual(try AskCrypto.openText(s, key: k), "Lemon cake — every Sunday.")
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
        let page = BookPage(id: "1", question: "Where <b>were</b> you born?", toName: "Rose & Co",
                            answeredAt: "2026-12-28 10:00:00", answerText: "<script>alert(1)</script>",
                            listenLink: URL(string: "https://heirloom.blue/q/t#k"),
                            levels: (0..<64).map { 0.5 + 0.49 * sin(Double($0) / 3) * cos(Double($0) / 11) },
                            replies: [("Maya", "\"Thank you\"")])
        // A second answer, typed, so the book has more than one page to turn.
        let typed = BookPage(id: "2", question: "What was your first job?", toName: "Rose & Co", answeredAt: "2026-12-30 10:00:00",
                             answerText: String(repeating: "I swept the floor of a bakery before school. ", count: 12), listenLink: nil, replies: [])
        let text = Book.text([page])
        // Their words stay words: markup-looking text is printed as written.
        XCTAssertTrue(text.contains("<script>alert(1)</script>"))
        XCTAssertTrue(text.contains("Rose & Co"))
        XCTAssertTrue(text.contains("Maya: \"Thank you\""))
        XCTAssertEqual(Book.title([page]), "Rose & Co", "one person's book is titled with their name alone")
        XCTAssertTrue(text.hasPrefix("Rose & Co\nHeirloom\n"), "the cover is the name and the imprint")
        XCTAssertTrue(text.contains("The shape on the cover is Rose & Co’s voice, answering the first question in this book."))
        // More than one person: the names, as the web titles it.
        func by(_ name: String) -> BookPage { BookPage(id: name, question: "q", toName: name, answeredAt: "2026-12-28 10:00:00", answerText: "a", listenLink: nil, replies: []) }
        XCTAssertEqual(Book.title([by("Rose"), by("Daniel"), by("Rose")]), "Rose, Daniel")
        XCTAssertEqual(Book.title(["Rose", "Daniel", "Mei", "Sam"].map(by)), "Rose, Daniel, Mei and others")
        XCTAssertTrue(Book.day("2026-12-28 10:00:00").contains("2026"))

        // Render to PDF the way the print sheet does.
        let pdf = Book.pdf([page, typed])
        let doc = try XCTUnwrap(CGPDFDocument(CGDataProvider(data: pdf as CFData)!))
        XCTAssertEqual(doc.numberOfPages, 6, "a cover, a spread for each answer, and the last page")
        XCTAssertEqual(doc.page(at: 1)?.getBoxRect(.mediaBox).size, CGSize(width: 442, height: 663), "156 x 234 mm, as the web and Android print it")
        if let out = ProcessInfo.processInfo.environment["BOOK_PDF_OUT"] { try pdf.write(to: URL(fileURLWithPath: out)) }

        // The thirteen answers the web and Android print too (book.json), so the three books can be laid on each other.
        struct Shared: Decodable {
            struct Answer: Decodable {
                struct Reply: Decodable { let name: String; let body: String? }
                let index: Int
                let to, question, answeredAt: String
                let text, transcript, levels: String?
                let replies: [Reply]
            }
            let answers: [Answer]
        }
        let shared = try JSONDecoder().decode(Shared.self, from: Data(contentsOf: try XCTUnwrap(Bundle(for: Self.self).url(forResource: "book", withExtension: "json"))))
        let twelve = shared.answers.map { a in // the app's own reading: BookView.load
            BookPage(id: "b\(a.index)", question: a.question, toName: a.to, answeredAt: a.answeredAt, answerText: a.text, transcript: a.transcript,
                     listenLink: a.text == nil ? URL(string: "https://heirloom.blue/q/token\(a.index)#k7Jd0aVb3mQx9LpR2sTu5w") : nil,
                     levels: VoiceShape.decode(a.levels), replies: a.replies.compactMap { r in r.body.map { (r.name, $0) } })
        }
        XCTAssertEqual(twelve.count, 13)
        let book = Book.pdf(twelve)
        let read = try XCTUnwrap(PDFDocument(data: book))
        XCTAssertGreaterThanOrEqual(read.pageCount, 14)
        // The words can be read back off the page whole.
        XCTAssertTrue(read.string?.contains("Rose, Pieter") ?? false)
        XCTAssertTrue(read.string?.contains("floor polish") ?? false)
        // A reply that was spoken has no words: it is not in the book.
        XCTAssertTrue(shared.answers[4].replies.contains { $0.body == nil })
        XCTAssertFalse(read.string?.contains("Sam") ?? true)
        // The second long answer turns the page with four lines or more on each side.
        func holds(_ i: Int, _ words: String) -> Bool { read.page(at: i)?.string?.replacingOccurrences(of: "\n", with: " ").contains(words) ?? false }
        let from = try XCTUnwrap((0..<read.pageCount).first { holds($0, "grandfather turned eighty") })
        let to = try XCTUnwrap((0..<read.pageCount).first { holds($0, "with the window open.") })
        XCTAssertGreaterThan(to, from, "the long answer does not turn the page")
        for i in from...to {
            // Its first sheet also carries the name.
            let lines = (read.page(at: i)?.string ?? "").split(separator: "\n").filter { $0.count > 3 }.count
            XCTAssertGreaterThanOrEqual(lines, i == from ? 5 : 4, "sheet \(i + 1) holds \(lines) lines of the long answer")
        }
        // Every face in the file carries the map from its glyphs to letters.
        let raw = try XCTUnwrap(String(data: book, encoding: .isoLatin1))
        let roman = raw.components(separatedBy: "/Encoding /MacRomanEncoding").count - 1
        let told = try NSRegularExpression(pattern: "/MacRomanEncoding[^<>]*/ToUnicode \\d+ 0 R >>").numberOfMatches(in: raw, range: NSRange(location: 0, length: raw.utf16.count))
        XCTAssertGreaterThan(told, 0)
        XCTAssertEqual(told * 2, roman, "a Mac Roman face was left without its map")
        // An answer never turns the page with fewer than four lines on either side.
        let long = String(repeating: "We lived at the top of the hill, and every Sunday my mother was up before the light to start the bread. ", count: 18)
        for extra in 0..<6 {
            let p = BookPage(id: "w", question: "q", toName: "Rose", answeredAt: "2026-12-04 10:00:00",
                             answerText: long + String(repeating: "One more line of words to move the end of the answer along the page. ", count: extra), listenLink: nil, replies: [])
            let doc = try XCTUnwrap(PDFDocument(data: Book.pdf([p])))
            // Sheet 2 is the question. Sheets 3 and 4 hold the answer: count the lines of it on each (12 point lines; the number at the foot is 9).
            for i in 2..<doc.pageCount - 1 {
                let lines = (doc.page(at: i)?.string ?? "").split(separator: "\n").filter { $0.count > 3 }.count
                XCTAssertGreaterThanOrEqual(lines, 4, "sheet \(i + 1) of \(doc.pageCount) holds \(lines) lines with \(extra) more")
            }
        }
        if let dir = ProcessInfo.processInfo.environment["SNAP_DIR"] {
            try book.write(to: URL(fileURLWithPath: "\(dir)/book.pdf"))
            try Book.day("2026-12-01 10:00:00").appending(" | \(Locale.current.identifier)\n").write(toFile: "\(dir)/book-date.txt", atomically: true, encoding: .utf8)
        }

        // Rings are a voice. With no levels there are none, on screen or in ink.
        XCTAssertFalse(VoiceShape.has(nil))
        XCTAssertFalse(VoiceShape.has(VoiceShape.still))
        XCTAssertTrue(VoiceShape.has(page.levels))
        // The button face ships: a missing font falls back without a word.
        XCTAssertNotNil(UIFont(name: "SourceSerif4-Semibold", size: 20))
    }

    /// The book is set in spreads (lib/bookSpread.ts on the web): a question is always on a left sheet, an even one,
    /// however many sheets the answer before it took, and the sheet left empty for that carries no number.
    func testEveryQuestionIsOnALeftPage() throws {
        let line = "We lived at the top of the hill, and every Sunday my mother was up before the light to start the bread. "
        // Short answers, and long ones of three lengths.
        let pages = [1, 40, 1, 75, 110, 1, 40, 40, 1].enumerated().map { i, n in
            BookPage(id: "\(i)", question: "Question number \(i + 1) of the book?", toName: "Rose", answeredAt: "2026-12-04 10:00:00",
                     answerText: String(repeating: line, count: n), listenLink: nil, replies: [])
        }
        let doc = try XCTUnwrap(PDFDocument(data: Book.pdf(pages)))
        func said(_ i: Int) -> String { (doc.page(at: i)?.string ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
        var empty = 0, full = 0, before = 0
        for n in 1...pages.count {
            let at = try XCTUnwrap((0..<doc.pageCount).first { said($0).hasPrefix("Question number \(n) of") }, "question \(n) is not in the book")
            XCTAssertEqual((at + 1) % 2, 0, "question \(n) is on page \(at + 1), a right page")
            XCTAssertEqual(said(at), "Question number \(n) of the book?\n\(at + 1)", "the question does not have its page to itself")
            // An answer that took an even number of sheets, and only that, is followed by one empty sheet with no number on it.
            if n > 1 {
                let blank = said(at - 1).isEmpty, answer = at - before - 1 - (blank ? 1 : 0)
                XCTAssertEqual(blank, answer % 2 == 0, "answer \(n - 1) took \(answer) pages and page \(at) is \(blank ? "empty" : "not empty")")
                if blank { empty += 1 } else if answer > 1 { full += 1 }
            }
            before = at
        }
        XCTAssertGreaterThan(empty, 0, "no long answer here took an even number of pages")
        XCTAssertGreaterThan(full, 0, "no long answer here took an odd number of pages")
        XCTAssertEqual((0..<doc.pageCount).filter { said($0).isEmpty }.count, empty, "a page is empty that is not before a question")
        XCTAssertNotEqual(said(doc.pageCount - 1), "", "nothing is left empty before the last page")
        XCTAssertTrue(said(doc.pageCount - 2).contains("Sunday"), "the last page follows the last answer")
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

    // Numbers printed by cloudflare/frontend/src/lib/voiceShape.ts itself.
    func testVoiceShapeMatchesTheWeb() throws {
        let samples = (0..<300).map { 0.02 + 0.2 * abs(sin(Double($0) / 9) * sin(Double($0) / 31)) }
        let code = "0379953aefd839cc9513224427bdc83aeec7278740037aa729efe928cc951214"
        XCTAssertEqual(VoiceShape.encode(try XCTUnwrap(VoiceShape.levels(samples))), code)
        let levels = try XCTUnwrap(VoiceShape.decode(code))
        XCTAssertEqual(VoiceShape.encode(levels), code)
        // One level string, one radius, on the web, here and on Android: review3/radius.txt,
        // the output of cloudflare/frontend/scripts/check-voice-shape.mjs.
        let shared = try XCTUnwrap(VoiceShape.decode("850a61adaca5398524ebdca850ada951bcacfd718fc9ba849cddc751cbcba740"))
        for (ring, radius) in [(0.0, 0.2231232512), (4, 0.44543065173333335), (8, 0.6412970338986668)] {
            XCTAssertEqual(VoiceShape.radius(shared, ring: ring, turn: 0.25), radius, accuracy: 1e-9)
        }
        XCTAssertEqual(VoiceShape.radius(VoiceShape.still, ring: 8, turn: 0.3), 0.56, accuracy: 1e-12)
        XCTAssertNil(VoiceShape.decode(String(code.dropLast())))
        XCTAssertNil(VoiceShape.decode(code.uppercased()))
        XCTAssertNil(VoiceShape.levels([0, 0.001]))
    }

    // A recording that came without a shape gets one from its own sound.
    func testVoiceShapeIsMeasuredFromTheRecording() throws {
        func fixture(_ name: String, _ ext: String) throws -> Data {
            try Data(contentsOf: try XCTUnwrap(Bundle(for: Self.self).url(forResource: name, withExtension: ext)))
        }
        for (name, ext) in [("browser", "mp4"), ("plain", "m4a")] {
            let audio = try fixture(name, ext)
            let levels = try XCTUnwrap(VoiceShape.samples(audio).flatMap(VoiceShape.levels), "\(name).\(ext) gave no shape")
            XCTAssertEqual(levels.count, 64)
            XCTAssertTrue(levels.allSatisfy { (0...1).contains($0) })
            XCTAssertEqual(Scratch.ending(audio), "m4a")
        }
        XCTAssertEqual(Scratch.ending(try fixture("browser", "webm")), "webm")
        // What cannot be decoded gives no shape; the water then stays still.
        XCTAssertNil(VoiceShape.samples(try fixture("browser", "webm")))
        XCTAssertNil(VoiceShape.samples(Data("not audio".utf8)))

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
        let shape = try XCTUnwrap(VoiceShape.samples(wav).flatMap(VoiceShape.levels))
        XCTAssertEqual(shape[5], 0, accuracy: 0.01)
        XCTAssertEqual(shape[32], 0.5.squareRoot(), accuracy: 0.03)
        XCTAssertEqual(shape[56], 1, accuracy: 0.01)
        XCTAssertEqual(Scratch.ending(wav), "wav")
    }

    // web-backup.json was written by cloudflare/frontend/src/lib/askBackup.ts.
    func testOpensARecoveryCopyMadeOnTheWeb() throws {
        struct Web: Decodable { let code, blob: String }
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "web-backup", withExtension: "json"))
        let web = try JSONDecoder().decode(Web.self, from: Data(contentsOf: url))
        // Typed by hand: no dashes, small letters, a look-alike O for the 0.
        let typed = web.code.lowercased().replacingOccurrences(of: "-", with: " ").replacingOccurrences(of: "0", with: "o")
        XCTAssertEqual(Backup.tidy(typed), web.code)
        let copy = try Backup.open(web.blob, code: Backup.tidy(typed))
        XCTAssertEqual(copy.keys, ["ask-1": key])
        XCTAssertEqual(copy.people["rose"]?.relation, "grandparent")
        XCTAssertEqual(copy.people["أمينة"]?.rest, "died")
        XCTAssertEqual(Set(copy.marks), ["ask-heard:tok_1-A", "ask-hard:tok_2"]) // "unsent" stays on its own device
        XCTAssertThrowsError(try Backup.open(web.blob, code: Backup.newCode()))

        // And back: the web's own openBackup is run on this file by hand.
        let code = Backup.newCode()
        XCTAssertNotNil(code.range(of: "^([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}$", options: .regularExpression))
        let blob = try Backup.lock(copy, code: code)
        XCTAssertEqual(try Backup.open(blob, code: code).people, copy.people)
        if let out = ProcessInfo.processInfo.environment["BACKUP_OUT"] {
            try JSONEncoder().encode(["code": code, "blob": blob]).write(to: URL(fileURLWithPath: out))
        }
    }

    func testNewerDeviceWinsAndStrangeMarksAreRefused() {
        var here = Remembered(people: ["rose": Person(relation: "mother", at: 2)], marks: ["ask-heard:a"])
        here.merge(people: ["rose": Person(relation: "friend", at: 1), "sam": Person(at: 1, rest: "quiet")],
                   marks: ["ask-hard:b", "ask-unsent:c", "anything"])
        XCTAssertEqual(here.people["rose"]?.relation, "mother")
        XCTAssertEqual(here.people["sam"]?.rest, "quiet")
        XCTAssertEqual(here.marks, ["ask-heard:a", "ask-hard:b"])
    }

    func testQuestionsAreAboutThePerson() {
        XCTAssertEqual(Questions.guess("Mom"), "mother")
        XCTAssertEqual(Questions.guess("أمي"), "mother")
        XCTAssertNil(Questions.guess("Rose"))
        XCTAssertNil(Questions.guess("  "))
        XCTAssertNotEqual(Questions.about("mother"), Questions.about(nil))
        XCTAssertEqual(Questions.next(after: "What small thing always makes you smile?"), "When did you last laugh until it hurt?")
        XCTAssertEqual(Questions.next(after: "Something I wrote myself"), "Is there anything you would like to add? Only if you want to.")
    }

    // A spoken reply has no words. It used to stop the whole answer from opening.
    func testSpokenRepliesOpenAndOneBadReplyIsLeftOut() throws {
        func s(_ t: String) throws -> String { try AskCrypto.sealText(t, key: key) }
        let json: [String: Any] = [
            "question": try s("q"), "toName": try s("Rose"), "fromName": "Maya", "answeredAt": "2026-12-28 10:00:00",
            "answerText": NSNull(), "hasAudio": true, "audioType": "audio/mp4", "transcript": NSNull(), "justUs": true,
            "shape": try s(String(repeating: "f", count: 64)),
            "replies": [
                ["id": "1", "name": try s("Maya"), "body": NSNull(), "hasAudio": true, "audioType": "audio/mp4", "shape": NSNull(), "createdAt": ""],
                ["id": "2", "name": try s("Sam"), "body": try s("Hello"), "hasAudio": false, "audioType": NSNull(), "shape": NSNull(), "createdAt": ""],
                ["id": "3", "name": "not sealed", "body": NSNull(), "hasAudio": true, "createdAt": ""],
            ],
        ]
        let open = try OpenAsk(JSONDecoder().decode(SealedPublicAsk.self, from: JSONSerialization.data(withJSONObject: json)), key: key)
        XCTAssertEqual(open.replies.map(\.name), ["Maya", "Sam"])
        XCTAssertNil(open.replies[0].body)
        XCTAssertTrue(open.replies[0].hasAudio)
        XCTAssertTrue(open.justUs)
        XCTAssertEqual(open.levels, [Double](repeating: 1, count: 64))
    }

    @MainActor func testStandingAndWhoComesFirst() {
        let model = AppModel()
        func ask(_ id: String, _ name: String, days: Double = 0, answered: Bool = false, outcome: String? = nil) -> Ask {
            Ask(id: id, token: "test-\(id)", key: key, question: "q", toName: name, answeredAt: answered ? "2026-12-28 10:00:00" : nil,
                createdAt: Date().addingTimeInterval(-days * 86400), outcome: outcome)
        }
        model.asks = [ask("1", "Daniel", days: 22), ask("2", "Mei", outcome: "declined"), ask("3", "Sam", outcome: "taken_back"),
                      ask("4", "Rose", answered: true), ask("5", "daniel ", answered: false)]
        let people = model.people
        XCTAssertEqual(people.map(\.name), ["Rose", "Daniel", "Mei", "Sam"]) // news first, one Daniel
        XCTAssertEqual(people.map(model.standing), ["A new answer to hear", "No answer here yet",
                                                    "Would rather not answer the last one", "Took an answer back"])
        XCTAssertEqual(model.standing(PersonAsks(name: "Rose", asks: [ask("4", "Rose", answered: true)], rest: "died")), "1 answer, kept")
    }

    // The thread beside a person: review3/dye.txt, the output of the web's dyeForId.
    func testAPersonIsOneDyeEverywhere() {
        XCTAssertEqual(Deep.dyeIndex("Rose"), 1)
        XCTAssertEqual(Deep.dyeIndex(" Pieter"), 7) // a negative hash
        XCTAssertEqual(Deep.dyeIndex("Maya"), 4)
        XCTAssertEqual(Deep.dyeIndex("Søren Æ"), 0)
        XCTAssertEqual(Deep.dyes[1], 0x8a5578)
        XCTAssertEqual(Deep.dyes.count, 10)
    }

    // The water is compiled on the phone, so only this says whether it still compiles.
    @MainActor func testTheWaterCompiles() { XCTAssertTrue(WaterView.works) }

    // The same numbers as the web: voiceShape.test.ts.
    func testTheWaterIsOnesOwn() {
        func ask(_ token: String, _ name: String, answered: Bool = true) -> Ask {
            Ask(id: token, token: token, key: key, question: "q", toName: name, answeredAt: answered ? "x" : nil,
                levels: (0..<64).map { Double($0 % 16) / 15 })
        }
        XCTAssertEqual(MemoryWater.hash("week-Rose"), 1800345815)
        XCTAssertEqual(MemoryWater([ask("t", "Rose", answered: false)]), MemoryWater())
        let one = MemoryWater([ask("b", "Rose")]), two = MemoryWater([ask("c", "rose "), ask("b", "Rose")]), c = one.currents[0]
        XCTAssertEqual(two.seed, one.seed)
        XCTAssertEqual(two.currents[1], c)
        XCTAssertEqual(MemoryWater.colour(link: "b"), c.colour)
        XCTAssertEqual(two.currents[0].colour, c.colour)
        XCTAssertEqual([c.x, c.y, c.swirl, MemoryWater.breath(c, 10)].map { String(format: "%.4f", $0) }, ["0.8184", "0.2541", "-0.9612", "0.6651"])
    }

    /// The plate a book opens with is that member's water, and nothing without answers.
    @MainActor func testTheBookPlateIsOnesOwnWater() throws {
        func ask(_ token: String) -> Ask { Ask(id: token, token: token, key: key, question: "q", toName: "Rose", answeredAt: "x", levels: nil) }
        func bytes(_ i: UIImage?) -> Data? { i?.pngData() }
        defer { WaterView.memories = MemoryWater() }
        WaterView.memories = MemoryWater()
        XCTAssertNil(WaterView.picture())
        try XCTSkipUnless(WaterView.works, "no graphics here")
        WaterView.memories = MemoryWater([ask("b")])
        let one = try XCTUnwrap(bytes(WaterView.picture(width: 90, height: 60)))
        XCTAssertEqual(bytes(WaterView.picture(width: 90, height: 60)), one, "a still picture must not move")
        WaterView.memories = MemoryWater([ask("z")])
        XCTAssertNotEqual(bytes(WaterView.picture(width: 90, height: 60)), one)
    }

    @MainActor func testOnePersonAWeekAndTheOthersInPeace() {
        let model = AppModel()
        func ask(_ name: String, _ days: Double, answered: Bool = true) -> Ask {
            Ask(id: name, token: "week-\(name)", key: key, question: "q", toName: name, answeredAt: answered ? "2026-12-28 10:00:00" : nil,
                createdAt: Date().addingTimeInterval(-days * 86400))
        }
        model.asks = [ask("Rose", 8), ask("Sam", 30), ask("Waiting", 50, answered: false)]
        XCTAssertEqual(model.thisWeek?.name, "Sam")
        model.asks.insert(ask("Mei", 5), at: 0)
        XCTAssertNil(model.thisWeek)
        let first = Questions.about(nil)[0]
        XCTAssertEqual(Questions.fresh(asked: [first], relation: nil), Questions.next(after: first))
        XCTAssertEqual(Questions.fresh(asked: ["My own words"], relation: nil), first)
    }

    func testNamesInOtherScriptsKeepTheirPlace() {
        XCTAssertEqual("Rose".fenced, "Rose")
        XCTAssertEqual("أمينة".fenced, "\u{2068}أمينة\u{2069}")
    }

    func testTheMemberIsReadFromTheSession() {
        let body = Data(#"{"sub":"user-1"}"#.utf8).base64URL
        XCTAssertEqual(Session(token: "a.\(body).c", refreshToken: "", firstName: "").userId, "user-1")
        XCTAssertNil(Session(token: "nonsense", refreshToken: "", firstName: "").userId)
    }

    // MARK: the recovery code against a server that misbehaves

    /// Signs a made-up member in to the stand-in server. Every request of this
    /// process stops there from now on, so nothing here reaches a real one.
    @MainActor private func member(_ id: String) async throws -> AppModel {
        URLProtocol.registerClass(StandInServer.self)
        AskKeys(user: id).forgetAll(); Remembered.forget(id); Backup.forgetCode(id)
        StandInServer.token = "a.\(Data(#"{"sub":"\#(id)"}"#.utf8).base64URL).c"
        _ = try await API.shared.signIn(email: "maya@example.com", password: "x")
        let model = AppModel()
        await model.didSignIn()
        return model
    }

    /// The save of a new code failed: the old copy must not talk the phone out
    /// of it, and the next opening writes over that copy.
    // 2 January 2027: the whole class ran 100 times with 0 failures in 2100 tests (scratchpad/ios-magic/award8-crypto100.log).
    @MainActor func testALostCodeIsReplacedEvenWhenTheFirstSaveFails() async throws {
        let old = try Backup.lock(Backup.Copy(keys: [:], people: [:], marks: []), code: Backup.newCode())
        StandInServer.blob = old; StandInServer.version = 3; StandInServer.saves = false
        let model = try await member("test-one")
        do { try await model.startBackup(replace: true); XCTFail("the save should have failed") } catch {}
        let code = try XCTUnwrap(model.code)
        XCTAssertTrue(Backup.replacing("test-one"))

        await model.loadAsks() // still failing
        XCTAssertEqual(model.code, code, "the new code was judged against the old copy")
        XCTAssertEqual(StandInServer.blob, old)

        StandInServer.saves = true
        await model.loadAsks()
        for _ in 0..<50 where Backup.replacing("test-one") { try await Task.sleep(for: .milliseconds(100)) }
        XCTAssertFalse(Backup.replacing("test-one"))
        // Two openings can overlap and save twice. What matters is that the new code opens what is there.
        XCTAssertGreaterThanOrEqual(StandInServer.version, 4)
        XCTAssertNoThrow(try Backup.open(try XCTUnwrap(StandInServer.blob), code: code))
        model.signOut()
    }

    /// Two members of one phone: no keys, people or code in common. And a code
    /// made second, when a copy is already there, is not kept.
    @MainActor func testMembersOfOnePhoneAreKeptApart() async throws {
        StandInServer.blob = nil; StandInServer.version = 0; StandInServer.saves = true
        let one = try await member("test-one")
        AskKeys(user: "test-one").add(["ask-1": key])
        one.setRelation("Rose", "mother")
        try await one.startBackup()
        XCTAssertEqual(StandInServer.version, 1)
        one.signOut()

        let two = try await member("test-two")
        XCTAssertNil(two.code)
        XCTAssertNil(AskKeys(user: "test-two").key(for: "ask-1"))
        XCTAssertNil(two.person("Rose").relation)
        do { try await two.startBackup(); XCTFail("wrote over a copy") } catch let e as APIError { XCTAssertEqual(e.status, 409) }
        XCTAssertNil(two.code)
        XCTAssertNil(Backup.savedCode("test-two"))
        XCTAssertEqual(StandInServer.version, 1)
        two.signOut()
    }
}

/// Answers for the server: a sign-in, an empty list, and a versioned copy.
private final class StandInServer: URLProtocol {
    nonisolated(unsafe) static var token = "", blob: String?, version = 0, saves = true
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        var status = 200, json: [String: Any] = [:]
        switch (request.httpMethod ?? "", request.url?.lastPathComponent ?? "") {
        case ("POST", "login"): json = ["token": Self.token, "refreshToken": "r", "user": ["firstName": "Maya"]]
        case ("GET", "asks"): json = ["asks": []]
        case ("GET", "backup"): json = ["blob": Self.blob ?? NSNull(), "version": Self.version]
        case ("PUT", "backup"):
            let sent = (try? JSONSerialization.jsonObject(with: body())) as? [String: Any]
            if !Self.saves { status = 500 } else if sent?["version"] as? Int != Self.version { status = 409 } else {
                Self.blob = sent?["blob"] as? String
                Self.version += 1
                json = ["success": true, "version": Self.version]
            }
        default: status = 404
        }
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: try! JSONSerialization.data(withJSONObject: json))
        client?.urlProtocolDidFinishLoading(self)
    }
    /// A body reaches a URLProtocol as a stream.
    private func body() -> Data {
        guard let stream = request.httpBodyStream else { return request.httpBody ?? Data() }
        stream.open(); defer { stream.close() }
        var all = Data(), part = [UInt8](repeating: 0, count: 4096)
        while case let n = stream.read(&part, maxLength: part.count), n > 0 { all.append(part, count: n) }
        return all
    }
}
