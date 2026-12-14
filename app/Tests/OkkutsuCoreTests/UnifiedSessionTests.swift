import XCTest
@testable import OkkutsuCore

/// Unified Mode against the stand-in agent in Tests/fixtures (a real process speaking the Agent
/// Client Protocol over pipes). Skipped where Node is not installed.
final class UnifiedSessionTests: XCTestCase {
    private var folder = ""
    private var sessions: [UnifiedSession] = []

    override func setUpWithError() throws {
        folder = NSTemporaryDirectory() + "okk-unified-" + UUID().uuidString
        try FileManager.default.createDirectory(atPath: folder, withIntermediateDirectories: true)
        // The agent resolves its folder; so does the test, or paths would not compare equal.
        folder = URL(fileURLWithPath: folder).resolvingSymlinksInPath().path
    }

    override func tearDown() {
        sessions.forEach { $0.close() }
        sessions = []
        try? FileManager.default.removeItem(atPath: folder)
    }

    // MARK: Equipment

    static let agentScript = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        .appendingPathComponent("fixtures/fake-acp-agent.mjs").path

    static func node() throws -> String {
        let path = ProcessInfo.processInfo.environment["PATH"] ?? "/usr/local/bin:/opt/homebrew/bin:/usr/bin"
        for dir in path.split(separator: ":") {
            let candidate = "\(dir)/node"
            if FileManager.default.isExecutableFile(atPath: candidate) { return candidate }
        }
        throw XCTSkip("Node is not installed: the stand-in agent cannot run")
    }

    final class Watch {
        var events: [[String: Any]] = []
        var activity: [UnifiedSession.Activity] = []
        var turns: [UnifiedSession.Turn] = []
        var ids: [String] = []
    }

    private func make(env: [String: String] = [:], resume: String? = nil, model: String? = nil, effort: String? = nil,
                      savedSignIn: String? = nil) throws -> (UnifiedSession, Watch) {
        var environment = ProcessInfo.processInfo.environment
        for (k, v) in env { environment[k] = v }
        let s = UnifiedSession(.init(executable: try Self.node(), arguments: [Self.agentScript], environment: environment,
                                     directory: folder, agentName: "Fake Agent", clientVersion: "test",
                                     resume: resume, model: model, effort: effort, savedSignIn: savedSignIn))
        let w = Watch()
        s.onEvent = { w.events.append($0) }
        s.onActivity = { w.activity.append($0) }
        s.onTurn = { w.turns.append($0) }
        s.onSessionID = { w.ids.append($0) }
        sessions.append(s)
        s.start()
        return (s, w)
    }

    private func wait(_ what: String, timeout: TimeInterval = 15, file: StaticString = #filePath, line: UInt = #line, _ done: () -> Bool) {
        let end = Date().addingTimeInterval(timeout)
        while !done() && Date() < end { RunLoop.main.run(until: Date().addingTimeInterval(0.01)) }
        XCTAssertTrue(done(), "timed out waiting for: \(what)", file: file, line: line)
    }

    private func items(_ s: UnifiedSession, _ kind: String) -> [[String: Any]] {
        (s.snapshot()["items"] as? [[String: Any]] ?? []).filter { ($0["kind"] as? String) == kind }
    }

    private func option(_ s: UnifiedSession, _ id: String) -> [String: Any] {
        s.options.first { ($0["id"] as? String) == id } ?? [:]
    }

    private func values(_ option: [String: Any]) -> [String] {
        (option["choices"] as? [[String: Any]] ?? []).compactMap { $0["value"] as? String }
    }

    private func ready(_ s: UnifiedSession) { wait("ready") { s.phase == .ready } }

    // MARK: Starting

