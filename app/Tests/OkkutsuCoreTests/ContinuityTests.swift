import XCTest
@testable import OkkutsuCore

/// Project context, reading a repository, taking secrets out, and putting a handoff together
/// (CONTINUITY.md).
final class ContinuityTests: XCTestCase {
    private var folder: URL!

    override func setUpWithError() throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("okk-continuity-" + UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: folder)
    }

    // Strings shaped like keys. They are put together here so this file holds none.
    private func fake(_ prefix: String, _ body: String, _ count: Int) -> String { prefix + String(repeating: body, count: count) }

    // MARK: The store

    func testAContextIsKeptPerProjectAndReadBack() {
        let dir = folder.appendingPathComponent("store")
        let store = ContinuityStore(directory: dir)
        XCTAssertNil(store.load("/p/api"))
        store.update("/p/api") { $0.notes["objectives"] = "A retry library." }
        store.update("/p/web") { $0.notes["objectives"] = "A site." }
        let again = ContinuityStore(directory: dir)
        XCTAssertEqual(again.load("/p/api")?.notes["objectives"], "A retry library.")
        XCTAssertEqual(again.load("/p/web")?.notes["objectives"], "A site.")
        XCTAssertEqual(again.context("/p/api").name, "api")
        XCTAssertNil(again.load("/p/other"))
    }

    func testTheFileIsPrivateAndItsNameSaysNothing() throws {
        let dir = folder.appendingPathComponent("store")
        let store = ContinuityStore(directory: dir)
        store.update("/p/secret-client-project") { $0.notes["objectives"] = "x" }
        let files = try FileManager.default.contentsOfDirectory(atPath: dir.path)
        XCTAssertEqual(files.count, 1)
        XCTAssertFalse(files[0].contains("secret"), "the file is not named after the project")
        XCTAssertEqual(files[0], ContinuityStore.fileName(root: "/p/secret-client-project"))
        let attrs = try FileManager.default.attributesOfItem(atPath: dir.appendingPathComponent(files[0]).path)
        XCTAssertEqual((attrs[.posixPermissions] as? NSNumber)?.intValue, 0o600)
        let dirAttrs = try FileManager.default.attributesOfItem(atPath: dir.path)
        XCTAssertEqual((dirAttrs[.posixPermissions] as? NSNumber)?.intValue, 0o700)
    }

    func testAnEmptyContextIsNotWritten() throws {
        let dir = folder.appendingPathComponent("store")
        let store = ContinuityStore(directory: dir)
        store.update("/p/api") { _ in }
        XCTAssertFalse(FileManager.default.fileExists(atPath: dir.appendingPathComponent(ContinuityStore.fileName(root: "/p/api")).path))
        store.update("/p/api") { $0.notes["defects"] = "one" }
        store.update("/p/api") { $0.notes["defects"] = "" }
        XCTAssertFalse(FileManager.default.fileExists(atPath: dir.appendingPathComponent(ContinuityStore.fileName(root: "/p/api")).path),
                       "a context emptied again leaves no file behind")
    }

    func testSwitchedOffNothingIsRecordedButThePersonCanStillEdit() {
        let store = ContinuityStore(directory: nil)
        store.update("/p/api") { $0.enabled = false }
        store.record("/p/api") { $0.sessions.append(.init(key: "k", agent: "grok", agentName: "Grok Build", mode: "unified", agentSession: nil, model: "", effort: "", folder: "/p/api", started: Date())) }
        XCTAssertTrue(store.context("/p/api").sessions.isEmpty, "what Okkutsu notices by itself is dropped")
        store.update("/p/api") { $0.notes["objectives"] = "typed by the person" }
        XCTAssertEqual(store.context("/p/api").notes["objectives"], "typed by the person")
    }

    func testClearForgetsAProjectAndKeepsItsOffSwitch() {
        let dir = folder.appendingPathComponent("store")
        let store = ContinuityStore(directory: dir)
        store.update("/p/api") { $0.notes["objectives"] = "x" }
        store.clear("/p/api")
        XCTAssertNil(ContinuityStore(directory: dir).load("/p/api"))
        store.update("/p/web") { $0.notes["objectives"] = "x"; $0.enabled = false }
        store.clear("/p/web")
        let web = ContinuityStore(directory: dir).load("/p/web")
        XCTAssertEqual(web?.enabled, false, "a project that was switched off stays off")
        XCTAssertEqual(web?.notes.isEmpty, true)
        store.update("/p/api") { $0.notes["objectives"] = "y" }
        store.clearAll()
        XCTAssertNil(ContinuityStore(directory: dir).load("/p/api"))
        XCTAssertNil(ContinuityStore(directory: dir).load("/p/web"))
    }

    func testAContextStaysWithinItsLimits() {
        var c = ProjectContext(root: "/p/api")
        c.notes["objectives"] = String(repeating: "x", count: ProjectContext.maxNote + 50)
        c.notes["made-up"] = "not a part"
        c.tasks = (0..<(ProjectContext.maxTasks + 20)).map { ProjectContext.TaskItem(text: "task \($0)", state: "strange", by: "you") }
        c.tasks.append(ProjectContext.TaskItem(text: "   ", state: "done", by: "you"))
        for i in 0..<(ProjectContext.maxSessions + 5) {
            c.sessions.append(.init(key: "k\(i)", agent: "grok", agentName: "Grok Build", mode: "unified", agentSession: nil, model: "", effort: "", folder: "/p/api", started: Date()))
        }
        for i in 0..<(ProjectContext.maxHandoffs + 5) {
            c.handoffs.append(.init(at: Date(), from: nil, to: "Codex \(i)", provider: "OpenAI", billing: "Subscription", mode: "native", text: "t", outcome: "delivered", check: ""))
        }
        c.tidy()
        XCTAssertEqual(c.notes["objectives"]?.count, ProjectContext.maxNote)
        XCTAssertNil(c.notes["made-up"])
        XCTAssertEqual(c.tasks.count, ProjectContext.maxTasks)
        XCTAssertTrue(c.tasks.allSatisfy { $0.state == "pending" }, "a state that is not one of the three becomes to do")
        XCTAssertEqual(c.sessions.count, ProjectContext.maxSessions)
        XCTAssertEqual(c.sessions.first?.key, "k5", "the oldest go first")
        XCTAssertEqual(c.handoffs.count, ProjectContext.maxHandoffs)
        XCTAssertEqual(c.handoffs.last?.to, "Codex \(ProjectContext.maxHandoffs + 4)")
    }

    func testAnAgentsPlanReplacesItsEarlierPlanAndLeavesThePersonsTasks() {
        var c = ProjectContext(root: "/p/api")
        c.tasks = [.init(text: "mine", state: "current", by: "you")]
        c.setPlan([("Read the code", "completed"), ("Make the change", "in_progress"), ("Run the tests", "pending")], by: "Grok Build")
        XCTAssertEqual(c.tasks.map { "\($0.text):\($0.state):\($0.by)" },
                       ["mine:current:you", "Read the code:done:Grok Build", "Make the change:current:Grok Build", "Run the tests:pending:Grok Build"])
        c.setPlan([("Only this now", "pending")], by: "Grok Build")
        XCTAssertEqual(c.tasks.map(\.text), ["mine", "Only this now"])
    }

    func testTheExportIsADocumentThePersonCanRead() {
        var c = ProjectContext(root: "/Users/someone/code/api")
        c.notes["objectives"] = "A retry library."
        c.tasks = [.init(text: "Add a test", state: "done", by: "you"), .init(text: "Fix the timeout", state: "current", by: "Grok Build")]
        var s = ProjectContext.Session(key: "k", agent: "claude", agentName: "Claude Code", mode: "native", agentSession: "abc-1", model: "opus", effort: "", folder: c.root, started: Date(timeIntervalSince1970: 0))
        s.handedTo = "Grok Build"
        c.sessions = [s]
        c.handoffs = [.init(at: Date(timeIntervalSince1970: 60), from: "Claude Code", to: "Grok Build", provider: "xAI", billing: "Subscription", mode: "unified", text: "the text", outcome: "delivered", check: "Same.")]
        var git = GitState(root: c.root)
        git.branch = "main"
        git.changes = [.init(path: "a.txt", code: " M")]
        let md = c.markdown(git: git, home: "/Users/someone")
        XCTAssertTrue(md.hasPrefix("# api\n"))
        XCTAssertTrue(md.contains("Folder: ~/code/api"), "the home folder is written as ~")
        XCTAssertFalse(md.contains("/Users/someone"))
        XCTAssertTrue(md.contains("Branch: main") && md.contains("Uncommitted changes: 1"))
        XCTAssertTrue(md.contains("## What this project is for\n\nA retry library."))
        XCTAssertTrue(md.contains("- [x] Add a test") && md.contains("- [ ] Fix the timeout (in progress) (from Grok Build)"))
        XCTAssertTrue(md.contains("Claude Code, Native Mode, model opus, its session id abc-1, handed over to Grok Build"))
        XCTAssertTrue(md.contains("Claude Code to Grok Build (xAI, Subscription)") && md.contains("the text"))
    }

    // MARK: Reading git

    func testGitStatusIsReadIntoBranchAndChanges() {
        let records = [
            "# branch.oid 0123456789abcdef0123456789abcdef01234567", "# branch.head feat/x", "# branch.upstream origin/feat/x", "# branch.ab +2 -1",
            "1 .M N... 100644 100644 100644 aaaa bbbb src/a file.swift",
            "1 A. N... 000000 100644 100644 0000 cccc added.txt",
            "2 R. N... 100644 100644 100644 aaaa bbbb R100 new name.txt", "old name.txt",
            "u UU N... 100644 100644 100644 100644 h1 h2 h3 conflict.txt",
            "? notes.txt",
        ]
        let data = Data((records.joined(separator: "\0") + "\0").utf8)
        let s = GitState.parse(status: data, root: "/p/api")
        XCTAssertEqual(s.branch, "feat/x")
        XCTAssertEqual(s.head, "0123456789abcdef0123456789abcdef01234567")
        XCTAssertEqual(s.upstream, "origin/feat/x")
        XCTAssertEqual([s.ahead, s.behind], [2, 1])
        XCTAssertEqual(s.changes, [
            .init(path: "src/a file.swift", code: " M"), .init(path: "added.txt", code: "A "),
            .init(path: "new name.txt", code: "R ", from: "old name.txt"), .init(path: "conflict.txt", code: "UU"), .init(path: "notes.txt", code: "??"),
        ])
        XCTAssertFalse(s.truncated)
    }

    func testANewRepositoryADetachedHeadAndTooManyChanges() {
        let fresh = GitState.parse(status: Data("# branch.oid (initial)\0# branch.head main\0".utf8), root: "/p")
        XCTAssertNil(fresh.head)
        XCTAssertEqual(fresh.branch, "main")
        let detached = GitState.parse(status: Data("# branch.oid abc\0# branch.head (detached)\0".utf8), root: "/p")
        XCTAssertNil(detached.branch)
        XCTAssertEqual(detached.head, "abc")
        let many = Data((0..<10).map { "? f\($0).txt\0" }.joined().utf8)
        let cut = GitState.parse(status: many, root: "/p", limit: 4)
        XCTAssertEqual(cut.changes.count, 4)
        XCTAssertTrue(cut.truncated)
        XCTAssertTrue(GitState.parse(status: Data(), root: "/p").changes.isEmpty)
    }

    func testFingerprintsTellWhichFilesChanged() {
        let a = ["head abc", "branch main", " M src/a file.swift 10 1000", "?? notes.txt 5 2000"]
        XCTAssertEqual(GitState.differences(a, a), [])
        XCTAssertEqual(GitState.differences(a, ["head abc", "branch main", " M src/a file.swift 12 3000", "?? notes.txt 5 2000"]), ["src/a file.swift"])
        XCTAssertEqual(GitState.differences(a, ["head def", "branch other", " M src/a file.swift 10 1000"]), ["the checked out commit", "the branch", "notes.txt"])
        XCTAssertEqual(GitState.differences(a, a + ["?? new.txt 1 1"]), ["new.txt"])
    }

    /// Runs the real git, where there is one, in a repository made for the test.
    func testARealRepositoryIsReadWithoutRunningWhatItNames() throws {
        guard let git = Git.locate(path: ProcessInfo.processInfo.environment["PATH"] ?? "/usr/bin:/bin") else { throw XCTSkip("no git here") }
        let repo = folder.appendingPathComponent("repo").path
        try FileManager.default.createDirectory(atPath: repo + "/sub", withIntermediateDirectories: true)
        func run(_ args: [String], in dir: String? = nil) throws {
            let p = Process()
            p.executableURL = URL(fileURLWithPath: git)
            p.arguments = ["-c", "user.name=Test", "-c", "user.email=none", "-c", "commit.gpgsign=false"] + args
            p.currentDirectoryURL = URL(fileURLWithPath: dir ?? repo)
            p.standardOutput = FileHandle.nullDevice
            p.standardError = FileHandle.nullDevice
            try p.run()
            p.waitUntilExit()
            XCTAssertEqual(p.terminationStatus, 0, "git \(args.joined(separator: " "))")
        }
        XCTAssertNil(Git.state(git: git, folder: repo), "a folder that is not a repository")
        try run(["init", "-q", "-b", "trunk"])
        try "one\n".write(toFile: repo + "/tracked.txt", atomically: true, encoding: .utf8)
        try run(["add", "tracked.txt"])
        try run(["commit", "-q", "-m", "first"])
        try "one\ntwo\n".write(toFile: repo + "/tracked.txt", atomically: true, encoding: .utf8)
        try "new\n".write(toFile: repo + "/sub/new file.txt", atomically: true, encoding: .utf8)

        // A repository can name a program for git to run when it looks at the files. It is not run.
        let marker = folder.appendingPathComponent("ran").path
        let hook = folder.appendingPathComponent("watch.sh").path
        try "#!/bin/sh\ntouch '\(marker)'\n".write(toFile: hook, atomically: true, encoding: .utf8)
        try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: hook)
        try run(["config", "core.fsmonitor", hook])

        let root = (repo as NSString).resolvingSymlinksInPath
        let state = try XCTUnwrap(Git.state(git: git, folder: repo + "/sub"))
        XCTAssertEqual((state.root as NSString).resolvingSymlinksInPath, root, "the top folder is found from a folder inside")
        XCTAssertEqual(state.branch, "trunk")
        XCTAssertEqual(state.head?.count, 40)
        XCTAssertEqual(state.changes.map { "\($0.code)|\($0.path)" }.sorted(), [" M|tracked.txt", "??|sub/"])
        XCTAssertFalse(state.linkedWorktree)
        XCTAssertFalse(FileManager.default.fileExists(atPath: marker), "the program the repository named was not run")
        XCTAssertFalse(FileManager.default.fileExists(atPath: repo + "/.git/index.lock"))

        let before = state.fingerprint()
        XCTAssertEqual(before, try XCTUnwrap(Git.state(git: git, folder: repo)).fingerprint(), "reading twice changes nothing")
        try "one\ntwo\nthree\n".write(toFile: repo + "/tracked.txt", atomically: true, encoding: .utf8)
        let after = try XCTUnwrap(Git.state(git: git, folder: repo)).fingerprint()
        XCTAssertEqual(GitState.differences(before, after), ["tracked.txt"])

        try run(["config", "--unset", "core.fsmonitor"])
        let other = folder.appendingPathComponent("wt").path
        try run(["worktree", "add", "-q", other])
        let linked = try XCTUnwrap(Git.state(git: git, folder: other))
        XCTAssertTrue(linked.linkedWorktree)
        XCTAssertEqual(linked.branch, "wt")
    }

    /// A read gives back what it opened as soon as it ends, not when its time limit runs out.
    func testReadingLeavesNoDescriptorOpen() throws {
        guard let git = Git.locate(path: ProcessInfo.processInfo.environment["PATH"] ?? "/usr/bin:/bin") else { throw XCTSkip("no git here") }
        func open() -> Int { (try? FileManager.default.contentsOfDirectory(atPath: "/dev/fd").count) ?? -1 }
        XCTAssertNotNil(Git.run(git, in: folder.path, ["--version"]), "anything opened once on first use is in the baseline")
        let before = open()
        for _ in 0..<20 { _ = Git.run(git, in: folder.path, ["--version"]) }
        XCTAssertEqual(open(), before, "descriptors left open after 20 reads")
    }

    // MARK: Taking secrets out

    func testThingsShapedLikeSecretsAreTakenOut() {
        var cases: [(String, String)] = []
        func add(_ text: String, _ want: String) { cases.append((text, want)) }
        add("key " + fake("sk-ant-", "a1B2", 8), "key [removed]")
        add("key " + fake("sk-proj-", "a1B2", 8) + " end", "key [removed] end")
        add("use " + fake("xai-", "a1B2", 8), "use [removed]")
        add("push with " + fake("ghp_", "a1B2", 9), "push with [removed]")
        add(fake("github_pat_", "a1B2_", 8), "[removed]")
        add("aws " + fake("AKIA", "ABCDEFGH", 2), "aws [removed]")
        add(fake("AIza", "a", 35), "[removed]")
        add("slack " + fake("xoxb-", "12345-", 4), "slack [removed]")
        add(fake("sk_" + "live_", "a1B2", 6), "[removed]")
        let jwt = [fake("eyJ", "a", 12), fake("eyJ", "b", 12), fake("", "c", 12)].joined(separator: ".")
        add("jwt " + jwt, "jwt [removed]")
        add("Authorization: Bearer " + fake("", "a1B2", 8), "Authorization: Bearer [removed]")
        add("DB_PASSWORD=" + fake("", "hunter2", 2), "DB_PASSWORD=[removed]")
        add("\"api_key\": \"" + fake("", "abcd12", 2) + "\"", "\"api_key\": \"[removed]\"")
        add("client-secret: " + fake("", "s3cr3t", 2), "client-secret: [removed]")
        add("clone https://someone:" + fake("", "pass", 2) + "@example.com/x.git", "clone https://[removed]@example.com/x.git")
        let block = ["-----BEGIN RSA PRIVATE KEY-----", "MIIE", "abc", "-----END RSA PRIVATE KEY-----", "after"].joined(separator: "\n")
        add(block, "[removed]\nafter")
        let address = ["someone", "example.com"].joined(separator: "@")
        add("write to " + address + " today", "write to [address removed] today")
        for (text, want) in cases {
            let r = Redactor.redact(text)
            XCTAssertEqual(r.text, want)
            XCTAssertGreaterThanOrEqual(r.removed, 1, text)
            XCTAssertEqual(Redactor.redact(r.text).text, r.text, "taking out twice changes nothing more")
            XCTAssertEqual(Redactor.count(r.text), 0, "what is left no longer looks like a secret: \(r.text)")
        }
    }

    func testOrdinaryTextIsLeftAlone() {
        let cloneAddress = ["git clone git", "github.com:org/repo.git"].joined(separator: "@")
        let plain: [String] = [
            "Fix the token refresh in auth.ts, then run the tests.",
            "Commit 0123456789abcdef0123456789abcdef01234567 broke the build.",
            "The password field should show an error when it is empty.",
            "tokens: 12000 used of 200000",
            cloneAddress,
            "See https://example.com/docs?page=2 and src/retry.ts:18.",
            "secret = \"\"  # set in the environment",
        ]
        for text in plain {
            let r = Redactor.redact(text)
            XCTAssertEqual(r.text, text)
            XCTAssertEqual(r.removed, 0, text)
        }
    }

    func testTheHomeFolderIsWrittenAsTilde() {
        let r = Redactor.redact("open /Users/someone/code/api/a.txt and /Users/someone\nthen /Users/someone", home: "/Users/someone")
        XCTAssertEqual(r.text, "open ~/code/api/a.txt and ~\nthen ~")
        XCTAssertEqual(r.removed, 0, "a path is not counted as a secret")
        XCTAssertEqual(Redactor.redact("/Users/someonelse/x", home: "/Users/someone").text, "/Users/someonelse/x", "another folder that only starts the same")
    }

    // MARK: A handoff

    private func sampleGit() -> GitState {
        var g = GitState(root: "/Users/someone/code/api")
        g.branch = "fix/retry"
        g.head = "0123456789abcdef0123456789abcdef01234567"
        g.upstream = "origin/fix/retry"
        g.ahead = 1
        g.changes = [.init(path: "src/retry.ts", code: " M"), .init(path: "notes.txt", code: "??"), .init(path: "b.ts", code: "R ", from: "a.ts")]
        return g
    }

    func testAHandoffHoldsWhatIsKnownAndSaysWhereEachPartComesFrom() {
        var c = ProjectContext(root: "/Users/someone/code/api")
        c.notes["objectives"] = "A retry library."
        c.notes["defects"] = "  "
        c.tasks = [.init(text: "Add a test", state: "done", by: "you"), .init(text: "Fix the timeout", state: "current", by: "Grok Build")]
        let source = HandoffDraft.Source(agentName: "Grok Build", mode: "unified", model: "grok-build", hasSessionID: true,
                                         asked: ["first", "second", "third", "Fix the flaky retry test\nand keep the API"], said: "I changed retry.ts.",
                                         files: ["/Users/someone/code/api/src/retry.ts"])
        let d = HandoffDraft.build(context: c, git: sampleGit(), folder: "/Users/someone/code/api/src", source: source,
                                   instructionFiles: ["AGENTS.md", "CLAUDE.md"], home: "/Users/someone")
        XCTAssertEqual(d.sections.map(\.id), ["git", "files", "objectives", "tasks", "session", "next"])
        XCTAssertEqual(d.sections.map(\.kind), ["checked", "checked", "yours", "reported", "reported", "yours"])
        XCTAssertTrue(d.sections.allSatisfy(\.on))
        let git = d.sections[0].text
        XCTAssertTrue(git.contains("Branch: fix/retry") && git.contains("Last commit: 0123456789ab") && git.contains("Follows origin/fix/retry: 1 ahead, 0 behind."))
        XCTAssertTrue(git.contains("You start in the folder src inside the repository."))
        XCTAssertTrue(git.contains("Uncommitted changes (3)") && git.contains("   M src/retry.ts") && git.contains("  ?? notes.txt") && git.contains("  R  b.ts (was a.ts)"))
        XCTAssertEqual(d.sections[1].text, "The top folder holds AGENTS.md and CLAUDE.md. Read them before you start.")
        XCTAssertEqual(d.sections[3].text, "- [x] Add a test\n- [ ] Fix the timeout (in progress) (from Grok Build's plan)")
        let session = d.sections[4].text
        XCTAssertTrue(session.contains("Grok Build worked here before you, in a conversation in Okkutsu, with the model grok-build."))
        XCTAssertTrue(session.contains("Its session is kept"))
        XCTAssertFalse(session.contains("> first"), "only the last three messages")
        XCTAssertTrue(session.contains("> Fix the flaky retry test\n> and keep the API"))
        XCTAssertTrue(session.contains("Files it said it changed: src/retry.ts."), "paths are given from the repository's top folder")
        XCTAssertTrue(session.contains("Its last reply, which nobody has checked:\n> I changed retry.ts."))
        XCTAssertEqual(d.sections[5].text, "Continue the task described above.")
        XCTAssertTrue(d.intro.hasPrefix("You are taking over work in this folder from Grok Build."))
        XCTAssertTrue(d.closing.contains("look at the repository yourself") && d.closing.contains("do not reset, stash or discard"))
        let text = d.composed()
        XCTAssertFalse(text.contains("/Users/someone"), "the person's home folder is not in what is sent")
        XCTAssertTrue(text.hasPrefix(d.intro) && text.hasSuffix(d.closing))
        XCTAssertTrue(text.contains("\n\n## The repository now\nBranch: fix/retry"))
    }

    func testAHandoffWithNothingKeptStillSaysWhatGitSays() {
        let d = HandoffDraft.build(context: nil, git: nil, folder: "/p/x", source: nil, instructionFiles: [], home: "/Users/someone")
        XCTAssertEqual(d.sections.map(\.id), ["git", "next"])
        XCTAssertTrue(d.sections[0].text.contains("not a git repository"))
        XCTAssertTrue(d.sections[1].text.contains("wait for my next message"))
        XCTAssertTrue(d.intro.hasPrefix("Here is the background of the project"))
        var clean = GitState(root: "/p/x")
        clean.head = nil
        let fresh = HandoffDraft.build(context: nil, git: clean, folder: "/p/x", source: HandoffDraft.Source(agentName: "Codex", mode: "native"), instructionFiles: ["AGENTS.md"], home: "")
        XCTAssertTrue(fresh.sections[0].text.contains("There is no commit yet.") && fresh.sections[0].text.contains("There are no uncommitted changes."))
        XCTAssertEqual(fresh.sections[1].text, "The top folder holds AGENTS.md. Read it before you start.")
        XCTAssertTrue(fresh.sections[2].text.hasPrefix("Codex worked here before you, in its own terminal interface."))
        XCTAssertTrue(fresh.sections[3].text.contains("wait for my next message"), "nothing is known of what was asked, so nothing is continued blindly")
    }

    func testAContextThatIsSwitchedOffIsNotOffered() {
        var c = ProjectContext(root: "/p/x")
        c.notes["objectives"] = "kept from before"
        c.enabled = false
        let d = HandoffDraft.build(context: c, git: nil, folder: "/p/x", source: nil, instructionFiles: [], home: "")
        XCTAssertEqual(d.sections.map(\.id), ["git", "next"])
    }

    func testSecretsAreTakenOutOfEveryPartAndCounted() {
        var c = ProjectContext(root: "/p/x")
        c.notes["instructions"] = "Deploy with TOKEN=" + fake("", "abc123", 3)
        c.tasks = [.init(text: "Rotate " + fake("ghp_", "a1B2", 9), state: "pending", by: "you")]
        let source = HandoffDraft.Source(agentName: "Codex", mode: "native", asked: ["use " + fake("sk-ant-", "a1B2", 8)], said: "Set " + fake("xai-", "a1B2", 8))
        let d = HandoffDraft.build(context: c, git: nil, folder: "/p/x", source: source, instructionFiles: [], home: "")
        XCTAssertEqual(d.removed, 4)
        let text = d.composed()
        XCTAssertEqual(Redactor.count(text), 0)
        XCTAssertEqual(text.components(separatedBy: "[removed]").count - 1, 4)
    }

    func testOnlyPartsThatAreOnAreSentAndNoControlCharacters() {
        var d = HandoffDraft(intro: "Intro.", closing: "Closing.", sections: [
            .init(id: "a", title: "First", kind: "yours", text: "one\u{0}two\u{1B}[31m\tthree\nfour"),
            .init(id: "b", title: "Second", kind: "yours", text: "left out", on: false),
            .init(id: "c", title: "Third", kind: "yours", text: "   "),
        ], removed: 0)
        XCTAssertEqual(d.composed(), "Intro.\n\n## First\nonetwo[31m\tthree\nfour\n\nClosing.")
        d.sections[1].on = true
        XCTAssertTrue(d.composed().contains("## Second\nleft out"))
    }

    func testALongListOfChangesIsCut() {
        var g = GitState(root: "/p/x")
        g.branch = "main"
        g.head = "abc"
        g.changes = (0..<55).map { .init(path: "f\($0).txt", code: "??") }
        g.truncated = true
        let d = HandoffDraft.build(context: nil, git: g, folder: "/p/x", source: nil, instructionFiles: [], home: "")
        let text = d.sections[0].text
        XCTAssertTrue(text.contains("Uncommitted changes (55 or more)"))
        XCTAssertTrue(text.contains("f39.txt") && !text.contains("f40.txt") && text.contains("and 15 more"))
    }
}
