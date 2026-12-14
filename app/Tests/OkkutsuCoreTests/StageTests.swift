import XCTest
@testable import OkkutsuCore

/// The Stage's platforms (config/platforms.json) and its profiles.
final class StagePlatformTests: XCTestCase {
    private func platforms() throws -> [[String: Any]] {
        let app = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let data = try Data(contentsOf: app.appendingPathComponent("config/platforms.json"))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [[String: Any]])
    }

    private func id(_ list: [[String: Any]], _ address: String) -> String? {
        Platforms.match(list, url: URL(string: address))?["id"] as? String
    }

    func testTheSettingsAllowExactlyThePlatformsInTheCatalog() throws {
        XCTAssertEqual(try platforms().compactMap { $0["id"] as? String }, SettingsStore.stagePlatforms)
        XCTAssertEqual(SettingsStore(url: nil)["stage.platforms"] as? [String], SettingsStore.stagePlatforms)
    }

    func testEveryPlatformOpensItsOwnFrontPageOverHTTPS() throws {
        let list = try platforms()
        for p in list {
            let home = try XCTUnwrap(p["home"] as? String)
            XCTAssertTrue(home.hasPrefix("https://"), home)
            XCTAssertEqual(id(list, home), p["id"] as? String, home)
            XCTAssertFalse((p["name"] as? String ?? "").isEmpty)
            XCTAssertTrue(["landscape", "vertical"].contains(p["shape"] as? String ?? ""))
            // Every flag is there and is a real yes or no: a missing one would read as untested.
            let tested = try XCTUnwrap(p["tested"] as? [String: Bool], home)
            XCTAssertEqual(Set(tested.keys), ["playback", "pause", "mute", "signedIn"])
        }
    }

    func testOnlyWhatWasCheckedOnAMacIsMarkedTested() throws {
        // YouTube's watch page was checked on a Mac (TESTING.md). A flag set anywhere else
        // needs its own record there first; this test is the reminder.
        for p in try platforms() where p["id"] as? String != "youtube" {
            let tested = p["tested"] as? [String: Bool] ?? [:]
            XCTAssertFalse(tested.values.contains(true), "\(p["id"] ?? "?") is marked tested: add its record to TESTING.md and to this test")
        }
    }

    func testAPageBelongsToThePlatformOfItsHostAndPath() throws {
        let list = try platforms()
        XCTAssertEqual(id(list, "https://www.youtube.com/watch?v=abc"), "youtube")
        XCTAssertEqual(id(list, "https://youtu.be/abc"), "youtube")
        XCTAssertEqual(id(list, "https://www.youtube.com/shorts/abc"), "youtube-shorts")
        XCTAssertEqual(id(list, "https://www.youtube.com/shorts"), "youtube-shorts")
        XCTAssertEqual(id(list, "https://www.youtube.com/shortsighted"), "youtube")
        XCTAssertEqual(id(list, "https://www.instagram.com/"), "instagram")
        XCTAssertEqual(id(list, "https://www.instagram.com/reels/"), "instagram-reels")
        XCTAssertEqual(id(list, "https://www.instagram.com/reel/Cabc/"), "instagram-reels")
        XCTAssertEqual(id(list, "https://www.tiktok.com/@someone/video/1"), "tiktok")
        XCTAssertEqual(id(list, "https://www.twitch.tv/somechannel"), "twitch")
        XCTAssertEqual(id(list, "https://x.com/home"), "x")
        XCTAssertEqual(id(list, "https://twitter.com/home"), "x")
        XCTAssertEqual(id(list, "https://old.reddit.com/r/swift"), "reddit")
        XCTAssertEqual(id(list, "https://open.spotify.com/track/1"), "spotify")
    }

    func testALookalikeHostIsNoPlatform() throws {
        let list = try platforms()
        XCTAssertNil(id(list, "https://youtube.com.example.org/watch"))
        XCTAssertNil(id(list, "https://notyoutube.com/"))
        XCTAssertNil(id(list, "https://x.com.example.org/"))
        XCTAssertNil(id(list, "https://accounts.spotify.com/login"))
        XCTAssertNil(id(list, "file:///etc/hosts"))
        XCTAssertNil(Platforms.match(list, url: nil))
    }

    func testAnotherProfileStartsAtTheFrontPageNeverTheSameAddress() throws {
        let list = try platforms()
        let front = { (s: String) in Platforms.frontPage(of: URL(string: s)!, in: list)?.absoluteString }
        XCTAssertEqual(front("https://www.youtube.com/watch?v=private&list=mine"), "https://www.youtube.com/")
        XCTAssertEqual(front("https://www.instagram.com/direct/t/123"), "https://www.instagram.com/")
        XCTAssertEqual(front("https://www.instagram.com/reel/Cabc/"), "https://www.instagram.com/reels/")
        // A site that is no platform: its front page, without the path, the query or the fragment.
        XCTAssertEqual(front("https://accounts.example.org/callback?code=secret#token=abc"), "https://accounts.example.org/")
        XCTAssertEqual(front("http://example.org:8080/a/b?c=d"), "http://example.org:8080/")
        XCTAssertNil(front("file:///tmp/notes.html"))
        XCTAssertNil(front("about:blank"))
    }
}

final class StageProfileTests: XCTestCase {
    func testThereIsAlwaysAMainProfileAndItIsInUseAtFirst() {
        let s = AppStateStore(url: nil)
        XCTAssertEqual(s.stageProfiles, [.init(id: "main", name: "Main")])
        XCTAssertEqual(s.stageProfile, "main")
        XCTAssertFalse(s.removeStageProfile("main"))
        XCTAssertEqual(s.stageProfiles.count, 1)
        XCTAssertTrue(s.staleStores.isEmpty)
    }

