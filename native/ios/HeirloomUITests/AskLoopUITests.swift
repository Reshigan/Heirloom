import CryptoKit
import XCTest

/// Walks the asker's side of the loop against a local worker
/// (wrangler dev on :8787). The relative's answer is posted by this test,
/// sealed with the key read off the link, exactly as the web page would.
/// Skips when no local worker is listening.
final class AskLoopUITests: XCTestCase {
    let api = "http://localhost:8787/api"
    let app = XCUIApplication()
    /// The app says "this device" on an iPad.
    let device = UIDevice.current.userInterfaceIdiom == .pad ? "this device" : "this phone"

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
        // A sound file speaks for the microphone, unless this Mac lets the
        // simulator use its own (TEST_RUNNER_REAL_MIC=1).
        if ProcessInfo.processInfo.environment["REAL_MIC"] == nil {
            let sound = FileManager.default.temporaryDirectory.appendingPathComponent("mic.wav")
            try wav(seconds: 30).write(to: sound)
            app.launchEnvironment["HEIRLOOM_MIC"] = sound.path
        }
        // The notification question arrives after the first ask.
        addUIInterruptionMonitor(withDescription: "notifications") { alert in
            // Allow: the reminder is only ever sent where notices are already allowed.
            let allow = alert.buttons.matching(NSPredicate(format: "label == 'Allow'")).firstMatch
            (allow.exists ? allow : alert.buttons.element(boundBy: 0)).tap()
            return true
        }
        app.launch()
    }

    /// Asked aloud, answered with a sealed recording, heard, answered back aloud.
    func testAskAloudHearReplyAloud() throws {
        let password = try signUp()
        snap("01-home-empty")
        type("Who would you like to ask?", "Rose")
        XCTAssertTrue(app.staticTexts["Who are they to you?"].waitForExistence(timeout: 5), "a name that says nothing must be asked about")
        snap("02-who")
        button("My grandparent").tap()
        XCTAssertTrue(app.staticTexts["My grandparent."].waitForExistence(timeout: 5))
        button("What sound or smell do you love?").tap()
        type("Why you are asking them. You can leave this out.", "I was thinking of your kitchen.")
        record("Say it aloud", snapAs: "03-saying-it")
        XCTAssertTrue(button("Listen to it").waitForExistence(timeout: 10), "nothing to listen back to")
        button("Listen to it").tap()
        XCTAssertTrue(button("Pause").waitForExistence(timeout: 5), "the take does not play")
        snap("04-listen-back")
        button("Record it again").tap()
        record("Say it aloud")
        XCTAssertTrue(button("Record it again").waitForExistence(timeout: 10))

        let (token, key) = try getLink("Rose")
        snap("05-ready")
        let device = UIDevice.current.userInterfaceIdiom == .pad ? "device" : "phone"
        XCTAssertTrue(button("With them now? Record it together on this \(device)").exists)
        button("Send the link").tap()
        XCTAssertTrue(sheet.waitForExistence(timeout: 10), "no share sheet")
        snap("06-share-sheet")
        closeSheet()

        // What reached the server opens only with the link's key.
        var ask = try json("/asks/public/\(token)?v=2")
        XCTAssertEqual(ask["hasQuestionAudio"] as? Bool, true, "the spoken question was not kept")
        XCTAssertEqual(ask["questionAudioType"] as? String, "audio/mp4")
        XCTAssertEqual(try AskCrypto.openText(try XCTUnwrap(ask["why"] as? String), key: key), "I was thinking of your kitchen.")
        try checkRecording("/asks/public/\(token)/audio/question", key)

        try answerAloud(token, key)
        relaunch()
        XCTAssertTrue(app.staticTexts["Rose answered"].waitForExistence(timeout: 10), "the unheard answer does not lead home")
        XCTAssertTrue(app.staticTexts["Your people"].exists)
        sleep(1)
        snap("07-home-unheard")
        button("Listen").tap()

        // Nothing plays by itself, and what comes next waits.
        XCTAssertTrue(button("Go on without listening").waitForExistence(timeout: 10))
        XCTAssertFalse(button("Pause").exists, "it played without a tap")
        XCTAssertFalse(button("Answer with my voice").exists, "the next step is out before the voice")
        sleep(1)
        snap("08-answer")
        button("Listen").tap()
        XCTAssertTrue(button("Pause").waitForExistence(timeout: 5), "one tap did not start the recording")
        sleep(1)
        snap("09-playing")
        // Stopping is enough.
        button("Pause").tap()
        XCTAssertTrue(button("Answer with my voice").waitForExistence(timeout: 5), "stopping did not release the next step")
        XCTAssertTrue(button("Type my reply").exists)
        XCTAssertTrue(button("Write down what they said").exists, "a recording this phone has open cannot be written down")
        XCTAssertTrue(button("This was a hard one to hear").exists)
        XCTAssertFalse(app.staticTexts["When you are ready, you could ask"].exists, "another question is offered before a reply")
        button("Save this recording").tap()
        XCTAssertTrue(sheet.waitForExistence(timeout: 10), "no way to save the recording")
        snap("10-save")
        closeSheet()

        record("Answer with my voice", snapAs: "11-reply-recording")
        XCTAssertTrue(button("Send my reply").waitForExistence(timeout: 10))
        button("Send my reply").tap()
        XCTAssertTrue(app.staticTexts["Your reply is saved. Rose does not know yet."].waitForExistence(timeout: 10))
        XCTAssertTrue(button("Send it to Rose").exists)
        XCTAssertTrue(app.staticTexts["When you are ready, you could ask"].exists)
        XCTAssertTrue(app.staticTexts["Where does it take you back to?"].exists, "not the follow-up that belongs to the question")
        XCTAssertTrue(button("Hear Maya").waitForExistence(timeout: 10), "the spoken reply is not on the page")
        app.swipeUp()
        sleep(1)
        snap("12-replied")
        ask = try json("/asks/public/\(token)?v=2")
        let reply = try XCTUnwrap((ask["replies"] as? [[String: Any]])?.first)
        XCTAssertTrue(reply["body"] is NSNull)
        XCTAssertEqual(reply["hasAudio"] as? Bool, true)
        XCTAssertEqual(try AskCrypto.openText(try XCTUnwrap(reply["name"] as? String), key: key), "Maya")
        try checkRecording("/asks/public/\(token)/audio/reply/\(try XCTUnwrap(reply["id"] as? String))", key)

        // Swipe back, and home says once that Rose has not been told.
        XCTAssertEqual(app.navigationBars.count, 0, "the system bar is showing")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.5))
            .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)))
        XCTAssertTrue(app.staticTexts["Rose does not know about your reply yet."].waitForExistence(timeout: 5))
        XCTAssertFalse(app.staticTexts["Rose answered"].exists, "a heard answer still leads")
        snap("13-home-heard")
        button("I told them myself").tap()

        // The book has the shape. A reply that was spoken has no words for paper: it is left out.
        button("Make a book of the answers").tap()
        XCTAssertTrue(app.staticTexts["Rose"].waitForExistence(timeout: 10), "the cover is not titled with the name")
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Maya'")).firstMatch.exists, "a spoken reply is in the book")
        sleep(1)
        snap("14-book")
        button("Back").tap()
        try deleteAccount(password)
    }

    /// Every way a question can stand, and leaving someone in peace.
    func testPeople() throws {
        let password = try signUp()
        let (first, firstKey) = try ask("Daniel", "What do you look forward to?")
        try post("/asks/public/\(first)/decline", "application/json", Data("{}".utf8))
        openPerson("Daniel")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Daniel would rather not answer this one. That can happen wit")).firstMatch.waitForExistence(timeout: 5))
        snap("20-declined")

        // They changed their mind, then took it back, then answered for the two of them only.
        let undo = "a-secret-made-on-their-phone"
        let hash = "\(SHA256.hash(data: Data(undo.utf8)).map { String(format: "%02x", $0) }.joined())"
        try answerAloud(first, firstKey, "&undo=\(hash)")
        try post("/asks/public/\(first)/take-back", "application/json", JSONSerialization.data(withJSONObject: ["undo": undo]))
        openPerson("Daniel")
        XCTAssertTrue(app.staticTexts["Daniel took this answer back."].waitForExistence(timeout: 5))
        try answerAloud(first, firstKey, "&justUs=1")
        openPerson("Daniel")
        button("New. Hear it").tap()
        button("Go on without listening").tap()
        XCTAssertTrue(app.staticTexts["Daniel asked to keep this between you."].waitForExistence(timeout: 5))
        XCTAssertFalse(button("Share this answer").exists, "sharing is offered on something kept between two people")
        button("This was a hard one to hear").tap()
        XCTAssertTrue(app.staticTexts["There is no need to ask anything more. “Thank you for telling me” is enough, or a call when you are ready."].waitForExistence(timeout: 5))
        snap("21-just-us")
        button("Back").tap()

        // Two spoken answers play together. A typed reply works as well.
        let (second, secondKey) = try ask("Daniel", "Where did you grow up?", fromHome: true)
        try answerAloud(second, secondKey)
        openPerson("Daniel")
        XCTAssertTrue(button("Hear all 2").waitForExistence(timeout: 5))
        sleep(1)
        snap("22-person")
        button("New. Hear it").firstMatch.tap()
        if !button("Go on without listening").waitForExistence(timeout: 5) { snap("x-second") }
        button("Go on without listening").tap()
        button("Type my reply").tap()
        type("Your reply", "Thank you, Daniel.")
        button("Send my reply").tap()
        XCTAssertTrue(app.staticTexts["Your reply is saved. Daniel does not know yet."].waitForExistence(timeout: 10))
        button("I told them myself").tap()
        XCTAssertTrue(app.staticTexts["Good. Nothing more to do."].waitForExistence(timeout: 5))
        button("Back").tap()

        // Has died: a gentle first screen, and nothing suggested.
        button("Stop asking Daniel").tap()
        button("Daniel has died").tap()
        XCTAssertTrue(button("Undo “Daniel has died”").waitForExistence(timeout: 5))
        XCTAssertFalse(button("Ask Daniel another question").exists)
        openPerson("Daniel")
        XCTAssertTrue(app.staticTexts["Daniel’s voice"].waitForExistence(timeout: 5))
        XCTAssertFalse(button("Hear all 2").exists, "a voice is offered before they chose to go on")
        snap("23-gentle")
        button("Go on").tap()
        XCTAssertTrue(button("Hear all 2").waitForExistence(timeout: 5))
        XCTAssertFalse(button("Ask Daniel another question").exists)
        app.buttons.matching(NSPredicate(format: "label == 'Listen'")).firstMatch.tap()
        XCTAssertTrue(button("Share this answer").waitForExistence(timeout: 10))
        XCTAssertFalse(button("Answer with my voice").exists, "a reply is offered to someone who has died")
        XCTAssertFalse(app.staticTexts["When you are ready, you could ask"].exists)
        button("Back").tap()
        button("Undo “Daniel has died”").tap()

        // Remove can be called off; then the link is dead.
        button("Remove an answer").tap()
        app.buttons.matching(NSPredicate(format: "label == 'Remove'")).firstMatch.tap()
        button("Keep it").tap()
        app.buttons.matching(NSPredicate(format: "label == 'Remove'")).firstMatch.tap()
        button("Yes, remove it").tap()
        XCTAssertTrue(button("Yes, remove it").waitForNonExistence(timeout: 10))
        XCTAssertEqual(try status("/asks/public/\(second)"), 404)
        XCTAssertEqual(try status("/asks/public/\(first)"), 200)
        relaunch()

        // A name in another script, and a typed answer.
        let (third, thirdKey) = try ask("أمينة", "What song have you always loved?", fromHome: true)
        let body = try JSONSerialization.data(withJSONObject: ["text": try AskCrypto.sealText("An old one my friends sang.", key: thirdKey)])
        try post("/asks/public/\(third)/answer", "application/json", body)
        relaunch()
        XCTAssertTrue(button("Read it").waitForExistence(timeout: 10))
        snap("24-other-script")
        button("Read it").tap()
        XCTAssertTrue(app.staticTexts["An old one my friends sang."].waitForExistence(timeout: 10))
        XCTAssertFalse(button("Listen").exists)
        XCTAssertFalse(app.staticTexts["When you are ready, you could ask"].exists, "another question is offered on the first visit")
        sleep(1)
        snap("25-typed-answer")
        button("Back").tap()
        try deleteAccount(password)
    }

    /// The code brings everything back on a phone that never had the keys.
    func testRecoveryCode() throws {
        let password = try signUp()
        let (token, key) = try ask("Mei", "What do you look forward to?")
        try answerAloud(token, key)
        relaunch()
        XCTAssertTrue(app.staticTexts["Mei answered"].waitForExistence(timeout: 10))
        button("If you lose \(device), you lose these voices. Make a recovery code").tap()
        button("Make my code").tap()
        XCTAssertTrue(app.staticTexts["Your recovery code"].waitForExistence(timeout: 10))
        let shown = app.staticTexts.matching(NSPredicate(format: "label MATCHES %@", "([0-9A-Z-] ){28}[0-9A-Z]")).firstMatch
        XCTAssertTrue(shown.exists, "the code is not on the screen")
        let code = shown.label.replacingOccurrences(of: " ", with: "")
        snap("30-code")

        app.terminate()
        app.launchEnvironment["HEIRLOOM_NEW_PHONE"] = "1"
        app.launch()
        app.launchEnvironment["HEIRLOOM_NEW_PHONE"] = nil
        XCTAssertTrue(button("Use my recovery code").waitForExistence(timeout: 10), "the locked question is not explained")
        XCTAssertFalse(app.staticTexts["Mei answered"].exists)
        snap("31-new-phone")
        button("Use my recovery code").tap()
        type("Recovery code", "0000 0000 0000 0000 0000 0000")
        button("Open my voices").tap()
        XCTAssertTrue(app.staticTexts["That code did not open your voices. Check each letter and try again."].waitForExistence(timeout: 10))
        let field = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Recovery code' AND (elementType == 49 OR elementType == 52)")).firstMatch
        // At its end: in large text a tap in the middle lands inside the old password.
        field.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.5)).tap()
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 40) + code.lowercased().replacingOccurrences(of: "-", with: " "))
        button("Open my voices").tap()
        XCTAssertTrue(app.staticTexts["Your voices are back on \(device)."].waitForExistence(timeout: 10))
        button("Back").tap()
        XCTAssertTrue(app.staticTexts["Mei answered"].waitForExistence(timeout: 10))
        // Reading the code again shows the same one; then it is lost, on a third phone.
        button("Your recovery code").tap()
        XCTAssertTrue(shown.waitForExistence(timeout: 5))
        XCTAssertEqual(shown.label.replacingOccurrences(of: " ", with: ""), code)
        app.terminate()
        app.launchEnvironment["HEIRLOOM_NEW_PHONE"] = "1"
        app.launch()
        app.launchEnvironment["HEIRLOOM_NEW_PHONE"] = nil
        button("Use my recovery code").tap()
        button("I lost my code. Make a new one").tap()
        button("Not yet").tap()
        button("I lost my code. Make a new one").tap()
        snap("32-lost-code")
        button("Yes, make a new code").tap()
        XCTAssertTrue(shown.waitForExistence(timeout: 10))
        XCTAssertNotEqual(shown.label.replacingOccurrences(of: " ", with: ""), code, "the lost code was kept")
        try deleteAccount(password)
    }

    /// Bringing voices back plays them, and stopping part way does not call an answer heard.
    func testStoppingIsNotHearing() throws {
        let password = try signUp()
        let (token, key) = try ask("Mei", "What do you look forward to?")
        // 30 seconds: it cannot end by itself before "Back", and heard is set only when playback ends.
        try answerAloud(token, key, seconds: 30)
        relaunch()
        XCTAssertTrue(app.staticTexts["Mei answered"].waitForExistence(timeout: 10))
        button("Listen").tap()
        XCTAssertTrue(button("Listen").waitForExistence(timeout: 10))
        button("Listen").tap()
        XCTAssertTrue(button("Pause").waitForExistence(timeout: 5))
        button("Back").tap()
        XCTAssertTrue(app.staticTexts["Mei answered"].waitForExistence(timeout: 5), "a voice left half way was called heard")
        button("Listen").tap()
        XCTAssertTrue(button("Go on without listening").waitForExistence(timeout: 10))
        button("Listen").tap()
        XCTAssertTrue(button("Answer with my voice").waitForExistence(timeout: 50), "the end of the voice did not release the next step")
        snap("15-answer-heard")
        button("Back").tap()
        XCTAssertTrue(app.staticTexts["Your people"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.staticTexts["Mei answered"].exists, "a heard answer still leads")
        try deleteAccount(password)
    }

    /// A recording that came with no levels, and that this phone cannot measure:
    /// the screens stand with the dot and the name. Looked at in the screenshots.
    func testAnAnswerWithNoShape() throws {
        let password = try signUp()
        let (token, key) = try ask("Mei", "What do you look forward to?")
        try post("/asks/public/\(token)/answer?type=audio/webm", "application/octet-stream",
                 try AskCrypto.seal(Data(repeating: 7, count: 4000), key: key))
        relaunch()
        XCTAssertTrue(app.staticTexts["Mei answered"].waitForExistence(timeout: 10))
        sleep(1)
        snap("16-home-no-levels")
        button("Listen").tap()
        // It is WebM, which an iPhone does not play: said in words, with the browser as the way on.
        XCTAssertTrue(button("Open it in the browser").waitForExistence(timeout: 10))
        // Still to be had as a file; not to be written down by a phone that cannot read it.
        XCTAssertTrue(button("Save this recording").exists)
        XCTAssertFalse(button("Write down what they said").exists, "writing down is offered for a recording this phone cannot play")
        sleep(1)
        snap("17-answer-cannot-play")
        button("Back").tap()
        button("Make a book of the answers").tap()
        XCTAssertTrue(app.staticTexts["Mei answered this out loud."].waitForExistence(timeout: 10))
        sleep(1)
        snap("18-book-no-levels")
        button("Back").tap()
        try deleteAccount(password)
    }

    /// A recording that came with no levels and that this phone can play: at home
    /// the dot and Listen; opened, the phone measures the shape itself.
    func testAnAnswerWithNoShapeThatPlays() throws {
        let password = try signUp()
        let (token, key) = try ask("Mei", "What do you look forward to?")
        try post("/asks/public/\(token)/answer?type=audio/wav", "application/octet-stream", try AskCrypto.seal(wav(seconds: 6), key: key))
        relaunch()
        XCTAssertTrue(app.staticTexts["Mei answered"].waitForExistence(timeout: 10))
        XCTAssertTrue(button("Listen").exists)
        sleep(1)
        snap("16b-no-levels")
        button("Listen").tap()
        XCTAssertTrue(button("Go on without listening").waitForExistence(timeout: 10))
        XCTAssertTrue(button("Listen").exists)
        sleep(2)
        snap("17b-no-levels-measured")
        button("Back").tap()
        try deleteAccount(password)
    }

    /// Listen is in one place whether the shape came with the recording or is measured here:
    /// the shape's room is held while the phone measures, so nothing moves when the rings arrive.
    func testListenDoesNotMoveWhenTheShapeIsMeasured() throws {
        func listenTop(levels: Bool) throws -> [CGFloat] {
            let password = try signUp()
            let (token, key) = try ask("Mei", "What do you look forward to?")
            if levels { try answerAloud(token, key) } else {
                try post("/asks/public/\(token)/answer?type=audio/wav", "application/octet-stream", try AskCrypto.seal(wav(seconds: 6), key: key))
            }
            relaunch()
            XCTAssertTrue(app.staticTexts["Mei answered"].waitForExistence(timeout: 10))
            button("Listen").tap()
            XCTAssertTrue(button("Go on without listening").waitForExistence(timeout: 10))
            // Once it has risen into place, and again once any measuring is long over.
            usleep(500_000)
            let first = button("Listen").frame.minY
            snap(levels ? "17c-listen-with-levels" : "17d-listen-no-levels")
            sleep(2)
            let settled = button("Listen").frame.minY
            button("Back").tap()
            try deleteAccount(password)
            return [first, settled]
        }
        let with = try listenTop(levels: true), without = try listenTop(levels: false)
        XCTAssertEqual(with[0], with[1], accuracy: 0.5)
        XCTAssertEqual(without[0], with[1], accuracy: 0.5, "Listen is somewhere else while a recording with no levels is measured")
        XCTAssertEqual(without[1], with[1], accuracy: 0.5, "Listen moved when the shape was measured")
    }

    /// A recording that does not open (here, sealed with another key): said in words, and Listen stays to try again.
    func testARecordingThatCannotBeOpened() throws {
        let password = try signUp()
        let (token, _) = try ask("Mei", "What do you look forward to?")
        try post("/asks/public/\(token)/answer?type=audio/wav", "application/octet-stream", try AskCrypto.seal(wav(seconds: 6), key: AskCrypto.newKey()))
        relaunch()
        XCTAssertTrue(app.staticTexts["Mei answered"].waitForExistence(timeout: 10))
        button("Listen").tap()
        XCTAssertTrue(app.staticTexts["The recording could not be opened. Check your connection and try again."].waitForExistence(timeout: 10))
        XCTAssertTrue(button("Listen").exists)
        // Nothing is offered on a recording that is not here.
        XCTAssertFalse(button("Write down what they said").exists)
        XCTAssertFalse(button("Save this recording").exists)
        sleep(1)
        snap("19-answer-could-not-open")
        button("Back").tap()
        try deleteAccount(password)
    }

    /// Two days after an answer is first heard (seconds, here) the phone asks,
    /// by itself, whether to ask that person again. Opening it fills the name in.
    func testReminderOpensTheAskFormWithTheName() throws {
        app.terminate()
        app.launchEnvironment["HEIRLOOM_REMINDER_SECONDS"] = "8"
        app.launch()
        _ = try signUp()
        let (token, key) = try ask("Rose", "Where were you born?")
        let body = try JSONSerialization.data(withJSONObject: ["text": try AskCrypto.sealText("By the sea, in 1948.", key: key)])
        try post("/asks/public/\(token)/answer", "application/json", body)
        relaunch()
        XCTAssertTrue(button("Read it").waitForExistence(timeout: 10))
        button("Read it").tap()
        XCTAssertTrue(app.staticTexts["By the sea, in 1948."].waitForExistence(timeout: 10))

        XCUIDevice.shared.press(.home)
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let notice = springboard.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS 'Ask Rose another question?'")).firstMatch
        XCTAssertTrue(notice.waitForExistence(timeout: 30), "no reminder arrived")
        notice.tap()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10))
        let who = app.textFields["Who would you like to ask?"]
        XCTAssertTrue(who.waitForExistence(timeout: 10), "the reminder did not land on the ask form")
        XCTAssertEqual(who.value as? String, "Rose")
    }

    /// A newcomer writes the question before any account, and does not write it twice.
    /// A member, opening the app again, is never shown the way in.
    func testQuestionComesBeforeTheAccount() throws {
        if button("Sign out").waitForExistence(timeout: 3) { button("Sign out").tap() }
        XCTAssertTrue(button("I already have an account").waitForExistence(timeout: 10))
        snap("0-question-empty")
        // Nothing written: the button stays as it is, and says what is missing.
        button("Ask this question").tap()
        XCTAssertTrue(app.staticTexts["Write who you would like to\u{00A0}ask."].waitForExistence(timeout: 5), "nothing written, and nothing said about it")
        XCTAssertFalse(app.staticTexts["Now somewhere for the answer to come back to."].exists, "nothing written, yet it was asked")
        XCTAssertEqual(app.textFields["Who would you like to ask?"].value(forKey: "hasKeyboardFocus") as? Bool, true, "the empty field was not given the keyboard")
        snap("0b-question-missing")
        XCTAssertTrue(button("More questions").exists)
        // With the keyboard up. This tap used to leave the runner waiting 60 seconds at every step after it
        // ("App animations complete notification not received"), now and then, at any text size: the step changed
        // while the keyboard slid away, and UIKit started 32 animations on the old page and ended only 30. The
        // app itself was quiet (main thread asleep, no view redrawn). AuthView.go now drops the keyboard unanimated.
        button("I already have an account").tap()
        XCTAssertTrue(app.staticTexts["Welcome back."].waitForExistence(timeout: 5))
        XCTAssertTrue(app.secureTextFields["Password"].exists)
        snap("3-signin")
        button("I am new here").tap()

        let password = try signUp(stay: true)
        let asked = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label == 'Your question' AND (elementType == 49 OR elementType == 52)")).firstMatch
        XCTAssertEqual(asked.value as? String, "What was your first job?", "the question was not carried over")
        XCTAssertTrue(button("Ask this question").isEnabled)
        snap("4-compose-filled")

        // Sampled while the app starts: the signed-out screen must not pass by.
        app.terminate()
        app.launch()
        let end = Date().addingTimeInterval(4)
        while Date() < end { XCTAssertFalse(button("I already have an account").exists, "a member was shown the signed-out screen") }
        XCTAssertTrue(app.textFields["Who would you like to ask?"].waitForExistence(timeout: 10))
        try deleteAccount(password)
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
        // A field that grows is a text view to the test runner, a short one a text field.
        let field = secure ? app.secureTextFields[label] : app.descendants(matching: .any)
            .matching(NSPredicate(format: "label == %@ AND (elementType == 49 OR elementType == 52)", label)).firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5), "no field: \(label)")
        field.tap()
        // iOS offers its own strong password over a new-password field.
        if secure, app.buttons["Close"].waitForExistence(timeout: 3) {
            app.buttons["Close"].tap()
            field.tap()
        }
        // On a busy machine the keyboard can arrive after the tap returns; typing before it does fails.
        let focused = { XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "hasKeyboardFocus == true"), object: field)], timeout: 5) == .completed }
        if !focused() { field.tap(); _ = focused() }
        field.typeText(text)
    }

    /// A new account, by way of the question a newcomer writes first. Ends on the
    /// empty ask form at home unless `stay`, which stops on the form that carries
    /// the question over. Returns its password.
    private func signUp(stay: Bool = false) throws -> String {
        if button("Sign out").waitForExistence(timeout: 3) { button("Sign out").tap() }
        XCTAssertTrue(button("I already have an account").waitForExistence(timeout: 10), "signed out, the question is not first")
        XCTAssertEqual(app.secureTextFields.count, 0, "a password is asked for before the question")
        snap("1-question")
        type("Your question", "What was your first job?")
        // Return on the one-line field puts the keyboard away, so the button shows.
        type("Who would you like to ask?", "Nan\n")
        if stay { snap("1b-question-filled") }
        button("Ask this question").tap()
        XCTAssertTrue(app.staticTexts["Now somewhere for the answer to come back to."].waitForExistence(timeout: 5))
        // At the accessibility sizes the headline has the room and the question is not drawn.
        if !UIScreen.main.traitCollection.preferredContentSizeCategory.isAccessibilityCategory {
            XCTAssertTrue(app.staticTexts["Your question for Nan: What was your first job?"].exists, "the question is not shown back")
        }
        if stay {
            snap("2-account")
            // Back keeps what was written.
            button("Back").tap()
            XCTAssertEqual(app.textFields["Who would you like to ask?"].value as? String, "Nan")
            button("Ask this question").tap()
        }
        type("Your first name", "Maya")
        type("Your last name", "Tester")
        type("Email", "ui-\(UUID().uuidString.prefix(8).lowercased())@example.test")
        let password = UUID().uuidString
        type("Choose a password (8 characters or more)", password, secure: true)
        let accept = button("I accept the terms and the privacy notice")
        accept.tap()
        XCTAssertEqual(accept.value as? String, "Ticked", "the tick box did not take the tap")
        // At rest: a shot taken mid-press shows the box grey.
        if stay { usleep(500_000); snap("2b-account-filled") }
        button("Keep my question").tap()
        let who = app.textFields["Who would you like to ask?"]
        if !who.waitForExistence(timeout: 10) { snap("x-signup-stuck") }
        XCTAssertEqual(who.value as? String, "Nan", "the name was not carried over")
        if !stay {
            button("Back").tap()
            XCTAssertTrue(app.staticTexts["Ask someone you\u{00A0}love one\u{00A0}question."].waitForExistence(timeout: 5))
            XCTAssertNotEqual(who.value as? String, "Nan")
        }
        return password
    }

    /// Asks in writing, and reads the token and key off the link.
    private func ask(_ name: String, _ question: String, fromHome: Bool = false) throws -> (String, String) {
        if fromHome {
            if !button("Ask a question").waitForExistence(timeout: 3) { button("Back").tap() }
            button("Ask a question").tap()
        }
        type("Who would you like to ask?", name)
        type("Your question", question)
        return try getLink(name)
    }

    private func getLink(_ name: String) throws -> (String, String) {
        button("Ask this question").tap()
        let link = app.staticTexts["ask-link"]
        if !link.waitForExistence(timeout: 10) { snap("x-no-link") }
        XCTAssertTrue(link.exists, "no link was made")
        // The notification question arrives now; any tap on the app answers it.
        sleep(1)
        app.swipeDown()
        let url = try XCTUnwrap(URL(string: link.label))
        let key = try XCTUnwrap(url.fragment)
        XCTAssertTrue(AskCrypto.isKey(key))
        return (url.lastPathComponent, key)
    }

    /// Speaks for a few seconds.
    private func record(_ label: String, snapAs name: String? = nil) {
        button(label).tap()
        let allow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Allow"]
        if !button("I am finished").waitForExistence(timeout: 3), allow.exists { allow.tap() }
        XCTAssertTrue(button("I am finished").waitForExistence(timeout: 10), "recording did not start")
        sleep(3)
        if let name { snap(name) }
        button("I am finished").tap()
    }

    private var sheet: XCUIElement { app.otherElements["ActivityListView"].firstMatch }
    private func closeSheet() {
        let close = app.buttons.matching(NSPredicate(format: "label IN {'Close', 'header.closeButton'}")).firstMatch
        if close.waitForExistence(timeout: 3) { close.tap() } else { app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.08)).tap() }
        XCTAssertTrue(sheet.waitForNonExistence(timeout: 5), "the sheet did not close")
    }

    private func openPerson(_ name: String) {
        relaunch()
        let row = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name + ", ")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10), "\(name) is not on home")
        row.tap()
    }

    /// Wrong password first, then for good.
    private func deleteAccount(_ password: String) throws {
        relaunch()
        XCTAssertTrue(button("Delete my account").waitForExistence(timeout: 10))
        button("Delete my account").tap()
        type("Your password", "not-the-password", secure: true)
        button("Delete my account and everything in it").tap()
        XCTAssertTrue(button("Keep my account").exists)
        button("Yes, delete it all for good").tap()
        XCTAssertTrue(app.staticTexts["That password is not right."].waitForExistence(timeout: 10))
        let field = app.secureTextFields["Your password"]
        // At its end: in large text a tap in the middle lands inside the old password.
        field.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.5)).tap()
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 20))
        field.typeText(password)
        button("Delete my account and everything in it").tap()
        button("Yes, delete it all for good").tap()
        XCTAssertTrue(button("I already have an account").waitForExistence(timeout: 10), "not signed out after deletion")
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

    private func answerAloud(_ token: String, _ key: String, _ flags: String = "", seconds: Int = 6) throws {
        // The one level string the web, iPhone and Android fixtures share, so the shapes can be compared.
        let levels = "850a61adaca5398524ebdca850ada951bcacfd718fc9ba849cddc751cbcba740"
        let shape = try AskCrypto.sealText(levels, key: key).addingPercentEncoding(withAllowedCharacters: .alphanumerics)!
        try post("/asks/public/\(token)/answer?type=audio/wav&shape=\(shape)\(flags)", "application/octet-stream",
                 try AskCrypto.seal(wav(seconds: seconds), key: key))
    }

    private func body(_ path: String) throws -> Data {
        let done = expectation(description: "get")
        var out: Data?
        URLSession.shared.dataTask(with: URL(string: api + path)!) { d, r, _ in
            if (r as? HTTPURLResponse)?.statusCode == 200 { out = d }
            done.fulfill()
        }.resume()
        wait(for: [done], timeout: 10)
        return try XCTUnwrap(out, "nothing at \(path.split(separator: "/").last ?? "")")
    }
    private func json(_ path: String) throws -> [String: Any] {
        try XCTUnwrap(JSONSerialization.jsonObject(with: try body(path)) as? [String: Any])
    }
    /// Sealed on the server, an MP4 once opened with the link's key.
    private func checkRecording(_ path: String, _ key: String) throws {
        let sealed = try body(path)
        XCTAssertNil(sealed.range(of: Data("ftyp".utf8)), "the server holds a recording it could play")
        let plain = try AskCrypto.open(sealed, key: key)
        XCTAssertEqual(plain.dropFirst(4).prefix(4), Data("ftyp".utf8))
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