    func testStartsReadyWithTheAgentsOwnOptions() throws {
        let (s, w) = try make()
        ready(s)
        XCTAssertTrue(s.acceptsImages)
        XCTAssertEqual(w.ids.count, 1)
        XCTAssertEqual(s.sessionID, w.ids.first)
        let model = option(s, "model")
        XCTAssertEqual(model["category"] as? String, "model")
        XCTAssertEqual(model["value"] as? String, "fake-large")
        XCTAssertEqual(values(model), ["fake-small", "fake-large", "fake-huge"], "grouped options are flattened")
        XCTAssertEqual((model["choices"] as? [[String: Any]])?.last?["group"] as? String, "Deep")
        XCTAssertEqual(values(option(s, "effort")), ["low", "medium", "high"])
        XCTAssertEqual(option(s, "web")["type"] as? String, "boolean")
        XCTAssertEqual(option(s, "web")["value"] as? Bool, false)
        XCTAssertEqual(w.activity.last, .idle)
    }

    func testShellNoiseBeforeTheFirstMessageIsSkipped() throws {
        let (s, _) = try make(env: ["FAKE_ACP_NOISE": "1"])
        ready(s)
    }

    func testANewerProtocolIsRefusedInPlainWords() throws {
        let (s, w) = try make(env: ["FAKE_ACP_PROTOCOL": "2"])
        wait("failed") { s.phase == .failed }
        XCTAssertTrue((s.state()["problem"] as? String ?? "").contains("protocol"))
        XCTAssertEqual(w.activity.last, .failed)
    }

    func testTheChoiceMadeBeforeStartingIsApplied() throws {
        let (s, _) = try make(model: "fake-huge", effort: "xhigh")
        ready(s)
        XCTAssertEqual(option(s, "model")["value"] as? String, "fake-huge")
        XCTAssertEqual(option(s, "effort")["value"] as? String, "xhigh")
        XCTAssertTrue(items(s, "notice").isEmpty)
    }

    func testAChoiceTheAgentDoesNotOfferIsSaidNotFaked() throws {
        let (s, _) = try make(model: "no-such-model")
        ready(s)
        XCTAssertEqual(option(s, "model")["value"] as? String, "fake-large")
        XCTAssertTrue((items(s, "notice").first?["text"] as? String ?? "").contains("no-such-model"))
    }

    // MARK: Signing in

    func testASavedSignInIsUsedWithoutAsking() throws {
        let (s, _) = try make(env: ["FAKE_ACP_AUTH": "required"], savedSignIn: "fake-token")
        ready(s)
    }

    func testWithoutASavedSignInThePersonIsAsked() throws {
        let (s, w) = try make(env: ["FAKE_ACP_AUTH": "required"])
        wait("asks to sign in") { s.phase == .signIn }
        XCTAssertEqual(w.activity.last, .needsYou("Needs you to sign in"))
        let methods = s.state()["signIn"] as? [[String: Any]] ?? []
        XCTAssertEqual(methods.map { $0["id"] as? String }, ["fake-token", "fake-terminal"])
        XCTAssertEqual(methods.last?["terminal"] as? Bool, true)
        s.signIn("fake-terminal")       // a terminal sign-in is not something this call can do
        XCTAssertEqual(s.phase, .signIn)
        s.signIn("fake-token")
        ready(s)
    }

    // MARK: Turns

    func testAReplyStreamsIntoOneMessage() throws {
        let (s, w) = try make()
        ready(s)
        XCTAssertTrue(s.prompt("say hello wide world"))
        XCTAssertEqual(s.phase, .working)
        XCTAssertFalse(s.prompt("say again"), "one turn at a time")
        wait("turn over") { s.phase == .ready }
        XCTAssertEqual(items(s, "user").map { $0["text"] as? String }, ["say hello wide world"])
        XCTAssertEqual(items(s, "agent").map { $0["text"] as? String }, ["hello wide world"])
        XCTAssertTrue(w.events.contains { ($0["op"] as? String) == "text" }, "later pieces arrive as additions")
        XCTAssertEqual(w.activity.suffix(2), [.working, .done])
        XCTAssertEqual(w.turns.last?.stopReason, "end_turn")
        XCTAssertEqual(w.turns.last?.asked, "say hello wide world", "the turn says what was asked")
        XCTAssertEqual(w.turns.last?.said, "hello wide world", "and what the agent answered last")
    }

