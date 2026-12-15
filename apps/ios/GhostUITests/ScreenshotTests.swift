import UIKit
import XCTest

/// Every theme, light and dark, at the usual text size and a large one, on every main screen: the
/// welcome, pairing and what follows it, Search and a search that finds nothing; the Inbox, New
/// work, Settings, Projects and a project, Tonight, a chat and its changes. The screenshots are kept
/// in the test results. Run on purpose only (`TEST_RUNNER_GHOST_SCREENSHOTS=1`, or the iPhone app
/// workflow's screenshots input): each theme is eight launches, minutes in all.
/// `TEST_RUNNER_GHOST_SCREENSHOT_THEMES=aura,obsidian,claude` narrows the themes (the workflow's
/// screenshot_themes input); empty means every theme.
final class ScreenshotTests: XCTestCase {
    static let themes = [
        "aura", "void", "bone", "obsidian", "moss", "orchid", "gruvbox",
        "claude", "codex", "grok", "pi", "antigravity", "cursor", "opencode", "oh_my_pi", "hermes",
    ]
    static let sizes = [("usual", "UICTContentSizeCategoryL"), ("large", "UICTContentSizeCategoryAccessibilityL")]

    override func setUp() {
        continueAfterFailure = true
    }

    func testEveryThemeOnTheMainScreens() throws {
        let environment = ProcessInfo.processInfo.environment
        try XCTSkipUnless(environment["GHOST_SCREENSHOTS"] == "1", "Screenshots run on purpose: GHOST_SCREENSHOTS=1.")
        let chosen = (environment["GHOST_SCREENSHOT_THEMES"] ?? "")
            .split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        for theme in chosen.isEmpty ? Self.themes : chosen {
            for appearance in ["light", "dark"] {
                for (size, category) in Self.sizes {
                    let name = "\(theme) \(appearance) \(size)"
                    let look = [
                        "-themeOverride", theme, "-appearance", appearance, "-UIPreferredContentSizeCategoryName", category,
                    ]
                    firstRun(name, look)
                    mainScreens(name, look)
                }
            }
        }
    }

    /// Before any computer: the welcome, the pairing sheet's question and its answer; then, with
    /// the demo computer just paired, Search and a search that finds nothing.
    private func firstRun(_ name: String, _ look: [String]) {
        // Text on the clipboard, so the welcome's Paste is drawn as it is once a link was copied.
        // A test runs on the main thread.
        MainActor.assumeIsolated { UIPasteboard.general.string = "https://onghost.dev/pair" }
        let app = XCUIApplication()
        app.launchArguments = ["-GhostBackend", "mock"] + look
        app.launch()
        defer { app.terminate() }
        guard app.staticTexts["Ghost on your iPhone"].waitForExistence(timeout: 30) else {
            XCTFail("\(name): the welcome did not show")
            return
        }
        sleep(2)
        shoot(app, "\(name): welcome")
        app.buttons["Use the demo computer"].tap()
        guard app.staticTexts["Pair with this computer?"].waitForExistence(timeout: 10) else {
            XCTFail("\(name): the pairing sheet did not show")
            return
        }
        sleep(1)
        shoot(app, "\(name): pair")
        app.buttons["Pair"].tap()
        guard app.staticTexts["Paired with Studio"].waitForExistence(timeout: 15) else {
            XCTFail("\(name): pairing did not finish")
            return
        }
        sleep(1)
        shoot(app, "\(name): paired")
        // Notifications are offered once, right after the first pairing.
        if app.buttons["Not now"].exists {
            app.buttons["Not now"].tap()
        } else {
            app.buttons["Open Studio"].tap()
        }

        let search = app.buttons["Search"].firstMatch
        guard search.waitForExistence(timeout: 10) else {
            XCTFail("\(name): the Search tab did not show")
            return
        }
        search.tap()
        guard app.segmentedControls.firstMatch.waitForExistence(timeout: 10) else {
            XCTFail("\(name): Search did not open")
            return
        }
        sleep(1)
        shoot(app, "\(name): Search")
        let field = app.searchFields.firstMatch
        guard field.waitForExistence(timeout: 5) else {
            XCTFail("\(name): the search field did not show")
            return
        }
        field.tap()
        field.typeText("qqzx")
        if app.staticTexts["No results for \u{201C}qqzx\u{201D}"].waitForExistence(timeout: 10) {
            sleep(1)
            shoot(app, "\(name): no results")
        } else {
            XCTFail("\(name): a search for nothing said nothing")
        }
    }

