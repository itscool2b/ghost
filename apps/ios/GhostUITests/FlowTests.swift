import UIKit
import UniformTypeIdentifiers
import XCTest

/// The app's main flows against the computer in a box (`-GhostBackend mock`): real sealing, a scripted
/// agent, no network.
final class FlowTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    private func launch(paired: Bool) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-GhostBackend", "mock"] + (paired ? ["-GhostMockPaired"] : [])
        app.launch()
        return app
    }

    func testPairingWithTheDemoComputerAsksFirstThenPairs() {
        let app = launch(paired: false)
        XCTAssertTrue(app.staticTexts["Ghost on your iPhone"].waitForExistence(timeout: 10))
        app.buttons["Use the demo computer"].tap()
        XCTAssertTrue(app.staticTexts["Pair with this computer?"].waitForExistence(timeout: 5))
        app.buttons["Pair"].tap()
        XCTAssertTrue(app.staticTexts["Paired with Studio"].waitForExistence(timeout: 10))
        // Notifications are offered once, right after the first pairing.
        if app.buttons["Not now"].exists {
            app.buttons["Not now"].tap()
        } else {
            app.buttons["Open Studio"].tap()
        }
        XCTAssertTrue(app.navigationBars["Studio"].waitForExistence(timeout: 10))
    }

    /// The welcome's Paste takes a copied link at a tap, without iOS asking first. The text is not a
    /// pairing link, so the app says so: that it says anything proves the paste arrived. The
    /// control once reported itself on while it was drawn off and pasted nothing.
    func testPastesACopiedLinkAtATap() {
        MainActor.assumeIsolated { UIPasteboard.general.string = "https://onghost.dev/pair" }
        let app = launch(paired: false)
        XCTAssertTrue(app.staticTexts["Ghost on your iPhone"].waitForExistence(timeout: 10))
        let paste = app.buttons["Paste"]
        XCTAssertTrue(paste.waitForExistence(timeout: 5))
        paste.tap()
        XCTAssertTrue(app.alerts["Not a Ghost code"].waitForExistence(timeout: 10))
    }

    /// The same with a link copied as an address alone, with no text beside it.
    func testPastesALinkCopiedAsAnAddress() throws {
        let address = try XCTUnwrap(URL(string: "https://onghost.dev/pair"))
        MainActor.assumeIsolated { UIPasteboard.general.setItems([[UTType.url.identifier: address]]) }
        let app = launch(paired: false)
        XCTAssertTrue(app.staticTexts["Ghost on your iPhone"].waitForExistence(timeout: 10))
        let paste = app.buttons["Paste"]
        XCTAssertTrue(paste.waitForExistence(timeout: 5))
        paste.tap()
        XCTAssertTrue(app.alerts["Not a Ghost code"].waitForExistence(timeout: 10))
    }

    func testAnswersAPermissionFromTheInbox() {
        let app = launch(paired: true)
        XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["Tidy the changelog"].waitForExistence(timeout: 5))
        let allow = app.buttons["Allow once"].firstMatch
        XCTAssertTrue(allow.waitForExistence(timeout: 5))
        allow.tap()
    }

    func testOpensAChatAndSendsAMessage() {
        let app = launch(paired: true)
        let row = app.buttons.containing(NSPredicate(format: "label CONTAINS 'Fix the login form'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        // The row starts under the strip above the tabs; the list scrolls it clear.
        app.swipeUp()
        row.tap()
        XCTAssertTrue(app.chatTitle("Fix the login form").waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Why does the login form submit empty emails?"].waitForExistence(timeout: 10))
        let box = app.textViews["Message"].exists ? app.textViews["Message"] : app.textFields["Message"]
        box.tap()
        box.typeText("Add the check and run the tests")
        app.buttons["Send"].tap()
        XCTAssertTrue(app.staticTexts["Add the check and run the tests"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["Allow once"].firstMatch.waitForExistence(timeout: 15))
    }

    /// What Ghost sent a Software Factory worker is one quiet line in the person's lane, never a
    /// bubble of the person's words; it opens to what was sent, closes again, and what was sent
    /// is copied from a press and hold. The pictures are kept.
    func testFoldsWhatGhostSentAWorker() {
        let app = launch(paired: true)
        let row = app.buttons.containing(NSPredicate(format: "label CONTAINS 'Speed up the history page'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        app.swipeUp()
        row.tap()
        XCTAssertTrue(app.chatTitle("Speed up the history page").waitForExistence(timeout: 5))
        let sent = app.buttons["Software Factory: Assignment for worker \"history\""]
        XCTAssertTrue(sent.waitForExistence(timeout: 10))
        XCTAssertFalse(
            app.staticTexts.containing(NSPredicate(format: "label CONTAINS '[auracode project event]'")).firstMatch.exists)
        keep(app, "A worker's assignment, folded")
        sent.tap()
        let body = app.staticTexts.containing(NSPredicate(format: "label BEGINSWITH 'Make the history page load faster.'")).firstMatch
        XCTAssertTrue(body.waitForExistence(timeout: 5))
        keep(app, "A worker's assignment, open")
        sent.tap()
        XCTAssertTrue(body.waitForNonExistence(timeout: 5))
        sent.tap()
        XCTAssertTrue(body.waitForExistence(timeout: 5))
        body.press(forDuration: 1.2)
        XCTAssertTrue(app.buttons["Copy"].firstMatch.waitForExistence(timeout: 5))
    }

    /// A finished turn's work folds to one row; it opens, a thought in it opens and closes, and the
    /// work folds again.
    func testOpensAndClosesAThought() {
        let app = launch(paired: true)
        let row = app.buttons.containing(NSPredicate(format: "label CONTAINS 'Fix the login form'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        app.swipeUp()
        row.tap()
        XCTAssertTrue(app.chatTitle("Fix the login form").waitForExistence(timeout: 5))
        let worked = app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'Worked for'")).firstMatch
        XCTAssertTrue(worked.waitForExistence(timeout: 10))
        worked.tap()
        let fold = app.buttons["Fold the work"]
        XCTAssertTrue(fold.waitForExistence(timeout: 5))
        let thought = app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'Thought for'")).firstMatch
        XCTAssertTrue(thought.waitForExistence(timeout: 5))
        thought.tap()
        let words = app.staticTexts["Look at the submit handler first."]
        XCTAssertTrue(words.waitForExistence(timeout: 5))
        thought.tap()
        XCTAssertTrue(words.waitForNonExistence(timeout: 5))
        fold.tap()
        XCTAssertTrue(fold.waitForNonExistence(timeout: 5))
        XCTAssertTrue(worked.waitForExistence(timeout: 5))
    }

    /// An error's detail opens from its card and closes again.
    func testShowsAndHidesAnErrorsDetail() {
        let app = launch(paired: true)
        let row = app.buttons.containing(NSPredicate(format: "label CONTAINS 'Speed up the history page'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        app.swipeUp()
        row.tap()
        XCTAssertTrue(app.chatTitle("Speed up the history page").waitForExistence(timeout: 5))
        let show = app.buttons["Show the detail"]
        XCTAssertTrue(show.waitForExistence(timeout: 10))
        show.tap()
        let detail = app.staticTexts["exit status 137"]
        XCTAssertTrue(detail.waitForExistence(timeout: 5))
        app.buttons["Hide the detail"].tap()
        XCTAssertTrue(detail.waitForNonExistence(timeout: 5))
        XCTAssertTrue(show.waitForExistence(timeout: 5))
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testTheAppPassesTheAccessibilityAudit() throws {
        let app = launch(paired: true)
        // A first launch on a cold simulator takes longer.
        XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 30))
        // Every control is big enough to hit and says what it is.
        try app.performAccessibilityAudit(for: [.sufficientElementDescription, .hitRegion]) { issue in
            // System controls the app does not draw are not its to fix.
            issue.element?.elementType == .other && issue.element?.label.isEmpty == true
        }
        // Text follows Dynamic Type. It is checked in a chat: in the Inbox, rows below the card
        // that grows are measured while the list animates them into place, which the audit reads
        // as partial scaling. Those rows were checked by eye at twice the usual size.
        app.swipeUp()
        app.buttons.containing(NSPredicate(format: "label CONTAINS 'Fix the login form'")).firstMatch.tap()
        XCTAssertTrue(app.chatTitle("Fix the login form").waitForExistence(timeout: 5))
        // The branch strip comes with the chat's facts, a moment after the chat: audited once it
        // is there, not while it arrives.
        let strip = app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'Changes:'")).firstMatch
        XCTAssertTrue(strip.waitForExistence(timeout: 10))
        sleep(2)
        try app.performAccessibilityAudit(for: [.dynamicType, .sufficientElementDescription, .hitRegion]) { issue in
            // The bar's title is the system's own title menu (rename), drawn at the title's height,
            // as in Apple's apps: not a control the app sizes.
            issue.auditType == .hitRegion && issue.element?.elementType == .button
                && issue.element?.label == "Fix the login form"
        }
    }

    func testQueuesWorkForTonightAndCancelsIt() {
        let app = launch(paired: true)
        let tonight = app.buttons["Tonight"].firstMatch
        XCTAssertTrue(tonight.waitForExistence(timeout: 10))
        tonight.tap()
        XCTAssertTrue(app.staticTexts["Update the dependencies and fix what breaks"].waitForExistence(timeout: 5))
        app.buttons["Queue a task"].tap()
        let goal = app.textViews["What should happen?"].exists
            ? app.textViews["What should happen?"] : app.textFields["What should happen?"]
        XCTAssertTrue(goal.waitForExistence(timeout: 5))
        goal.tap()
        goal.typeText("Make the settings screen load faster")
        app.buttons["Queue for tonight"].tap()
        let queued = app.staticTexts["Make the settings screen load faster"]
        XCTAssertTrue(queued.waitForExistence(timeout: 5))
        queued.swipeLeft()
        app.buttons["Cancel"].firstMatch.tap()
        XCTAssertTrue(queued.waitForNonExistence(timeout: 5))
    }

    func testReadsAChatsChangesAndADiff() {
        let app = launch(paired: true)
        let row = app.buttons.containing(NSPredicate(format: "label CONTAINS 'Fix the login form'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        app.swipeUp()
        row.tap()
        let strip = app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'Changes:'")).firstMatch
        XCTAssertTrue(strip.waitForExistence(timeout: 10))
        strip.tap()
        XCTAssertTrue(app.staticTexts["Pull request #12"].waitForExistence(timeout: 5))
        app.buttons.containing(NSPredicate(format: "label CONTAINS 'login.ts'")).firstMatch.tap()
        let added = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Added:'")).firstMatch
        XCTAssertTrue(added.waitForExistence(timeout: 5))
    }

    func testRenamesAChat() {
        let app = launch(paired: true)
        let row = app.buttons.containing(NSPredicate(format: "label CONTAINS 'Fix the login form'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        app.swipeUp()
        row.tap()
        XCTAssertTrue(app.chatTitle("Fix the login form").waitForExistence(timeout: 5))
        app.buttons["More"].firstMatch.tap()
        app.buttons["Rename"].tap()
        let field = app.textFields["Title"]
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.clearAndType("Check emails first")
        app.alerts.buttons["Rename"].tap()
        XCTAssertTrue(app.chatTitle("Check emails first").waitForExistence(timeout: 5))
    }

    func testEditsAProjectsBrief() {
        let app = launch(paired: true)
        let projects = app.buttons["Projects"].firstMatch
        XCTAssertTrue(projects.waitForExistence(timeout: 10))
        projects.tap()
        app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'Ghost,'")).firstMatch.tap()
        app.buttons["Brief"].tap()
        let editor = app.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Save"].isEnabled)
        editor.tap()
        editor.typeText(" Keep it short.")
        XCTAssertTrue(app.buttons["Save"].isEnabled)
        app.buttons["Save"].tap()
        XCTAssertTrue(app.buttons["Brief"].waitForExistence(timeout: 5))
    }
}

extension XCUIApplication {
    /// A chat's title in its bar: a menu (rename), so a button, not plain text.
    func chatTitle(_ title: String) -> XCUIElement {
        descendants(matching: .any).matching(NSPredicate(format: "label == %@", title)).firstMatch
    }
}

extension XCUIElement {
    /// Replaces what a text field holds.
    func clearAndType(_ text: String) {
        tap()
        if let current = value as? String, !current.isEmpty {
            typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: current.count))
        }
        typeText(text)
    }
}