    func testAThoughtAndAReplyAreSeparateItems() throws {
        let (s, _) = try make()
        ready(s)
        s.prompt("think")
        wait("turn over") { s.phase == .ready }
        XCTAssertEqual(items(s, "thought").count, 1)
        XCTAssertTrue((items(s, "agent").first?["text"] as? String ?? "").contains("```sh"))
    }

    func testThePlanIsKeptAsItAdvances() throws {
        let (s, w) = try make()
        ready(s)
        s.prompt("plan")
        wait("turn over") { s.phase == .ready }
        let plans = items(s, "plan")
        XCTAssertEqual(plans.count, 1, "one plan per turn, replaced as it changes")
        let entries = plans[0]["entries"] as? [[String: Any]] ?? []
        XCTAssertEqual(entries.map { $0["status"] as? String }, ["completed", "completed", "completed"])
        XCTAssertEqual(w.turns.last?.plan.map { $0.0 }, ["Read the code", "Make the change", "Run the tests"])
    }

    func testAllowingAnEditLetsTheAgentWriteAndTheChangeIsReported() throws {
        let (s, w) = try make()
        ready(s)
        s.prompt("edit notes.txt")
        wait("permission asked") { !self.items(s, "permission").isEmpty }
        XCTAssertEqual(w.activity.last, .needsYou("Wants to change a file"))
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder + "/notes.txt"), "nothing is written before the answer")
        let ask = items(s, "permission")[0]
        XCTAssertEqual((ask["options"] as? [[String: Any]])?.map { $0["kind"] as? String }, ["allow_once", "allow_always", "reject_once"])
        XCTAssertEqual(ask["title"] as? String, "Edit notes.txt")
        s.answer(ask["id"] as! String, option: "not-offered")
        XCTAssertNil(items(s, "permission")[0]["chosen"], "only an offered option is an answer")
        s.answer(ask["id"] as! String, option: "yes")
        wait("turn over") { s.phase == .ready }
        XCTAssertEqual(try String(contentsOfFile: folder + "/notes.txt", encoding: .utf8), "edited by the fake agent, turn 1\n")
        let tool = items(s, "tool")[0]
        XCTAssertEqual(tool["status"] as? String, "completed")
        XCTAssertEqual(tool["paths"] as? [String], ["notes.txt"], "paths inside the project are shown relative to it")
        let change = (tool["changes"] as? [[String: Any]])?.first ?? [:]
        XCTAssertEqual(change["added"] as? Int, 1)
        XCTAssertEqual(change["created"] as? Bool, true)
        XCTAssertEqual(w.turns.last?.files, [folder + "/notes.txt"])
        XCTAssertEqual(items(s, "permission")[0]["chosen"] as? String, "yes")
    }

    func testRejectingAnEditLeavesTheFileAlone() throws {
        let (s, w) = try make()
        ready(s)
        s.prompt("edit notes.txt")
        wait("permission asked") { !self.items(s, "permission").isEmpty }
        s.answer(items(s, "permission")[0]["id"] as! String, option: "no")
        wait("turn over") { s.phase == .ready }
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder + "/notes.txt"))
        XCTAssertEqual(items(s, "tool")[0]["status"] as? String, "failed")
        XCTAssertEqual(w.turns.last?.files, [], "a change that was refused is not reported as made")
    }

    func testCancellingAnswersAnOpenRequestAsCancelledNeverAllowed() throws {
        let (s, w) = try make()
        ready(s)
        s.prompt("edit notes.txt")
        wait("permission asked") { !self.items(s, "permission").isEmpty }
        s.cancel()
        wait("turn over") { s.phase == .ready }
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder + "/notes.txt"))
        XCTAssertEqual(items(s, "permission")[0]["chosen"] as? String, "cancelled")
        XCTAssertEqual(w.turns.last?.stopReason, "cancelled")
        XCTAssertEqual(w.activity.last, .idle)
    }

    func testALongTurnStopsWhenCancelled() throws {
        let (s, w) = try make()
        ready(s)
        s.prompt("slow")
        wait("first words") { !self.items(s, "agent").isEmpty }
        let started = Date()
        s.cancel()
        wait("turn over") { s.phase == .ready }
        XCTAssertLessThan(Date().timeIntervalSince(started), 3)
        XCTAssertEqual(w.turns.last?.stopReason, "cancelled")
        XCTAssertTrue(s.prompt("say still usable"))
        wait("turn over") { s.phase == .ready }
        XCTAssertEqual(items(s, "agent").last?["text"] as? String, "still usable")
    }

    func testImagesGoAsImageBlocksAndAreMarkedSentOnceTaken() throws {
        let (s, _) = try make()
        ready(s)
        let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3])
        XCTAssertTrue(s.prompt("image", images: [.init(name: "one.png", mimeType: "image/png", data: png),
                                                 .init(name: "two.jpg", mimeType: "image/jpeg", data: Data([0xFF, 0xD8, 0xFF]))]))
        XCTAssertEqual(items(s, "user")[0]["sent"] as? String, "pending")
        wait("turn over") { s.phase == .ready }
        XCTAssertEqual(items(s, "agent").last?["text"] as? String, "Images received: 2 (image/png 11 bytes, image/jpeg 3 bytes).")
        XCTAssertEqual(items(s, "user")[0]["sent"] as? String, "yes")
        XCTAssertEqual((items(s, "user")[0]["images"] as? [[String: Any]])?.count, 2)
    }

    func testAPictureThatWasRefusedIsSaidNotToHaveBeenSent() throws {
        let (s, _) = try make()
        ready(s)
        XCTAssertTrue(s.prompt("refuse", images: [.init(name: "one.png", mimeType: "image/png", data: Data([0x89, 0x50, 0x4E, 0x47]))]))
        wait("turn over") { s.phase == .ready }
        XCTAssertEqual(items(s, "user")[0]["sent"] as? String, "no")
    }

    func testAReportThatIsNotWorkDoesNotCountAsTakingTheMessage() throws {
        // The agent sends something (its usage) and then refuses: "received" must not have been said.
        let (s, _) = try make()
        ready(s)
        XCTAssertTrue(s.prompt("tease", images: [.init(name: "one.png", mimeType: "image/png", data: Data([0x89, 0x50, 0x4E, 0x47]))]))
        wait("turn over") { s.phase == .ready }
        XCTAssertEqual(items(s, "user")[0]["sent"] as? String, "no")
    }

    func testAMessageOnItsWayWhenTheAgentStopsIsNotSaidToHaveArrivedOrNot() throws {
        let (s, _) = try make()
        ready(s)
        XCTAssertTrue(s.prompt("vanish", images: [.init(name: "one.png", mimeType: "image/png", data: Data([0x89, 0x50, 0x4E, 0x47]))]))
        wait("failed") { s.phase == .failed }
        XCTAssertEqual(items(s, "user")[0]["sent"] as? String, "unknown")
    }

    func testASentPictureKeepsItsPreviewAndNothingElse() throws {
        let (s, _) = try make()
        ready(s)
        let small = "data:image/jpeg;base64,/9j/4AAQ"
        XCTAssertTrue(s.prompt("image", images: [.init(name: "one.png", mimeType: "image/png", data: Data([0x89, 0x50, 0x4E, 0x47]), thumb: small),
                                                 .init(name: "two.png", mimeType: "image/png", data: Data([0x89, 0x50, 0x4E, 0x47]))]))
        wait("turn over") { s.phase == .ready }
        let shown = try XCTUnwrap(items(s, "user")[0]["images"] as? [[String: Any]])
        XCTAssertEqual(shown.count, 2)
        XCTAssertEqual(shown[0]["name"] as? String, "one.png")
        XCTAssertEqual(shown[0]["thumb"] as? String, small)
        XCTAssertEqual(Set(shown[0].keys), ["name", "thumb"], "the picture's own bytes are not kept in the conversation")
        XCTAssertEqual(Set(shown[1].keys), ["name"])
        // What the interface is given when it draws the conversation again holds the same.
        let again = try XCTUnwrap((s.snapshot()["items"] as? [[String: Any]])?.first { $0["kind"] as? String == "user" })
        XCTAssertEqual((again["images"] as? [[String: Any]])?.first?["thumb"] as? String, small)
    }

    func testAnAgentThatTakesNoImagesIsNotSentAny() throws {
        let (s, _) = try make(env: ["FAKE_ACP_IMAGES": "no"])
        ready(s)
        XCTAssertFalse(s.acceptsImages)
        XCTAssertFalse(s.prompt("image", images: [.init(name: "one.png", mimeType: "image/png", data: Data([1]))]))
        XCTAssertTrue(items(s, "user").isEmpty)
    }

    func testUsageIsWhatTheAgentReported() throws {
        let (s, _) = try make()
        ready(s)
        s.prompt("usage")
        wait("turn over") { s.phase == .ready }
        let usage = s.state()["usage"] as? [String: Any] ?? [:]
        XCTAssertEqual(usage["used"] as? Int, 12000)
        XCTAssertEqual(usage["size"] as? Int, 200000)
        XCTAssertEqual((usage["cost"] as? [String: Any])?["currency"] as? String, "USD")
    }

    func testMessagesThisClientDoesNotKnowAreSkipped() throws {
        let (s, _) = try make()
        ready(s)
        s.prompt("future")
        wait("turn over") { s.phase == .ready }
        XCTAssertEqual(items(s, "agent").last?["text"] as? String, "Still here.")
        XCTAssertTrue(items(s, "notice").isEmpty)
    }

    // MARK: Options

    func testChangingTheModelBringsThatModelsReasoningLevels() throws {
        let (s, w) = try make()
        ready(s)
        var done = false
        s.setOption("model", "fake-small") { done = true }
        wait("changed") { done }
        XCTAssertEqual(option(s, "model")["value"] as? String, "fake-small")
        XCTAssertEqual(values(option(s, "effort")), ["low", "medium"])
        XCTAssertEqual(option(s, "effort")["value"] as? String, "medium")
        XCTAssertTrue(w.events.contains { ($0["op"] as? String) == "options" })
        done = false
        s.setOption("web", true) { done = true }
        wait("changed") { done }
        XCTAssertEqual(option(s, "web")["value"] as? Bool, true)
        done = false
        s.setOption("model", "not-offered") { done = true }
        XCTAssertTrue(done, "a value that is not offered is not sent")
        XCTAssertEqual(option(s, "model")["value"] as? String, "fake-small")
    }

    // MARK: Ending

    // MARK: Whether a message was taken

    func testAMessageIsToldTakenOnceTheAgentShowsItAndOnlyOnce() throws {
        let (s, _) = try make()
        ready(s)
        var told: [[Bool]] = []
        XCTAssertTrue(s.prompt("say hello wide world") { told.append([$0, $1]) })
        XCTAssertTrue(told.isEmpty, "written to the agent is not the same as taken by it")
        wait("taken") { !told.isEmpty }
        wait("turn over") { s.phase == .ready }
        XCTAssertEqual(told, [[true, false]])
        XCTAssertTrue(s.prompt("say again"))
        wait("second turn over") { s.phase == .ready }
        XCTAssertEqual(told.count, 1, "a later message does not answer for an earlier one")
    }

    func testAMessageTheAgentRefusesIsToldNotTaken() throws {
        let (s, _) = try make()
        ready(s)
        var told: [[Bool]] = []
        XCTAssertTrue(s.prompt("refuse") { told.append([$0, $1]) })
        wait("answered") { !told.isEmpty }
        XCTAssertEqual(told, [[false, false]])
        wait("ready again") { s.phase == .ready }
    }

    func testAMessageRefusedBecauseTheSignInEndedSaysSo() throws {
        let (s, _) = try make()
        ready(s)
        var told: [[Bool]] = []
        XCTAssertTrue(s.prompt("signout") { told.append([$0, $1]) })
        wait("answered") { !told.isEmpty }
        XCTAssertEqual(told, [[false, true]], "not taken, and the reason is the sign-in")
    }

    func testAMessageIsToldNotTakenWhenTheConversationEndsFirst() throws {
        let (s, _) = try make()
        ready(s)
        var told: [[Bool]] = []
        XCTAssertTrue(s.prompt("slow") { told.append([$0, $1]) })
        s.close()
        XCTAssertEqual(told, [[false, false]])
        var never: [[Bool]] = []
        XCTAssertFalse(s.prompt("say more") { never.append([$0, $1]) }, "nothing can be sent to a closed conversation")
        XCTAssertTrue(never.isEmpty, "and a message that was not sent is not answered for")
    }

    func testAnAgentThatDiesIsReportedWithWhatItSaid() throws {
        let (s, w) = try make()
        ready(s)
        s.prompt("crash")
        wait("failed") { s.phase == .failed }
        let state = s.state()
        XCTAssertTrue((state["problem"] as? String ?? "").contains("stopped (code 3)"), "\(state["problem"] ?? "")")
        XCTAssertTrue((state["detail"] as? String ?? "").contains("stopping on purpose"))
        XCTAssertEqual(w.activity.last, .failed)
        XCTAssertFalse(s.prompt("say anything"))
    }

    func testAnEarlierConversationIsReopenedFromTheAgentsOwnRecord() throws {
        let state = folder + "/agent-state"
        let (first, w1) = try make(env: ["FAKE_ACP_STATE": state])
        ready(first)
        first.prompt("say remembered words")
        wait("turn over") { first.phase == .ready }
        let id = try XCTUnwrap(w1.ids.first)
        first.close()
        XCTAssertEqual(first.phase, .closed)

        let (second, w2) = try make(env: ["FAKE_ACP_STATE": state], resume: id)
        ready(second)
        XCTAssertEqual(second.sessionID, id)
        XCTAssertEqual(w2.ids, [id])
        XCTAssertEqual(items(second, "user").map { $0["text"] as? String }, ["say remembered words"])
        XCTAssertEqual(items(second, "agent").map { $0["text"] as? String }, ["remembered words"])
        XCTAssertTrue(second.prompt("say and it continues"))
        wait("turn over") { second.phase == .ready }
        XCTAssertEqual(items(second, "agent").last?["text"] as? String, "and it continues")
    }

    func testAConversationTheAgentNoLongerHasBecomesANewOneAndSaysSo() throws {
        let began = Date()
        let (s, w) = try make(env: ["FAKE_ACP_STATE": folder + "/agent-state"], resume: "gone-123")
        ready(s)
        XCTAssertNotEqual(s.sessionID, "gone-123")
        XCTAssertEqual(w.ids.count, 1)
        XCTAssertTrue((items(s, "notice").first?["text"] as? String ?? "").contains("could not be reopened"))
        XCTAssertLessThan(Date().timeIntervalSince(began), 5, "one that was not closed here a moment ago is not waited for")
    }

    /// What the acceptance run met with Grok Build 2.0.21: a conversation closed and asked for
    /// again two seconds later was refused, because the process that had it was still ending.
    private func closedAndHeld(for seconds: Double) throws -> (id: String, state: String) {
        let state = folder + "/agent-state"
        let (first, w1) = try make(env: ["FAKE_ACP_STATE": state])
        ready(first)
        first.prompt("say held words")
        wait("turn over") { first.phase == .ready }
        let id = try XCTUnwrap(w1.ids.first)
        first.close()
        try String(Int(Date().timeIntervalSince1970 * 1000 + seconds * 1000)).write(toFile: state + "/held-until", atomically: true, encoding: .utf8)
        return (id, state)
    }

    func testAConversationClosedAMomentAgoIsAskedForAgainUntilTheAgentLetsGoOfIt() throws {
        let held = try closedAndHeld(for: 2.5)
        let began = Date()
        let (second, w2) = try make(env: ["FAKE_ACP_STATE": held.state], resume: held.id)
        ready(second)
        XCTAssertGreaterThan(Date().timeIntervalSince(began), 2, "it was refused at first")
        XCTAssertEqual(second.sessionID, held.id)
        XCTAssertEqual(w2.ids, [held.id])
        XCTAssertEqual(items(second, "user").map { $0["text"] as? String }, ["say held words"], "the earlier conversation is shown once, not once per try")
        XCTAssertEqual(items(second, "agent").map { $0["text"] as? String }, ["held words"])
        XCTAssertTrue(items(second, "notice").isEmpty, "nothing is said about a new conversation")
    }

    func testAConversationTheAgentKeepsHoldingBecomesANewOneAndSaysSo() throws {
        let was = UnifiedSession.releaseTime
        UnifiedSession.releaseTime = 2
        defer { UnifiedSession.releaseTime = was }
        let held = try closedAndHeld(for: 60)
        let (second, w2) = try make(env: ["FAKE_ACP_STATE": held.state], resume: held.id)
        ready(second)
        XCTAssertNotEqual(second.sessionID, held.id)
        XCTAssertEqual(w2.ids.count, 1)
        XCTAssertTrue((items(second, "notice").first?["text"] as? String ?? "").contains("could not be reopened (Invalid request)"))
        XCTAssertTrue(items(second, "agent").isEmpty)
    }

    func testAConversationBeingWaitedForCanBeClosed() throws {
        let held = try closedAndHeld(for: 60)
        let (second, w2) = try make(env: ["FAKE_ACP_STATE": held.state], resume: held.id)
        wait("asked once") { second.sessionID == held.id }
        RunLoop.main.run(until: Date().addingTimeInterval(0.4))
        second.close()
        RunLoop.main.run(until: Date().addingTimeInterval(1.5))
        XCTAssertEqual(second.phase, .closed, "the try that was waiting does not start it again")
        XCTAssertTrue(w2.ids.isEmpty)
    }

    func testClosingEndsTheAgentsProcess() throws {
        let c = ACPConnection(executable: try Self.node(), arguments: [Self.agentScript],
                              environment: ProcessInfo.processInfo.environment, directory: folder)
        var status: Int32?
        var answer: [String: Any]?
        var refused: ACPConnection.Failure?
        c.onClose = { code, _ in status = code }
        try c.start()
        c.call("initialize", ["protocolVersion": 1]) { if case .success(let v) = $0 { answer = v } }
        c.call("no/such/method") { if case .failure(let f) = $0 { refused = f } }
        wait("answers") { answer != nil && refused != nil }
        XCTAssertEqual(answer?["protocolVersion"] as? Int, 1)
        XCTAssertEqual(((answer?["_meta"] as? [String: Any])?["padding"] as? String)?.count, 40000, "a 40 KB line arrives whole")
        XCTAssertEqual(refused?.code, ACPConnection.Failure.methodNotFound)
        let pid = c.processIdentifier
        c.close()
        var late: ACPConnection.Failure?
        c.call("initialize") { if case .failure(let f) = $0 { late = f } }
        XCTAssertEqual(late?.code, ACPConnection.Failure.closed)
        wait("process gone") { status != nil }
        XCTAssertEqual(status, 0, "it exits by itself when its input closes")
        XCTAssertEqual(kill(pid, 0), -1, "no process left behind")
    }
}
