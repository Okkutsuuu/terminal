import XCTest
@testable import OkkutsuCore

final class SettingsTests: XCTestCase {
    func testDefaults() {
        let s = SettingsStore(url: nil)
        XCTAssertEqual(s.string("smartFocus.mode"), "pause")
        XCTAssertEqual(s.int("stage.minColumns"), 80)
        XCTAssertFalse(s.bool("smartFocus.resume"))
        XCTAssertEqual(s.string("general.startup"), "restore")
    }

    func testValuesOutsideTheSchemaAreRefused() {
        let s = SettingsStore(url: nil)
        XCTAssertFalse(s.set("smartFocus.mode", "explode"))
        XCTAssertFalse(s.set("terminal.fontSize", 99))
        XCTAssertFalse(s.set("terminal.fontSize", 14.5))
        XCTAssertFalse(s.set("terminal.cursorBlink", 1))
        XCTAssertFalse(s.set("no.such.key", true))
        XCTAssertFalse(s.set("stage.platforms", ["youtube", "somewhere"]))
        XCTAssertEqual(s.int("terminal.fontSize"), 14)
    }

    func testTheAgentsARunMayStartAreNoneUntilNamed() {
        let s = SettingsStore(url: nil)
        XCTAssertEqual(s["orchestration.allowed"] as? [String], [])
        XCTAssertTrue(s.set("orchestration.allowed", ["claude", "grok", "claude"]))
        XCTAssertEqual(s["orchestration.allowed"] as? [String], ["claude", "grok"])
        // Names only: nothing that could be read as a path, a flag with a value, or a sentence.
        for bad in [["Claude"], ["../x"], ["a b"], [""], [String(repeating: "a", count: 41)], ["a;b"], ["a\nb"]] {
            XCTAssertFalse(s.set("orchestration.allowed", bad), "\(bad)")
        }
        XCTAssertFalse(s.set("orchestration.allowed", "claude"))
        XCTAssertFalse(s.set("orchestration.allowed", Array(repeating: "a", count: 33)))
        XCTAssertEqual(s["orchestration.allowed"] as? [String], ["claude", "grok"])
        XCTAssertEqual(s.int("orchestration.agents"), 2)
        XCTAssertEqual(s.int("orchestration.attempts"), 2)
        XCTAssertFalse(s.set("orchestration.agents", 5))
        XCTAssertFalse(s.set("orchestration.attempts", 0))
        XCTAssertTrue(s.set("orchestration.attempts", 5))
    }

    func testShortcutsMustUseCommand() {
        let s = SettingsStore(url: nil)
        XCTAssertTrue(s.set("shortcuts", ["stage.toggle": "shift+cmd+s", "palette.open": ""]))
        XCTAssertFalse(s.set("shortcuts", ["stage.toggle": "shift+s"]))
    }

    func testSavedAndReloaded() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + "/settings.json")
        defer { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
        XCTAssertTrue(SettingsStore(url: url).set("stage.side", "left"))
        XCTAssertEqual(SettingsStore(url: url).string("stage.side"), "left")
    }

    func testAStoredFileWithBadValuesKeepsTheGoodOnes() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".json")
        defer { try? FileManager.default.removeItem(at: url) }
        try Data(#"{"stage.side":"left","terminal.fontSize":"huge","unknown":1}"#.utf8).write(to: url)
        let s = SettingsStore(url: url)
        XCTAssertEqual(s.string("stage.side"), "left")
        XCTAssertEqual(s.int("terminal.fontSize"), 14)
    }

    func testKeyCombo() {
        XCTAssertEqual(KeyCombo.parse("shift+cmd+P")?.key, "p")
        XCTAssertEqual(KeyCombo.parse("cmd++")?.key, "+")
        XCTAssertEqual(KeyCombo.parse("alt+cmd+left")?.alt, true)
        XCTAssertNil(KeyCombo.parse("ctrl+p"))
        XCTAssertNil(KeyCombo.parse("cmd+f13"))
    }
}

final class AppStateTests: XCTestCase {
    func testRecentsMoveToTheFrontWithoutDuplicates() {
        let s = AppStateStore(url: nil)
        s.opened("/a"); s.opened("/b"); s.opened("/a")
        XCTAssertEqual(s.recents.map(\.path), ["/a", "/b"])
    }

    func testRecentsAreCapped() {
        let s = AppStateStore(url: nil)
        for i in 0..<(AppStateStore.maxRecents + 5) { s.opened("/p\(i)") }
        XCTAssertEqual(s.recents.count, AppStateStore.maxRecents)
    }