    /// With the demo computer paired: the Inbox and the sheets it opens, Projects and a project,
    /// Tonight, then a chat and its changes (a chat hides the tabs, so it comes last).
    private func mainScreens(_ name: String, _ look: [String]) {
        let app = XCUIApplication()
        app.launchArguments = ["-GhostBackend", "mock", "-GhostMockPaired"] + look
        app.launch()
        defer { app.terminate() }
        guard app.staticTexts["Needs you"].waitForExistence(timeout: 30) else {
            XCTFail("\(name): the Inbox did not show")
            return
        }
        sleep(1)
        shoot(app, "\(name): Inbox")

        app.buttons["New work"].firstMatch.tap()
        if app.buttons["Start"].waitForExistence(timeout: 10) {
            sleep(1)
            shoot(app, "\(name): New work")
        } else {
            XCTFail("\(name): New work did not open")
        }
        app.buttons["Cancel"].firstMatch.tap()

        let settings = app.buttons["Settings"].firstMatch
        if settings.waitForExistence(timeout: 10) {
            settings.tap()
            if app.navigationBars["Settings"].waitForExistence(timeout: 10) {
                sleep(1)
                shoot(app, "\(name): Settings")
            } else {
                XCTFail("\(name): Settings did not open")
            }
            app.buttons["Done"].firstMatch.tap()
        } else {
            XCTFail("\(name): the Settings button did not come back after New work")
        }

        let projects = app.buttons["Projects"].firstMatch
        if projects.waitForExistence(timeout: 10) {
            projects.tap()
            let project = app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'Ghost,'")).firstMatch
            if project.waitForExistence(timeout: 10) {
                sleep(1)
                shoot(app, "\(name): Projects")
                project.tap()
                if app.buttons["Brief"].waitForExistence(timeout: 10) {
                    sleep(1)
                    shoot(app, "\(name): project")
                } else {
                    XCTFail("\(name): the project did not open")
                }
            } else {
                XCTFail("\(name): Projects did not show")
            }
        }

        let tonight = app.buttons["Tonight"].firstMatch
        if tonight.waitForExistence(timeout: 5) {
            tonight.tap()
            if app.staticTexts["Update the dependencies and fix what breaks"].waitForExistence(timeout: 10) {
                sleep(1)
                shoot(app, "\(name): Tonight")
            } else {
                XCTFail("\(name): Tonight did not show")
            }
        } else {
            XCTFail("\(name): the Tonight tab did not show")
        }

        app.buttons["Inbox"].firstMatch.tap()
        guard app.staticTexts["Needs you"].waitForExistence(timeout: 10) else {
            XCTFail("\(name): the Inbox did not come back")
            return
        }
        // The row starts under the strip above the tabs; the list scrolls it clear.
        app.swipeUp()
        let row = app.buttons.containing(NSPredicate(format: "label CONTAINS 'Fix the login form'")).firstMatch
        guard row.waitForExistence(timeout: 5) else {
            XCTFail("\(name): the chat's row did not show")
            return
        }
        row.tap()
        guard app.staticTexts["Why does the login form submit empty emails?"].waitForExistence(timeout: 10) else {
            XCTFail("\(name): the chat did not open")
            return
        }
        sleep(1)
        shoot(app, "\(name): chat")
        let strip = app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'Changes:'")).firstMatch
        if strip.waitForExistence(timeout: 5) {
            strip.tap()
            if app.staticTexts["Pull request #12"].waitForExistence(timeout: 5) {
                shoot(app, "\(name): changes")
            } else {
                XCTFail("\(name): the changes did not open")
            }
        } else {
            XCTFail("\(name): the chat's branch strip did not show")
        }
    }

    private func shoot(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
