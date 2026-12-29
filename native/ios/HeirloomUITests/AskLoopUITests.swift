import XCTest

/// Walks the asker's side of the loop against a local worker
/// (wrangler dev on :8787). The relative's answer is posted by this test,
/// sealed with the key read off the share card, exactly as the web page would.
/// Skips when no local worker is listening.
final class AskLoopUITests: XCTestCase {
    let api = "http://localhost:8787/api"
    let app = XCUIApplication()

    override func setUpWithError() throws {
        continueAfterFailure = false
        let up = expectation(description: "local worker")
        var alive = false
        URLSession.shared.dataTask(with: URL(string: api + "/asks")!) { _, r, _ in
            alive = (r as? HTTPURLResponse)?.statusCode == 401
            up.fulfill()
        }.resume()
        wait(for: [up], timeout: 5)
        try XCTSkipUnless(alive, "no local worker on :8787")
        app.launchEnvironment["HEIRLOOM_API"] = api
        // The notification question arrives after the first ask.
        addUIInterruptionMonitor(withDescription: "notifications") { alert in
            alert.buttons.element(boundBy: 0).tap()
            return true
        }
        app.launch()
    }

    func testAskAnswerReplyRemove() throws {
        if button("Sign out").waitForExistence(timeout: 3) { button("Sign out").tap() }

        snap("1-signin")
        // Sign up.
        button("I am new here").tap()
        type("Your first name", "Thandi")
        type("Your last name", "Tester")
        type("Email", "ui-\(UUID().uuidString.prefix(8).lowercased())@example.test")
        let password = UUID().uuidString
        type("Choose a password (8 characters or more)", password, secure: true)
        app.switches.firstMatch.switches.firstMatch.tap()
        button("Create my account").tap()
        let home = app.staticTexts["Ask someone a question"].waitForExistence(timeout: 10)
        if !home { snap("x-signup-stuck") }
        XCTAssertTrue(home)

        snap("2-home-empty")
        XCTAssertTrue(app.staticTexts["Or start with one of these:"].waitForExistence(timeout: 10), "no starter questions")

        // A spoken answer.
        var (token, key) = try ask("What did your mother cook on Sundays?")
        try post("/asks/public/\(token)/answer?type=audio/wav", "application/octet-stream",
                 try AskCrypto.seal(wav(seconds: 2), key: key))
        try openAnswer()
        button("Listen to the answer").tap()
        XCTAssertTrue(button("Pause").waitForExistence(timeout: 10) || button("Play").exists,
                      "recording did not decrypt and load")
        sleep(2)
        snap("4-voice-answer")

        // Write the spoken answer down. The test recording is a tone, so the
        // phone hears no words and offers the field to type them by hand.
        button("Write it down").tap()
        let words = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@ AND (elementType == %d OR elementType == %d)",
            "Gogo's words", XCUIElement.ElementType.textField.rawValue, XCUIElement.ElementType.textView.rawValue)).firstMatch
        if !words.waitForExistence(timeout: 30) { app.tap(); snap("x-words-stuck") }
        XCTAssertTrue(words.waitForExistence(timeout: 10), "no field for the words")
        words.tap()
        words.typeText("Samp and beans, every Sunday.")
        button("Keep these words").tap()
        XCTAssertTrue(app.staticTexts["Samp and beans, every Sunday."].waitForExistence(timeout: 10), "words not kept")
        snap("4b-written-down")

        // Reply.
        type("Say something back to Gogo", "Thank you, Gogo.")
        button("Send reply").tap()
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'Thank you, Gogo.'"))
            .firstMatch.waitForExistence(timeout: 10))

        // Remove: two taps, then the link is dead.
        app.navigationBars.buttons.element(boundBy: 0).tap()
        button("Remove").tap()
        button("Tap again to remove").tap()
        XCTAssertTrue(app.staticTexts["Ask one question."]
            .waitForExistence(timeout: 10))
        XCTAssertEqual(try status("/asks/public/\(token)"), 404)

        // A typed answer.
        (token, key) = try ask("Where were you born?")
        let body = try JSONSerialization.data(withJSONObject: ["text": try AskCrypto.sealText("In Umlazi, in 1948.", key: key)])
        try post("/asks/public/\(token)/answer", "application/json", body)
        try openAnswer()
        XCTAssertTrue(app.staticTexts["In Umlazi, in 1948."].waitForExistence(timeout: 10))
        snap("5-typed-answer")

        // The book holds it.
        app.navigationBars.buttons.element(boundBy: 0).tap()
        button("Make them into a book to print or keep").tap()
        XCTAssertTrue(app.staticTexts["In Umlazi, in 1948."].waitForExistence(timeout: 10))
        XCTAssertTrue(button("Print, or save as PDF").exists)
        snap("6-book")

        // Remove can be called off.
        app.navigationBars.buttons.element(boundBy: 0).tap()
        button("Remove").tap()
        button("Keep it").tap()
        XCTAssertTrue(button("Remove").waitForExistence(timeout: 5))

        // Delete the account from inside the app: wrong password first.
        button("Delete my account").tap()
        type("Your password", "not-the-password", secure: true)
        button("Delete my account").tap()
        button("Tap again to delete everything").tap()
        XCTAssertTrue(app.staticTexts["That password is not right."].waitForExistence(timeout: 10))
        snap("7-delete-account")
        let field = app.secureTextFields["Your password"]
        field.tap()
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 20))
        field.typeText(password)
        button("Delete my account").tap()
        button("Tap again to delete everything").tap()
        XCTAssertTrue(button("Sign in").waitForExistence(timeout: 10), "not returned to sign-in after deletion")
    }

    // MARK: steps

    /// Saves a screenshot when SNAP_DIR is set, for a human to look at.
    private func snap(_ name: String) {
        guard let dir = ProcessInfo.processInfo.environment["SNAP_DIR"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/\(name).png"))
    }

    /// Button styles upper-case their labels, so match without case.
    private func button(_ label: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label ==[c] %@", label)).firstMatch
    }

    private func type(_ label: String, _ text: String, secure: Bool = false) {
        let field = secure ? app.secureTextFields[label] : app.textFields[label]
        XCTAssertTrue(field.waitForExistence(timeout: 5), "no field: \(label)")
        field.tap()
        // iOS offers its own strong password over a new-password field.
        if secure, app.buttons["Close"].waitForExistence(timeout: 3) {
            app.buttons["Close"].tap()
            field.tap()
        }
        field.typeText(text)
    }

    /// Asks, and reads the token and key off the share card.
    private func ask(_ question: String) throws -> (String, String) {
        type("Who are you asking?", "Gogo")
        type("Your question", question)
        button("Get the link").tap()
        let link = app.staticTexts["ask-link"]
        XCTAssertTrue(link.waitForExistence(timeout: 10))
        snap("3-share-card")
        let url = try XCTUnwrap(URL(string: link.label))
        let key = try XCTUnwrap(url.fragment)
        XCTAssertTrue(AskCrypto.isKey(key))
        return (url.lastPathComponent, key)
    }

    /// Relaunch so the list reloads, then open the one answered question.
    private func openAnswer() throws {
        app.terminate()
        app.launch()
        let open = button("Open the answer")
        XCTAssertTrue(open.waitForExistence(timeout: 10), "answered question not listed")
        open.tap()
    }

    // MARK: the relative's side

    private func post(_ path: String, _ type: String, _ body: Data) throws {
        var r = URLRequest(url: URL(string: api + path)!)
        r.httpMethod = "POST"
        r.httpBody = body
        r.setValue(type, forHTTPHeaderField: "Content-Type")
        XCTAssertTrue((200..<300).contains(try status(r)))
    }

    private func status(_ path: String) throws -> Int { try status(URLRequest(url: URL(string: api + path)!)) }

    private func status(_ r: URLRequest) throws -> Int {
        let done = expectation(description: "http")
        var code = 0
        URLSession.shared.dataTask(with: r) { _, resp, _ in
            code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            done.fulfill()
        }.resume()
        wait(for: [done], timeout: 10)
        return code
    }

    /// A quiet 440 Hz tone: 8 kHz, 16-bit mono PCM.
    private func wav(seconds: Int) -> Data {
        let rate = 8000, n = rate * seconds
        var d = Data()
        func le<T: FixedWidthInteger>(_ v: T) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        d.append(contentsOf: Array("RIFF".utf8)); le(UInt32(36 + n * 2)); d.append(contentsOf: Array("WAVEfmt ".utf8))
        le(UInt32(16)); le(UInt16(1)); le(UInt16(1)); le(UInt32(rate)); le(UInt32(rate * 2)); le(UInt16(2)); le(UInt16(16))
        d.append(contentsOf: Array("data".utf8)); le(UInt32(n * 2))
        for i in 0..<n { le(Int16(3000 * sin(Double(i) * 2 * .pi * 440 / Double(rate)))) }
        return d
    }
}