    func testResumablesReplaceTheSameAgentAndFolder() {
        let s = AppStateStore(url: nil)
        s.stopped(agent: "claude", path: "/a", title: "one")
        s.stopped(agent: "claude", path: "/a", title: "two")
        s.stopped(agent: "codex", path: "/a", title: "three")
        XCTAssertEqual(s.resumables.map(\.title), ["three", "two"])
        s.forgetResumable(agent: "codex", path: "/a")
        XCTAssertEqual(s.resumables.map(\.title), ["two"])
    }

    func testForgetHistoryKeepsTheOpenWorkspaces() {
        let s = AppStateStore(url: nil)
        s.opened("/a"); s.stopped(agent: "claude", path: "/a", title: "t"); s.setWorkspaces("[]")
        s.forgetHistory()
        XCTAssertTrue(s.recents.isEmpty)
        XCTAssertTrue(s.resumables.isEmpty)
        XCTAssertEqual(s.workspaces, "[]")
    }

    func testFavouritesAreKeptNewestFirstAndCanBeTakenAway() {
        let s = AppStateStore(url: nil)
        s.setFavorite("grok/grok-build", on: true)
        s.setFavorite("claude/opus", on: true)
        s.setFavorite("grok/grok-build", on: true)
        XCTAssertEqual(s.favorites, ["grok/grok-build", "claude/opus"])
        s.setFavorite("claude/opus", on: false)
        XCTAssertEqual(s.favorites, ["grok/grok-build"])
        s.setFavorite("", on: true)
        s.setFavorite(String(repeating: "x", count: 300), on: true)
        XCTAssertEqual(s.favorites, ["grok/grok-build"])
        for i in 0..<(AppStateStore.maxFavorites + 10) { s.setFavorite("a/m\(i)", on: true) }
        XCTAssertEqual(s.favorites.count, AppStateStore.maxFavorites)
    }

    func testRecentChoicesKeepOneEntryPerAgentAndModel() {
        let s = AppStateStore(url: nil)
        s.used(.init(agent: "grok", mode: "unified", model: "grok-build", effort: "high"))
        s.used(.init(agent: "claude", mode: "native", model: "", effort: ""))
        s.used(.init(agent: "grok", mode: "native", model: "grok-build", effort: ""))
        XCTAssertEqual(s.choices.map(\.agent), ["grok", "claude"])
        XCTAssertEqual(s.choices.first?.mode, "native")
        for i in 0..<(AppStateStore.maxChoices + 5) { s.used(.init(agent: "a", mode: "native", model: "m\(i)", effort: "")) }
        XCTAssertEqual(s.choices.count, AppStateStore.maxChoices)
    }

    func testForgetHistoryForgetsRecentChoicesAndKeepsFavourites() {
        let s = AppStateStore(url: nil)
        s.setFavorite("grok/grok-build", on: true)
        s.used(.init(agent: "grok", mode: "unified", model: "grok-build", effort: ""))
        s.forgetHistory()
        XCTAssertTrue(s.choices.isEmpty)
        XCTAssertEqual(s.favorites, ["grok/grok-build"])
    }

    func testAStateFileFromV01StillReads() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".json")
        defer { try? FileManager.default.removeItem(at: url) }
        try Data(#"{"recents":[{"path":"/a","openedAt":"2026-12-01T10:00:00Z"}],"resumables":[]}"#.utf8).write(to: url)
        let s = AppStateStore(url: url)
        XCTAssertEqual(s.recents.map(\.path), ["/a"])
        XCTAssertTrue(s.favorites.isEmpty)
        s.setFavorite("claude/opus", on: true)
        let again = AppStateStore(url: url)
        XCTAssertEqual(again.favorites, ["claude/opus"])
        XCTAssertEqual(again.recents.map(\.path), ["/a"])
    }

    func testMissingFoldersArePruned() {
        let s = AppStateStore(url: nil)
        s.opened("/gone"); s.opened("/here")
        s.pruneMissing { $0 == "/here" }
        XCTAssertEqual(s.recents.map(\.path), ["/here"])
    }

    func testSavedAndReloaded() {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".json")
        defer { try? FileManager.default.removeItem(at: url) }
        AppStateStore(url: url).opened("/a")
        XCTAssertEqual(AppStateStore(url: url).recents.map(\.path), ["/a"])
    }
}