    func testAProfileGetsAStoreOfItsOwnAndAUniqueName() throws {
        let s = AppStateStore(url: nil)
        let work = try XCTUnwrap(s.addStageProfile("  Work  "))
        XCTAssertEqual(work.name, "Work")
        XCTAssertNotNil(UUID(uuidString: work.id))
        XCTAssertNil(s.addStageProfile("work"), "names differ by more than case")
        XCTAssertNil(s.addStageProfile("main"))
        XCTAssertNil(s.addStageProfile("   "))
        XCTAssertNil(s.addStageProfile(String(repeating: "n", count: 33)))
        let other = try XCTUnwrap(s.addStageProfile(String(repeating: "n", count: 32)))
        XCTAssertNotEqual(other.id, work.id)
        XCTAssertNil(s.addStageProfile("Same store", id: UUID(uuidString: work.id)!), "a store has one profile")
        XCTAssertEqual(s.stageProfiles.map(\.name), ["Main", "Work", String(repeating: "n", count: 32)])
    }

    func testANameKeepsNothingThatCannotBeSeen() {
        XCTAssertEqual(AppStateStore.profileName("Wo\u{200B}rk\n"), "Work")
        XCTAssertEqual(AppStateStore.profileName("\u{202E}Side\u{2069}"), "Side")
        XCTAssertNil(AppStateStore.profileName("\u{200B}\u{FEFF}"))
        XCTAssertNil(AppStateStore.profileName("\n\t"))
        XCTAssertEqual(AppStateStore.profileName("<b>Work</b>"), "<b>Work</b>", "kept as typed: the interface shows it as text")
    }

    func testAtMostSixProfiles() {
        let s = AppStateStore(url: nil)
        for i in 1..<AppStateStore.maxProfiles { XCTAssertNotNil(s.addStageProfile("P\(i)")) }
        XCTAssertEqual(s.stageProfiles.count, AppStateStore.maxProfiles)
        XCTAssertNil(s.addStageProfile("One more"))
    }

    func testRenamingAndUsing() throws {
        let s = AppStateStore(url: nil)
        let work = try XCTUnwrap(s.addStageProfile("Work"))
        XCTAssertTrue(s.renameStageProfile("main", to: "Personal"))
        XCTAssertFalse(s.renameStageProfile(work.id, to: "personal"))
        XCTAssertTrue(s.renameStageProfile(work.id, to: "work"), "its own name in another case is allowed")
        XCTAssertFalse(s.renameStageProfile("nobody", to: "X"))
        XCTAssertEqual(s.stageProfiles.map(\.name), ["Personal", "work"])
        XCTAssertFalse(s.useStageProfile("nobody"))
        XCTAssertEqual(s.stageProfile, "main")
        XCTAssertTrue(s.useStageProfile(work.id))
        XCTAssertEqual(s.stageProfile, work.id)
    }

    func testRemovingTheProfileInUseGoesBackToMainAndRemembersItsStore() throws {
        let s = AppStateStore(url: nil)
        let work = try XCTUnwrap(s.addStageProfile("Work"))
        let play = try XCTUnwrap(s.addStageProfile("Play"))
        XCTAssertTrue(s.useStageProfile(work.id))
        XCTAssertTrue(s.removeStageProfile(work.id))
        XCTAssertEqual(s.stageProfile, "main")
        XCTAssertEqual(s.stageProfiles.map(\.name), ["Main", "Play"])
        XCTAssertEqual(s.staleStores, [work.id])
        XCTAssertFalse(s.removeStageProfile(work.id), "it is gone already")
        s.storeRemoved(play.id)
        XCTAssertEqual(s.staleStores, [work.id], "only a store that was waiting is crossed off")
        s.storeRemoved(work.id.lowercased())
        XCTAssertTrue(s.staleStores.isEmpty)
    }

    func testProfilesAreSavedAndReadBack() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + "/state.json")
        defer { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
        let s = AppStateStore(url: url)
        let work = try XCTUnwrap(s.addStageProfile("Work"))
        XCTAssertTrue(s.useStageProfile(work.id))
        s.forgetHistory()
        let again = AppStateStore(url: url)
        XCTAssertEqual(again.stageProfiles.map(\.name), ["Main", "Work"])
        XCTAssertEqual(again.stageProfile, work.id, "forgetting history is not forgetting profiles")
    }

    func testAStoredFileIsNotTakenOnTrust() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".json")
        defer { try? FileManager.default.removeItem(at: url) }
        let good = "0B6E2F6C-58B1-4C1D-9B5E-3C1B7A9D2E10"
        let json = """
        {"recents":[],"resumables":[],
         "profiles":[{"id":"../../Library","name":"Up"},{"id":"\(good)","name":"Wo\\u200brk\\n"},{"id":"\(good.lowercased())","name":"Twice"},
                     {"id":"main","name":""}],
         "profile":"../../Library",
         "staleStores":["\(good)","not-a-store","6F6B6B75-7473-7500-5354-414745000002","6f6b6b75-7473-7500-5354-414745000002"]}
        """
        try Data(json.utf8).write(to: url)
        let s = AppStateStore(url: url)
        XCTAssertEqual(s.stageProfiles, [.init(id: "main", name: "Profile"), .init(id: good, name: "Work")])
        XCTAssertEqual(s.stageProfile, "main")
        // A store a profile on the list still uses is never on the list of stores to remove.
        XCTAssertEqual(s.staleStores, ["6F6B6B75-7473-7500-5354-414745000002"])
    }
}
