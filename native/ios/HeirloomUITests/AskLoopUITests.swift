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
            // Allow: the reminder is only ever sent where notices are already allowed.
            let allow = alert.buttons.matching(NSPredicate(format: "label == 'Allow'")).firstMatch
            (allow.exists ? allow : alert.buttons.element(boundBy: 0)).tap()
            return true
        }
        app.launch()
    }

    func testAskAnswerReplyRemove() throws {
        let password = try signUp()
        snap("2-home-empty")
        // One starter question, and a way to see the next.
        XCTAssertTrue(button("Another").waitForExistence(timeout: 10), "no starter question")
        XCTAssertTrue(button("Get the link").isHittable, "the main button is below the fold")
        button("Another").tap()

        // A spoken answer.
        var (token, key) = try ask("What did your mother cook on Sundays?")
        try post("/asks/public/\(token)/answer?type=audio/wav", "application/octet-stream",
                 try AskCrypto.seal(wav(seconds: 3), key: key))
        // Not heard yet: it leads the home screen.
        relaunch()
        XCTAssertTrue(app.staticTexts["Gogo answered"].waitForExistence(timeout: 10), "the unheard answer does not lead home")
        XCTAssertEqual(app.staticTexts.matching(NSPredicate(format: "label == 'Gogo answered'")).count, 2)
        snap("3b-home-unheard")
        button("Listen").tap()

        // The stage: name, question, the voice's shape, one control. Nothing else yet.
        XCTAssertTrue(app.staticTexts["Gogo"].waitForExistence(timeout: 10))
        XCTAssertTrue(button("Listen").waitForExistence(timeout: 10))
        sleep(2)
        snap("4a-answer-before-listen")
        XCTAssertFalse(button("Say something back").exists, "the actions are out before the voice")
        // One tap to hear the voice.
        button("Listen").tap()
        XCTAssertTrue(button("Pause").waitForExistence(timeout: 3), "one tap did not start the recording")
        snap("4b-answer-playing")
        // It ends; a breath; then what to do next.
        XCTAssertTrue(button("Say something back").waitForExistence(timeout: 12), "no actions after the voice")
        XCTAssertTrue(button("Let the family hear this").exists)
        XCTAssertTrue(button("Ask Gogo another question").exists)
        sleep(1)
        snap("4c-answer-after")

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
        snap("4d-written-down")

        // Reply: one line that opens into the field.
        button("Say something back").tap()
        type("Say something back to Gogo", "Thank you, Gogo.")
        button("Send reply").tap()
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'Thank you, Gogo.'"))
            .firstMatch.waitForExistence(timeout: 10))

        // No system bar, and the swipe from the left edge still goes back.
        XCTAssertEqual(app.navigationBars.count, 0, "the system bar is showing")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.5))
            .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)))
        XCTAssertTrue(app.staticTexts["Your questions"].waitForExistence(timeout: 5), "swipe-back did not go home")
        // Heard now: it no longer leads.
        // (The words remain once, as its row's status in the list.)
        XCTAssertEqual(app.staticTexts.matching(NSPredicate(format: "label == 'Gogo answered'")).count, 1)

        // Remove: two taps, then the link is dead.
        button("Remove").tap()
        button("Tap again to remove").tap()
        XCTAssertTrue(app.staticTexts["Ask one question."]
            .waitForExistence(timeout: 10))
        XCTAssertEqual(try status("/asks/public/\(token)"), 404)

        // A typed answer.
        (token, key) = try ask("Where were you born?")
        let body = try JSONSerialization.data(withJSONObject: ["text": try AskCrypto.sealText("In Umlazi, in 1948.", key: key)])
        try post("/asks/public/\(token)/answer", "application/json", body)
        relaunch()
        XCTAssertTrue(button("Read").waitForExistence(timeout: 10), "answered question not listed")
        button("Read").tap()
        XCTAssertTrue(app.staticTexts["In Umlazi, in 1948."].waitForExistence(timeout: 10))
        XCTAssertFalse(button("Listen").exists)
        XCTAssertTrue(button("Let the family read this").waitForExistence(timeout: 10))
        sleep(1)
        snap("5-typed-answer")

        // Ask them again: home, with the name already in the form.
        button("Ask Gogo another question").tap()
        let who = app.textFields["Who are you asking?"]
        XCTAssertTrue(who.waitForExistence(timeout: 5))
        XCTAssertEqual(who.value as? String, "Gogo")

        // The book holds it, behind a cover.
        button("Make them into a book to print or keep").tap()
        XCTAssertTrue(button("Print the book").waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["In Umlazi, in 1948."].exists)
        snap("6-book-cover")

        // Remove can be called off.
        button("Back").tap()
        button("Remove").tap()
        button("Keep it").tap()
        XCTAssertTrue(button("Remove").waitForExistence(timeout: 5))

        // Delete the account from inside the app: wrong password first.
        button("Delete my account").tap()
        type("Your password", "not-the-password", secure: true)
        button("Delete my account and everything in it").tap()
        XCTAssertTrue(button("Keep my account").exists)
        sleep(1)
        snap("7-delete-account")
        button("Yes, delete it all for good").tap()
        XCTAssertTrue(app.staticTexts["That password is not right."].waitForExistence(timeout: 10))
        let field = app.secureTextFields["Your password"]
        field.tap()
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 20))
        field.typeText(password)
        button("Delete my account and everything in it").tap()
        button("Yes, delete it all for good").tap()
        XCTAssertTrue(button("Sign in").waitForExistence(timeout: 10), "not returned to sign-in after deletion")
    }

    /// Two days after an answer is first heard (seconds, here) the phone asks,
    /// by itself, whether to ask that person again. Opening it fills the name in.
    func testReminderOpensTheAskFormWithTheName() throws {
        app.terminate()
        app.launchEnvironment["HEIRLOOM_REMINDER_SECONDS"] = "8"
        app.launch()
        _ = try signUp()
        let (token, key) = try ask("Where were you born?")
        let body = try JSONSerialization.data(withJSONObject: ["text": try AskCrypto.sealText("In Umlazi, in 1948.", key: key)])
        try post("/asks/public/\(token)/answer", "application/json", body)
        relaunch()
        XCTAssertTrue(button("Read").waitForExistence(timeout: 10))
        button("Read").tap()
        XCTAssertTrue(app.staticTexts["In Umlazi, in 1948."].waitForExistence(timeout: 10))

        XCUIDevice.shared.press(.home)
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let notice = springboard.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS 'Ask Gogo another question?'")).firstMatch
        XCTAssertTrue(notice.waitForExistence(timeout: 30), "no reminder arrived")
        snap("8-reminder")
        notice.tap()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10))
        let who = app.textFields["Who are you asking?"]
        XCTAssertTrue(who.waitForExistence(timeout: 10), "the reminder did not land on the ask form")
        XCTAssertEqual(who.value as? String, "Gogo")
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

    /// A new account, on home. Returns its password.
    private func signUp() throws -> String {
        if button("Sign out").waitForExistence(timeout: 3) { button("Sign out").tap() }
        snap("1-signin")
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
        return password
    }

    /// Asks, and reads the token and key off the share card.
    private func ask(_ question: String) throws -> (String, String) {
        type("Who are you asking?", "Gogo")
        type("Your question", question)
        button("Get the link").tap()
        let link = app.staticTexts["ask-link"]
        XCTAssertTrue(link.waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["Ready for Gogo"].exists)
        XCTAssertTrue(button("Send the link").isHittable, "the send button is not in the first view")
        // This tap also answers the notification question, which arrives now.
        button("Copy the link").tap()
        if !button("Copied").waitForExistence(timeout: 3) { button("Copy the link").tap() }
        XCTAssertTrue(button("Copied").waitForExistence(timeout: 3))
        snap("3-share-card")
        XCTAssertTrue(app.staticTexts["Sent today. Waiting for Gogo."].exists)
        XCTAssertFalse(button("Send again").exists, "Send again is offered on a question sent today")
        let url = try XCTUnwrap(URL(string: link.label))
        let key = try XCTUnwrap(url.fragment)
        XCTAssertTrue(AskCrypto.isKey(key))
        return (url.lastPathComponent, key)
    }

    /// Relaunch so the list reloads.
    private func relaunch() {
        app.terminate()
        app.launch()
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

    /// A 440 Hz tone that swells and falls like speech: 8 kHz, 16-bit mono PCM.
    private func wav(seconds: Int) -> Data {
        let rate = 8000, n = rate * seconds
        var d = Data()
        func le<T: FixedWidthInteger>(_ v: T) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        d.append(contentsOf: Array("RIFF".utf8)); le(UInt32(36 + n * 2)); d.append(contentsOf: Array("WAVEfmt ".utf8))
        le(UInt32(16)); le(UInt16(1)); le(UInt16(1)); le(UInt32(rate)); le(UInt32(rate * 2)); le(UInt16(2)); le(UInt16(16))
        d.append(contentsOf: Array("data".utf8)); le(UInt32(n * 2))
        for i in 0..<n {
            let t = Double(i) / Double(rate)
            let swell = 0.15 + 0.85 * abs(sin(t * 2.3) * sin(t * 7.1 + 1))
            le(Int16(3000 * swell * sin(t * 2 * .pi * 440)))
        }
        return d
    }
}
