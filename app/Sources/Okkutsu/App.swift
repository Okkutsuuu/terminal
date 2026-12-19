import AppKit
import WebKit
import OkkutsuCore

/// Command-line options. Only the self-test uses them.
struct LaunchOptions {
    var selfTest = false
    var results: URL?
    var testMedia: URL?
    var testAgents = false
    var testSites = false
    /// Self-test only: keep the workspaces in this folder, so a second run can check restore.
    var testRestore: URL?
    /// Self-test only: end the interface's process on purpose and check the sessions carry on.
    var testCrash = false
    /// Self-test only: a stand-in agent (Tests/fixtures/fake-acp-agent.mjs) offered as an agent,
    /// so Unified Mode is checked end to end without anyone's account.
    var testFakeAgent: String?
    /// Self-test only: the node program that runs the stand-in agent, when it is not on the
    /// login shell's PATH (a build server's node often is not).
    var testNode: String?
    /// Self-test only: the acceptance run of v0.2 with the real agents signed in on this Mac,
    /// in this throwaway git repository (scripts/acceptance.sh makes it).
    var testAcceptance: URL?
    /// Self-test only: the acceptance run of v0.3 instead, a run of two tasks with the same
    /// real agents, in the same kind of repository (scripts/acceptance.sh run).
    var testAcceptanceRun = false
    var size: NSSize?

    init(_ args: [String]) {
        var i = 1
        while i < args.count {
            switch args[i] {
            case "--selftest": selfTest = true
            case "--results": i += 1; if i < args.count { results = URL(fileURLWithPath: args[i]) }
            case "--test-media": i += 1; if i < args.count { testMedia = URL(fileURLWithPath: args[i]) }
            case "--test-agents": testAgents = true
            case "--test-sites": testSites = true
            case "--test-restore": i += 1; if i < args.count { testRestore = URL(fileURLWithPath: args[i]) }
            case "--test-crash": testCrash = true
            case "--test-fake-agent": i += 1; if i < args.count { testFakeAgent = args[i] }
            case "--test-node": i += 1; if i < args.count { testNode = args[i] }
            case "--test-acceptance": i += 1; if i < args.count { testAcceptance = URL(fileURLWithPath: args[i]) }
            case "--test-acceptance-run": i += 1; if i < args.count { testAcceptance = URL(fileURLWithPath: args[i]); testAcceptanceRun = true }
            case "--size":
                i += 1
                if i < args.count {
                    let p = args[i].split(separator: "x").compactMap { Double($0) }
                    if p.count == 2 { size = NSSize(width: p[0], height: p[1]) }
                }
            default: break
            }
            i += 1
        }
    }
}

final class AppController: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    let options = LaunchOptions(CommandLine.arguments)
    private(set) var config: Config!
    private(set) var settings: SettingsStore!
    private(set) var appState: AppStateStore!
    private(set) var sessions: SessionHost!
    private(set) var catalog = AgentCatalog(specs: [])
    let unified = UnifiedHost()
    private(set) var continuity: ContinuityHost!
    /// Runs of several agents on one project (ORCHESTRATION.md).
    private(set) var orchestration: OrchestrationHost!
    private var agentStatus: [String: AgentStatus] = [:]
    private var unifiedPending: [[String: Any]] = []
    private var unifiedFlushScheduled = false
    private(set) var smartFocus: SmartFocus!
    /// Pictures given to sessions (Okkutsu Vision).
    private(set) var images: ImageHost!
    private var menus: Menus!
    private(set) var window: NSWindow!
    private(set) var web: InterfaceWebView!
    private(set) var stageController: StageController?
    private(set) var stageHost: StageHost?
    /// The last place the interface gave the Stage, put back when another profile takes over.
    private var lastStageLayout: [String: Any]?
    /// A panel or menu is open over the workspace: the docked Stage stays out of sight, also
    /// one that is made while it is open.
    private var stageCovered = false
    /// Counts the Stage's web views. The interface is told, so a still picture of one is never
    /// shown in the place of the next.
    private var stageViews = 0
    private lazy var testStageStore = WKWebsiteDataStore.nonPersistent()
    let floatPanel = FloatingStagePanel()
    private var agents: [String: String] = [:]
    private var pending: [Int: Data] = [:]
    /// Sessions that kept running while the interface started over and that it has not taken up yet.
    private var detached = Set<Int>()
    private var carry: [Int: Data] = [:]
    private var flushScheduled = false
    private var booted = false
    private var workspacesJSON: String?
    private var recovering = false
    /// When the interface's process last died, to notice one that keeps dying.
    private var crashes: [TimeInterval] = []
    private var agentsDetected = false
    private var activity: NSObjectProtocol?
    var selfTest: SelfTest?
    private(set) var rejectedMessages = 0
    private(set) var launchedAt = ProcessInfo.processInfo.systemUptime
    private var interfaceState: [String: Any] = [:]
    private var appearanceObservation: NSKeyValueObservation?
    private var voiceOverObservation: NSKeyValueObservation?

    // MARK: Launch

    func applicationDidFinishLaunching(_ note: Notification) {
        config = Config(resources: Bundle.main.resourceURL ?? URL(fileURLWithPath: "."))
        registerFonts()
        let test = options.selfTest
        settings = SettingsStore(url: test ? nil : Storage.settings)
        appState = AppStateStore(url: test ? options.testRestore?.appendingPathComponent("state.json") : Storage.state)
        appState.pruneMissing { FileManager.default.fileExists(atPath: $0) }
        workspacesJSON = appState.workspaces
        catalog = AgentCatalog(url: config.webRoot.appendingPathComponent("config/agents.json"))
        if test, let script = options.testFakeAgent {
            let state = (options.results ?? URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("okkutsu-selftest")).appendingPathComponent("fake-state").path
            if let fake = SelfTest.fakeAgent(script: script, state: state) { catalog = catalog.adding(fake) }
        }
        sessions = SessionHost(settings: settings, appState: appState, catalog: catalog)
        // A self-test keeps project context in memory only, never in the person's own files.
        continuity = ContinuityHost(store: ContinuityStore(directory: test ? nil : Storage.continuity), settings: settings)
        continuity.exportFolder = test ? options.results : nil
        // A self-test keeps its runs in memory, and makes its working copies in a folder of its own.
        // The acceptance run makes them beside its throwaway repository and not under this one:
        // a real agent reads the instruction files of the folders above the one it works in.
        let scratch = options.testAcceptance?.deletingLastPathComponent() ?? options.results
            ?? URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("okkutsu-selftest")
        let copies = test ? scratch.appendingPathComponent("worktrees", isDirectory: true) : Storage.worktrees
        orchestration = OrchestrationHost(store: OrchestrationStore(directory: test ? nil : Storage.orchestration, copies: copies), continuity: continuity, base: copies)
        orchestration.push = { [weak self] event in self?.js("okk.orch(e)", ["e": event]) }
        orchestration.allowedAgents = { [weak self] in self?.settings["orchestration.allowed"] as? [String] ?? [] }
        orchestration.sessionAlive = { [weak self] id in
            guard let self else { return false }
            return self.sessions.entries[id] != nil || self.unified.entries[id] != nil
        }
        // A run's tests: the person's own line, in a terminal of its own that ends with it.
        orchestration.runCommand = { [weak self] command, folder, cols, rows in
            guard let self, let r = try? self.sessions.spawn(cwd: folder, cols: cols, rows: rows, agent: nil, command: command, stay: false) else { return nil }
            return (r.id, r.shell)
        }
        images = ImageHost(script: config.webRoot.appendingPathComponent("js/imagework.js"),
                           base: FileManager.default.temporaryDirectory.appendingPathComponent("okkutsu-images", isDirectory: true))
        images.taker = { [weak self] id in self?.pictureTaker(id) }
        images.takeDrop = { [weak self] in self?.web.takeDrop() }
        smartFocus = SmartFocus(settings: settings) { [weak self] in self?.stageController }
        smartFocus.nameOf = { [weak self] id in self?.sessionName(id) ?? "A session" }
        smartFocus.onChange = { [weak self] in self?.pushStage() }
        smartFocus.onOpenSession = { [weak self] id in self?.js("okk.command(id, args)", ["id": "session.focus", "args": ["id": id]]) }
        smartFocus.setUp()
        wireSessions()
        // Stores of removed profiles that could not be taken away then: tried once more.
        if !test { for id in appState.staleStores { removeStageStore(id, tries: 1) { _ in } } }

        menus = Menus(config: config, settings: settings)
        menus.run = { [weak self] id in self?.command(id) }
        menus.edit = { [weak self] op in self?.editFromMenu(op) }
        menus.titleFor = { [weak self] id in self?.menuTitle(id) }
        menus.enabled = { [weak self] id in self?.menuEnabled(id) ?? true }
        menus.install()

        settings.onChange = { [weak self] key in self?.settingChanged(key) }
        buildWindow()
        continuity.window = window
        images.window = window
        applyAppearanceSetting()
        if test {
            // The self-test drives the app without anyone at the keyboard: keep it from being napped.
            activity = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .latencyCritical], reason: "self-test")
            selfTest = SelfTest(app: self)
        }
        appearanceObservation = NSApp.observe(\.effectiveAppearance) { [weak self] _, _ in
            DispatchQueue.main.async { self?.appearanceChanged() }
        }
        // The terminal keeps a text copy of the screen for VoiceOver only while VoiceOver is on.
        voiceOverObservation = NSWorkspace.shared.observe(\.isVoiceOverEnabled) { [weak self] _, _ in
            DispatchQueue.main.async { self?.a11yChanged() }
        }
        detectAgents()
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(a11yChanged),
                                                          name: NSWorkspace.accessibilityDisplayOptionsDidChangeNotification, object: nil)
        // Low Power Mode: the Launchpad's orbit keeps to its calm pace (DESIGN.md 12). The system
        // says so from a thread of its own.
        _ = NotificationCenter.default.addObserver(forName: .NSProcessInfoPowerStateDidChange, object: nil, queue: nil) { [weak self] _ in
            DispatchQueue.main.async { self?.a11yChanged() }
        }
        NSApp.activate(ignoringOtherApps: true)
    }

    private func registerFonts() {
        let dir = config.webRoot.appendingPathComponent("fonts")
        for name in ["Geist-Regular.ttf", "Geist-Medium.ttf"] {
            CTFontManagerRegisterFontsForURL(dir.appendingPathComponent(name) as CFURL, .process, nil)
        }
    }

    private func buildWindow() {
        let rect = NSRect(origin: .zero, size: options.size ?? NSSize(width: 1280, height: 800))
        let style: NSWindow.StyleMask = [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView]
        // A self-test with a set size keeps it on a smaller screen (a CI Mac's is 1024 points
        // wide), so the same layout is checked everywhere.
        let w: NSWindow = options.selfTest && options.size != nil
            ? UnconstrainedWindow(contentRect: rect, styleMask: style, backing: .buffered, defer: false)
            : NSWindow(contentRect: rect, styleMask: style, backing: .buffered, defer: false)
        w.title = config.appName
        w.titleVisibility = .hidden
        w.titlebarAppearsTransparent = true
        // An empty unified toolbar gives the 52 point title bar the design's top bar sits in.
        let tb = NSToolbar(identifier: "okkutsu.bar")
        tb.showsBaselineSeparator = false
        w.toolbar = tb
        w.toolbarStyle = .unified
        w.minSize = NSSize(width: 900, height: 560)
        w.isReleasedWhenClosed = false
        w.delegate = self
        w.tabbingMode = .disallowed
        if !options.selfTest { w.setFrameAutosaveName("OkkutsuMain") }
        if options.size != nil || !w.setFrameUsingName("OkkutsuMain") { w.center() }

        let wc = WKWebViewConfiguration()
        wc.setURLSchemeHandler(InterfaceSchemeHandler(root: config.webRoot), forURLScheme: InterfaceSchemeHandler.scheme)
        wc.websiteDataStore = .nonPersistent()
        let ucc = WKUserContentController()
        ucc.addScriptMessageHandler(self, contentWorld: .page, name: "okkutsu")
        if options.selfTest {
            // The self-test reports interface errors, including ones that stop the page loading.
            ucc.addUserScript(WKUserScript(source: SelfTest.errorScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        wc.userContentController = ucc
        // Keep the interface running when the window is hidden or covered. With WebKit's default
        // throttling, 2.2 MB of output took 47 s to reach the screen (DECISIONS.md, D-008).
        wc.preferences.inactiveSchedulingPolicy = .none
        wc.preferences.isTextInteractionEnabled = true
        let v = InterfaceWebView(frame: w.contentView!.bounds, configuration: wc)
        v.autoresizingMask = [.width, .height]
        v.navigationDelegate = self
        v.underPageBackgroundColor = .clear
        if options.selfTest { v.isInspectable = true }
        #if DEBUG
        v.isInspectable = true
        #endif
        w.contentView!.addSubview(v)
        web = v
        window = w
        v.load(URLRequest(url: URL(string: "okkutsu://app/index.html")!))
        w.makeKeyAndOrderFront(nil)
        w.makeFirstResponder(v)
    }

    // The interface never navigates away from its own bundle.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let u = action.request.url
        decisionHandler(u?.scheme == InterfaceSchemeHandler.scheme && u?.host == InterfaceSchemeHandler.host ? .allow : .cancel)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        // The interface's process died, and the drawing of every terminal with it. The sessions
        // themselves live in this process and carry on: the interface reloads and takes each one
        // up again from its recent output (ARCHITECTURE.md, "When the interface's process dies").
        booted = false
        workspacesJSON = enrichedWorkspaces()
        recovering = true
        // Output not yet handed over is part of what each session replays.
        pending.removeAll()
        carry.removeAll()
        unifiedPending.removeAll()
        detached = Set(sessions.entries.keys)
        let now = ProcessInfo.processInfo.systemUptime
        crashes = crashes.filter { now - $0 < 60 } + [now]
        if crashes.count >= 4 && !options.selfTest {
            // It keeps dying. The sessions are still running: the person decides what happens next.
            let a = NSAlert()
            a.messageText = "The \(config.appName) window keeps failing to draw."
            a.informativeText = "Your sessions are still running. Try again, or quit. Quitting ends them."
            a.addButton(withTitle: "Try Again")
            a.addButton(withTitle: "Quit")
            if a.runModal() != .alertFirstButtonReturn { NSApp.terminate(nil); return }
            crashes.removeAll()
        }
        webView.reload()
    }

    /// Finds the agents on the person's PATH, then asks each one found about itself: its
    /// version, whether it is signed in and how that is billed, and its models (`AgentProbe`).
    /// Only the agents' own commands are run; none of their files are read.
    private func detectAgents() {
        let shell = ShellEnvironment.loginShell()
        let catalog = self.catalog
        let testNode = options.selfTest ? options.testNode : nil
        DispatchQueue.global(qos: .userInitiated).async {
            let path = AgentCatalog.loginPath(shell: shell) ?? ProcessInfo.processInfo.environment["PATH"] ?? ""
            var detected = catalog.detect(path: path)
            if let testNode, catalog.spec("fake") != nil, FileManager.default.isExecutableFile(atPath: testNode) { detected["fake"] = testNode }
            let found = detected
            DispatchQueue.main.async {
                if !path.isEmpty { self.continuity.searchPath = path; self.orchestration.searchPath = path }
                self.agents = found
                self.agentsDetected = true
                self.sessions.agentPaths = found
                self.agentStatus = self.agentStatus.filter { found[$0.key] != nil }
                self.pushAgents()
            }
            for spec in catalog.specs where found[spec.id] != nil {
                DispatchQueue.global(qos: .utility).async {
                    var status = AgentProbe.run(spec: spec, shell: shell)
                    if status.path == nil { status.path = found[spec.id] }
                    DispatchQueue.main.async {
                        self.agentStatus[spec.id] = status
                        self.pushAgents()
                    }
                }
            }
        }
    }

    private func pushAgents() { js("okk.agents(list, all)", ["list": agentList(), "all": agentAll()]) }

    /// The agents found on this Mac, for the Launchpad and the menus.
    private func agentList() -> [[String: Any]] {
        catalog.specs.compactMap { spec in
            guard let path = agents[spec.id], agentStatus[spec.id]?.genuine != false else { return nil }
            return ["id": spec.id, "name": spec.name, "path": path, "canResume": spec.canResume]
        }
    }

    /// Every agent Okkutsu knows, with what this Mac's copy says about itself, for the Switch.
    private func agentAll() -> [[String: Any]] {
        catalog.specs.map { spec in
            let st = agentStatus[spec.id]
            let found = agents[spec.id] != nil
            var out: [String: Any] = [
                "id": spec.id, "name": spec.name, "vendor": spec.vendor, "installed": found && st?.genuine != false,
                "impostor": found && st?.genuine == false, "probed": st != nil || !found,
                "version": st?.version ?? "", "checkedWith": spec.checkedWith,
                "billing": st?.billing.rawValue ?? "unknown", "account": st?.account ?? "", "env": st?.env ?? [],
                // The agent's own list where it gave one; the catalog's otherwise.
                "models": ((st?.models.isEmpty ?? true) ? spec.models.list : st?.models ?? []).map { m -> [String: Any] in
                    var o: [String: Any] = ["id": m.id, "name": m.name]
                    if let e = m.efforts { o["efforts"] = e }
                    if m.isDefault == true { o["isDefault"] = true }
                    return o
                },
                "modelsFromAgent": st?.modelsFromAgent ?? false, "modelsNote": spec.models.note, "efforts": spec.efforts,
                "canResume": spec.canResume, "unified": spec.unified != nil, "unifiedWhy": spec.unifiedWhy,
                "capabilities": spec.capabilities, "canSignIn": spec.signIn != nil,
                "native": ["model": spec.native.model != nil, "effort": spec.native.effort != nil,
                           "prompt": spec.native.prompt == true && ShellEnvironment.takesFirstMessage(shell: sessions.shell()),
                           "session": spec.native.sessionID != nil && spec.native.resumeSession != nil],
            ]
            if let signedIn = st?.signedIn { out["signedIn"] = signedIn }
            return out
        }
    }

    // MARK: Sessions → interface

    private func wireSessions() {
        sessions.onOutput = { [weak self] id, data in self?.enqueue(id, data) }
        sessions.onExit = { [weak self] id, code in
            guard let self else { return }
            self.flush()
            self.carry[id] = nil
            self.detached.remove(id)
            self.smartFocus.sessionClosed(id)
            self.continuity.sessionEnded(id)
            self.images.sessionEnded(id)
            self.js("okk.exit(id, code)", ["id": id, "code": Int(code)])
            self.orchestration.sessionEnded(id, code: code)
        }
        sessions.onPresence = { [weak self] id, before, after in
            guard let self else { return }
            self.js("okk.presence(id, p)", ["id": id, "p": Self.encode(after, agentName: self.agentName(after.agent))])
            self.smartFocus.presenceChanged(id: id, before: before, after: after)
        }
        sessions.onProgram = { [weak self] id, name in self?.js("okk.program(id, name)", ["id": id, "name": name.map { $0 as Any } ?? NSNull()]) }
        sessions.onBell = { [weak self] _ in if self?.settings.string("terminal.bell") == "sound" { NSSound.beep() } }
        unified.onPresence = sessions.onPresence
        unified.executable = { [weak self] agent in self?.agents[agent] }
        unified.onEvent = { [weak self] id, event, seq in self?.enqueueUnified(id, event, seq) }
        unified.onSessionID = { [weak self] id, sid in
            self?.continuity.sessionID(id, sid)
            self?.js("okk.agentSession(id, sid)", ["id": id, "sid": sid])
        }
        unified.onTurn = { [weak self] id, turn in
            guard let self, let e = self.unified.entries[id] else { return }
            self.continuity.turn(id, agentName: e.name, turn)
        }
        continuity.sessionFolder = { [weak self] id in
            guard let self else { return nil }
            if let e = self.unified.entries[id] { return e.launch.directory }
            if let e = self.sessions.entries[id] { return e.pty.currentDirectory ?? e.startedIn }
            return nil
        }
        continuity.sessionState = { [weak self] id in self?.agentState(id) ?? "none" }
    }

    /// What an agent session is doing, as far as it says: "working", "needs" (it waits for the
    /// person), "resting", or "unknown" for a program that does not report.
    private func agentState(_ id: Int) -> String {
        if let e = unified.entries[id] {
            guard let s = e.session else { return "resting" }
            if s.waitingForAnswer { return "needs" }
            return s.phase == .working || s.phase == .starting ? "working" : "resting"
        }
        guard let e = sessions.entries[id] else { return "none" }
        if e.pty.foregroundIsShell { return "resting" }
        let p = e.machine.presence
        guard p.reporting else { return "unknown" }
        switch p.state {
        case .working: return "working"
        case .needs: return "needs"
        default: return "resting"
        }
    }

    /// Changes to Unified conversations go to the interface once per turn of the run loop: a
    /// reply that streams in many small pieces is one call, not hundreds.
    private func enqueueUnified(_ id: Int, _ event: [String: Any], _ seq: Int) {
        guard booted else { return }    // an interface that starts over asks for the whole conversation
        unifiedPending.append(["id": id, "seq": seq, "e": event])
        if !unifiedFlushScheduled {
            unifiedFlushScheduled = true
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                self.unifiedFlushScheduled = false
                let batch = self.unifiedPending
                self.unifiedPending.removeAll()
                if !batch.isEmpty { self.js("okk.unified(list)", ["list": batch]) }
            }
        }
    }

    static func encode(_ p: Presence, agentName: String?) -> [String: Any] {
        ["state": p.state.rawValue, "notice": p.notice, "reason": p.reason ?? "", "cause": p.cause?.rawValue ?? "",
         "agent": agentName ?? "", "reporting": p.reporting]
    }

    private func agentName(_ statusApp: String?) -> String? {
        guard let a = statusApp else { return nil }
        return catalog.spec(statusApp: a)?.name ?? a
    }

    /// What the tab says, for notices and notifications.
    func sessionName(_ id: Int) -> String {
        if let names = interfaceState["names"] as? [String: String], let n = names[String(id)] { return n }
        if let e = sessions.entries[id], let a = e.reportingAgent ?? e.launchedAgent, let spec = catalog.spec(a) { return spec.name }
        if let e = unified.entries[id] { return e.name }
        return "A session"
    }

    private func enqueue(_ id: Int, _ data: Data) {
        // Output for a session the interface has not taken up again yet is in that session's replay.
        if detached.contains(id) { return }
        pending[id, default: Data()].append(data)
        if !flushScheduled {
            flushScheduled = true
            // Next turn of the run loop: whatever arrived meanwhile goes in the same call. No fixed
            // delay (D-009).
            DispatchQueue.main.async { [weak self] in self?.flush() }
        }
    }

    private func flush() {
        flushScheduled = false
        guard booted else { return }
        let batch = pending
        pending.removeAll()
        var texts = [String: String](), binary = [String: String](), counts = [String: Int]()
        for (id, chunk) in batch where !chunk.isEmpty {
            // The interface says when it has drawn these bytes (the "ack" message), and the
            // session is read no faster than that.
            counts[String(id)] = chunk.count
            handOver(id, chunk, &texts, &binary)
        }
        if !counts.isEmpty { js("okk.output(t, b, n)", ["t": texts, "b": binary, "n": counts]) }
    }

    /// Hand text over as text: no base64 on either side. A character split across reads waits
    /// for its remaining bytes.
    private func handOver(_ id: Int, _ chunk: Data, _ texts: inout [String: String], _ binary: inout [String: String]) {
        var data = (carry[id] ?? Data()) + chunk
        carry[id] = nil
        let cut = Self.utf8Boundary(data)
        if cut < data.count { carry[id] = data.subdata(in: cut..<data.count); data = data.subdata(in: 0..<cut) }
        if data.isEmpty { return }
        if let s = String(data: data, encoding: .utf8) { texts[String(id)] = s } else { binary[String(id)] = data.base64EncodedString() }
    }

    /// The interface started over and is taking a running session up again: it gets the session's
    /// recent output, and from here on its new output.
    private func attach(_ id: Int) -> [String: Any] {
        detached.remove(id)
        pending[id] = nil
        carry[id] = nil
        // An interface that died twice in half a minute gets no replay: the replay may be why.
        let now = ProcessInfo.processInfo.systemUptime
        guard crashes.filter({ now - $0 < 30 }).count < 2, let data = sessions.replay(id) else { return [:] }
        var texts = [String: String](), binary = [String: String]()
        handOver(id, data, &texts, &binary)
        if let t = texts[String(id)] { return ["text": t] }
        if let b = binary[String(id)] { return ["binary": b] }
        return [:]
    }

    /// Length of the longest prefix that does not end inside a UTF-8 sequence.
    static func utf8Boundary(_ d: Data) -> Int {
        let n = d.count
        var i = n - 1, back = 0
        while i >= 0 && back < 4 {
            let b = d[d.startIndex + i]
            if b & 0xC0 != 0x80 {  // a lead byte or ASCII
                let need = b < 0x80 ? 1 : b >> 5 == 0b110 ? 2 : b >> 4 == 0b1110 ? 3 : b >> 3 == 0b11110 ? 4 : 1
                return back + 1 >= need ? n : i
            }
            i -= 1; back += 1
        }
        return n
    }

    func js(_ code: String, _ args: [String: Any] = [:]) {
        guard booted else { return }
        web.callAsyncJavaScript(code, arguments: args, in: nil, in: .page) { _ in }
    }

    // MARK: Messages from the interface

    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        // Only the interface's own top-level document may talk to the host.
        guard message.frameInfo.isMainFrame, message.webView === web,
              message.frameInfo.securityOrigin.protocol == InterfaceSchemeHandler.scheme,
              message.frameInfo.securityOrigin.host == InterfaceSchemeHandler.host,
              let body = message.body as? [String: Any], let type = body["type"] as? String else {
            rejectedMessages += 1
            replyHandler(nil, "rejected"); return
        }
        handle(type, body, replyHandler)
    }

    private func handle(_ type: String, _ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        let id = b["id"] as? Int ?? -1
        switch type {
        case "boot":
            booted = true
            reply(bootInfo(), nil)
            selfTest?.interfaceBooted()
        case "spawn":
            spawn(b, reply)
        case "agent.signIn":
            // The agent's own sign-in command, started in a terminal for the person to complete.
            guard let agent = b["agent"] as? String, let spec = catalog.spec(agent), let words = spec.signIn, let exe = agents[agent] else {
                reply(nil, "That agent was not found on this Mac."); return
            }
            do {
                let r = try sessions.spawn(cwd: b["cwd"] as? String, cols: b["cols"] as? Int ?? 80, rows: b["rows"] as? Int ?? 24, agent: nil,
                                           command: AgentCatalog.command(executable: exe, arguments: words, shell: sessions.shell()))
                reply(["id": r.id, "shell": r.shell], nil)
            } catch { reply(nil, "The session could not start.") }
        case "agents.status":
            reply(["list": agentList(), "all": agentAll()], nil)
        case "switch.favorite":
            if let key = b["key"] as? String, key.split(separator: "/", maxSplits: 1).first.map({ catalog.spec(String($0)) != nil }) == true {
                appState.setFavorite(key, on: b["on"] as? Bool ?? false)
            }
            reply(["switch": switchInfo()], nil)
        case "switch.used":
            if let agent = b["agent"] as? String, catalog.spec(agent) != nil, let mode = b["mode"] as? String, mode == "native" || mode == "unified" {
                appState.used(.init(agent: agent, mode: mode, model: Self.choiceWord(b["model"]) ?? "", effort: Self.choiceWord(b["effort"]) ?? ""))
            }
            reply(["switch": switchInfo()], nil)
        case "unified.open":
            // A conversation brought back at launch is opened asleep, before the agents have been
            // looked for: its agent's program is asked for when the person starts it.
            let asleep = b["asleep"] as? Bool ?? false
            guard let agent = b["agent"] as? String, let spec = catalog.spec(agent), spec.unified != nil, asleep || agents[agent] != nil else {
                reply(nil, "That agent cannot be used in Unified Mode on this Mac."); return
            }
            let dir = SessionHost.folder(b["cwd"] as? String)
            let new = sessions.newID()
            unified.open(id: new, spec: spec, shell: sessions.shell(), directory: dir, clientVersion: config.version,
                         model: Self.choiceWord(b["model"]), effort: Self.choiceWord(b["effort"]),
                         resume: (b["resume"] as? String).flatMap { AgentCatalog.validSessionID($0) ? $0 : nil },
                         speaking: sessions.speaking(), asleep: asleep)
            if b["project"] as? Bool == true { appState.opened(dir) }
            continuity.sessionStarted(id: new, agent: agent, agentName: spec.name, mode: "unified", agentSession: unified.entries[new]?.agentSession,
                                      model: Self.choiceWord(b["model"]) ?? "", effort: Self.choiceWord(b["effort"]) ?? "", folder: dir)
            reply(["id": new, "shell": spec.name, "cwd": dir], nil)
        case "unified.start":
            unified.start(id)
            reply(nil, nil)
        case "unified.snapshot":
            reply(unified.snapshot(id), nil)
        case "unified.prompt":
            if let token = b["handoff"] as? String {
                // A handoff is named by its token: the text is the one the person approved, as
                // this process kept it, for the agent it was prepared for. The answer comes
                // when the agent has taken the message or refused it, not when it was written.
                // A run's brief goes the same way, and only to a conversation that was opened
                // in its task's folder, while the run's limits allow another start.
                if let no = orchestration.refusal(token) { reply(["ok": false, "sent": false, "why": no], nil); return }
                guard let entry = unified.entries[id], orchestration.folder(of: token).map({ $0 == entry.launch.directory }) != false,
                      let text = continuity.take(token, agent: entry.agent) else {
                    reply(["ok": false, "sent": false], nil); return
                }
                let sent = unified.prompt(id, text: text, images: []) { taken, signIn in reply(["ok": taken, "sent": true, "signIn": signIn], nil) }
                // A handoff is not something the person "asked": it is not kept as that.
                if sent {
                    continuity.handoffComes(id, text)
                    orchestration.started(token, session: id)
                } else { reply(["ok": false, "sent": false], nil) }
                return
            }
            let text = String((b["text"] as? String ?? "").prefix(1 << 20))
            // Pictures are named by the ids the host gave them: each must be waiting for this
            // very conversation. Once handed to the agent they are no longer held here.
            let named = b["images"] as? [String] ?? []
            guard let pictures = images.take(named, for: id) else { reply(["ok": false], nil); return }
            let sent = unified.prompt(id, text: text, images: pictures)
            if sent { images.sent(named) }
            reply(["ok": sent], nil)
        case "unified.cancel":
            unified.cancel(id)
            reply(nil, nil)
        case "unified.answer":
            // Only ever the person's own click or key on one of the agent's offered answers.
            if let item = b["item"] as? String, let option = b["option"] as? String { unified.answer(id, item: item, option: option) }
            reply(nil, nil)
        case "unified.option":
            if let option = b["option"] as? String, let value = b["value"] { unified.setOption(id, option: option, value: value) }
            reply(nil, nil)
        case "unified.signIn":
            if let method = b["method"] as? String { unified.signIn(id, method: method) }
            reply(nil, nil)
        case "input":
            if let s = b["data"] as? String {
                // Binary input (old mouse reports) arrives one byte per character.
                let bytes = b["binary"] as? Bool == true ? Data(s.unicodeScalars.map { UInt8(truncatingIfNeeded: $0.value) }) : Data(s.utf8)
                sessions.write(id, bytes, typed: false)
            }
            reply(nil, nil)
        case "ack":
            sessions.consumed(id, b["n"] as? Int ?? 0)
            reply(nil, nil)
        case "attach":
            reply(attach(id), nil)
        case "touch":
            sessions.touch(id)
            unified.touch(id)
            reply(nil, nil)
        case "resize":
            sessions.resize(id, cols: b["cols"] as? Int ?? 80, rows: b["rows"] as? Int ?? 24)
            reply(nil, nil)
        case "info":
            reply(unified.info(id) ?? sessions.info(id), nil)
        case "close":
            if unified.entries[id] != nil {
                unified.close(id)
                smartFocus.sessionClosed(id)
                continuity.sessionEnded(id)
                images.sessionEnded(id)
                js("okk.exit(id, code)", ["id": id, "code": 0])
                orchestration.sessionEnded(id, code: 0)
            } else {
                sessions.close(id)
            }
            reply(nil, nil)
        case "focus":
            sessions.setFocus(window.isKeyWindow ? b["id"] as? Int : nil)
            unified.setFocus(window.isKeyWindow ? b["id"] as? Int : nil)
            reply(nil, nil)
        case "ui-state":
            // Names on the tabs and what the window holds, for notices and the menus.
            interfaceState = b
            reply(nil, nil)
        case "settings.set":
            guard let key = b["key"] as? String, let value = b["value"] else { reply(nil, "bad"); return }
            reply(["ok": settings.set(key, value), "settings": settings.all], nil)
            // What an agent can be started with depends on the shell it is started through.
            if key == "general.shell" { pushAgents() }
        case "settings.reset":
            if let key = b["key"] as? String { settings.reset(key) }
            reply(["settings": settings.all], nil)
            if b["key"] as? String == "general.shell" { pushAgents() }
        case "workspaces":
            workspacesJSON = b["json"] as? String
            reply(nil, nil)
        case "project.choose":
            chooseFolder { path in reply(["path": path.map { $0 as Any } ?? NSNull()], nil) }
        case "files.choose":
            chooseFiles { paths in reply(["paths": paths], nil) }
        case "project.opened":
            if let p = b["path"] as? String { appState.opened(p) }
            reply(["recents": recents()], nil)
        case "history":
            reply(["recents": recents(), "resumables": resumables()], nil)
        case "history.forget":
            appState.forgetHistory()
            reply(["recents": [], "resumables": [], "switch": switchInfo()], nil)
        case "resumable.forget":
            if let a = b["agent"] as? String, let p = b["path"] as? String { appState.forgetResumable(agent: a, path: p) }
            reply(nil, nil)
        case "stage.layout":
            stageLayout(b)
            reply(nil, nil)
        case "stage.load":
            stageLoad(b)
            reply(nil, nil)
        case "stage.cmd":
            stageCommand(b["cmd"] as? String ?? "")
            reply(nil, nil)
        case "stage.cover":
            let on = b["on"] as? Bool ?? false
            stageCovered = on
            Task { @MainActor in
                let host = self.stageHost
                let shot = await host?.cover(on)
                // A picture of a web view that was let go meanwhile is not shown for the next one.
                reply(["snapshot": (host === self.stageHost ? shot : nil).map { $0 as Any } ?? NSNull()], nil)
            }
        case "bar":
            if let rects = b["rects"] as? [[Double]] {
                web.barControls = rects.filter { $0.count == 4 }.map { CGRect(x: $0[0], y: $0[1], width: $0[2], height: $0[3]) }
            }
            reply(nil, nil)
        case "openURL":
            if let s = b["url"] as? String, let u = URL(string: s), ["https", "http", "mailto"].contains(u.scheme?.lowercased() ?? "") {
                NSWorkspace.shared.open(u)
            }
            reply(nil, nil)
        case "reveal":
            if let p = b["path"] as? String { NSWorkspace.shared.selectFile(nil, inFileViewerRootedAtPath: p) }
            reply(nil, nil)
        case "notifications.authorize":
            smartFocus.requestAuthorization { granted in reply(["granted": granted], nil) }
        case "stage.clearData":
            // Signs the Stage out of every site, in every profile: all cookies and storage.
            // Stores of removed profiles that are still on this Mac go too.
            clearStageData(of: appState.stageProfiles.map(\.id)) { [weak self] in
                guard let self else { reply(nil, nil); return }
                self.removeLeftStores { reply(nil, nil) }
            }
        case "agents.refresh":
            detectAgents()
            reply(nil, nil)
        case "confirm-quit":
            NSApp.terminate(nil)
            reply(nil, nil)
        case "beep":
            NSSound.beep()
            reply(nil, nil)
        default:
            if type.hasPrefix("stage.profile") { stageProfileMessage(type, b, reply) }
            else if type.hasPrefix("continuity.") || type.hasPrefix("handoff.") { continuity.message(type, b, reply) }
            else if type.hasPrefix("orch.") { orchestration.message(type, b, reply) }
            else if type.hasPrefix("images.") { images.message(type, b, reply) }
            else if type.hasPrefix("test."), let selfTest { selfTest.message(type, b, reply) } else { reply(nil, "unknown") }
        }
    }

    /// Who a session is when it is given a picture: a conversation whose agent takes images, one
    /// whose agent does not, or a terminal. Nil for a session that cannot be given one now.
    private func pictureTaker(_ id: Int) -> ImageHost.Taker? {
        if let e = unified.entries[id] {
            guard let s = e.session, s.phase == .ready || s.phase == .working else { return nil }
            return s.acceptsImages ? .message : .plain(e.name)
        }
        return sessions.entries[id] != nil ? .terminal : nil
    }

    /// A model or reasoning level as chosen in the Switch: a short plain word, or nothing.
    static func choiceWord(_ v: Any?) -> String? {
        guard let s = v as? String, AgentCatalog.validModel(s) else { return nil }
        return s
    }

    /// Starts a terminal session: a shell, or an agent's own terminal interface (Native Mode)
    /// with the model, reasoning level, resume and first message the person chose.
    private func spawn(_ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        let agent = b["agent"] as? String
        var choice = AgentChoice(model: Self.choiceWord(b["model"]), effort: Self.choiceWord(b["effort"]))
        var cwd = b["cwd"] as? String
        var brief: String?
        if let agent, let spec = catalog.spec(agent) {
            if let sid = b["resumeSession"] as? String, AgentCatalog.validSessionID(sid), spec.native.resumeSession != nil {
                choice.resume = .session(sid)
            } else if b["resume"] as? Bool == true {
                choice.resume = .last
            } else if spec.native.sessionID != nil, spec.native.resumeSession != nil {
                // The agent is given an id for its new session, so the session can be returned to.
                choice.sessionID = UUID().uuidString.lowercased()
            }
            // A first message is a handoff the person approved, named by its token so the text
            // is the one they read, or what the person typed in the Launchpad's composer
            // (`ask`, D-055). The second gives the interface nothing it did not have: it is
            // the person's keyboard, and what it can start an agent with here it could as
            // well type into that agent's terminal a moment later.
            if let token = b["handoff"] as? String {
                // A run's brief is such a handoff. The run's limits may refuse it, and its agent
                // starts in its task's folder, whatever folder the interface names: a folder
                // that is no longer there refuses the start (`refusal`), so it is never the
                // person's home folder instead.
                if let no = orchestration.refusal(token) { reply(nil, no); return }
                if let folder = orchestration.folder(of: token) { cwd = folder; brief = token }
                guard let text = continuity.take(token, agent: agent) else { reply(nil, "This handoff is no longer open."); return }
                choice.prompt = text
            } else if let typed = b["ask"] as? String {
                choice.prompt = AgentCatalog.typedFirstMessage(typed)
            }
        }
        do {
            let r = try sessions.spawn(cwd: cwd, cols: b["cols"] as? Int ?? 80, rows: b["rows"] as? Int ?? 24,
                                       agent: agent, choice: choice)
            if let brief { orchestration.started(brief, session: r.id) }
            if let cwd = b["cwd"] as? String, b["project"] as? Bool == true { appState.opened(cwd) }
            var out: [String: Any] = ["id": r.id, "shell": r.shell, "dropped": r.dropped]
            let e = sessions.entries[r.id]
            if let sid = e?.agentSession { out["agentSession"] = sid }
            if let dir = e?.startedIn { out["cwd"] = dir }
            if let agent, let spec = catalog.spec(agent), let e {
                continuity.sessionStarted(id: r.id, agent: agent, agentName: spec.name, mode: "native", agentSession: e.agentSession,
                                          model: choice.model ?? "", effort: choice.effort ?? "", folder: e.startedIn)
            }
            reply(out, nil)
        } catch SessionHost.SpawnError.noAgent {
            reply(nil, "That agent was not found on this Mac.")
        } catch {
            reply(nil, "The session could not start.")
        }
    }

    /// What the Switch remembers: favourite models and recent choices.
    private func switchInfo() -> [String: Any] {
        ["favorites": appState.favorites,
         "recents": appState.choices.map { ["agent": $0.agent, "mode": $0.mode, "model": $0.model, "effort": $0.effort] }]
    }

    private func bootInfo() -> [String: Any] {
        let launch: String
        switch settings.string("general.startup") {
        case "launchpad": launch = "launchpad"
        case "fresh": launch = "fresh"
        default: launch = (workspacesJSON?.isEmpty == false) ? "restore" : "launchpad"
        }
        // After the interface's process died, the sessions that kept running are handed back.
        var live = recovering ? sessions.live(agentName: { self.agentName($0) }) : []
        detached = Set(live.compactMap { $0["id"] as? Int })
        if recovering {
            live += unified.live().map { entry in
                var l = entry
                if let id = l["id"] as? Int, let e = unified.entries[id] { l["presence"] = Self.encode(e.machine.presence, agentName: e.name) }
                return l
            }
        }
        let restoring = recovering && (workspacesJSON?.isEmpty == false || !live.isEmpty)
        recovering = false
        let persists = !options.selfTest || options.testRestore != nil
        // The crash test keeps the layout in memory, like a normal run, and writes nothing to disk.
        let remembers = persists || options.testCrash
        return [
            "branding": config.branding, "platforms": config.platforms, "commands": config.commands,
            "settings": settings.all, "recents": recents(), "resumables": resumables(), "agents": agentList(),
            "agentsKnown": catalog.specs.map { ["id": $0.id, "name": $0.name] }, "agentsAll": agentAll(), "switch": switchInfo(),
            "workspaces": remembers ? (workspacesJSON.map { $0 as Any } ?? NSNull()) : NSNull(),
            "launch": restoring ? "restore" : (!persists ? "launchpad" : launch), "agentsDetected": agentsDetected,
            "persist": remembers,
            "home": NSHomeDirectory(), "loginShell": ShellEnvironment.loginShell(), "a11y": a11y(), "active": NSApp.isActive,
            "fullscreen": window.styleMask.contains(.fullScreen), "selfTest": options.selfTest,
            "stage": stageController?.state ?? [:], "stageProfiles": stageProfilesInfo(), "live": live,
        ]
    }

    private func recents() -> [[String: Any]] {
        appState.recents.map { ["path": $0.path, "name": ($0.path as NSString).lastPathComponent, "openedAt": $0.openedAt.timeIntervalSince1970 * 1000] }
    }

    private func resumables() -> [[String: Any]] {
        appState.resumables.compactMap { r in
            guard let spec = catalog.spec(r.agent), FileManager.default.fileExists(atPath: r.path) else { return nil }
            return ["agent": r.agent, "name": spec.name, "path": r.path, "project": (r.path as NSString).lastPathComponent,
                    "title": r.title, "stoppedAt": r.stoppedAt.timeIntervalSince1970 * 1000]
        }
    }

    private func a11y() -> [String: Any] {
        let ws = NSWorkspace.shared
        return ["reduceMotion": ws.accessibilityDisplayShouldReduceMotion, "increaseContrast": ws.accessibilityDisplayShouldIncreaseContrast,
                "reduceTransparency": ws.accessibilityDisplayShouldReduceTransparency, "voiceOver": ws.isVoiceOverEnabled,
                "lowPower": ProcessInfo.processInfo.isLowPowerModeEnabled]
    }

    @objc private func a11yChanged() { js("okk.a11y(f)", ["f": a11y()]) }

    private func chooseFolder(_ done: @escaping (String?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = false
        panel.prompt = "Open"
        panel.message = "Choose a folder to open as a workspace."
        if let first = appState.recents.first { panel.directoryURL = URL(fileURLWithPath: first.path).deletingLastPathComponent() }
        panel.beginSheetModal(for: window) { resp in done(resp == .OK ? panel.url?.path : nil) }
    }

    /// Files and folders to name in a first message (the Launchpad's composer). The interface
    /// is given their paths and nothing else; Okkutsu opens none of them. A path that holds a
    /// character that is read but not seen, or a control character, is left out.
    private func chooseFiles(_ done: @escaping ([String]) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = true
        panel.allowsMultipleSelection = true
        panel.prompt = "Attach"
        panel.message = "Choose files or folders to name in your message."
        if let first = appState.recents.first { panel.directoryURL = URL(fileURLWithPath: first.path) }
        panel.beginSheetModal(for: window) { resp in
            done(resp == .OK ? Array(panel.urls.compactMap { Pictures.spoken($0.path) }.prefix(12)) : [])
        }
    }

    // MARK: Commands from the menu bar

    func command(_ id: String) {
        js("okk.command(id, null)", ["id": id])
    }

    private func menuTitle(_ id: String) -> String? {
        let stageVisible = interfaceState["stageVisible"] as? Bool ?? false
        let floating = interfaceState["stageMode"] as? String == "floating"
        switch id {
        case "stage.toggle": return stageVisible ? "Hide the Stage" : "Show the Stage"
        case "stage.float": return floating ? "Dock the Stage Beside the Terminal" : "Float the Stage Above Other Windows"
        case "stage.playPause": return stageController?.isPlaying == true ? "Pause" : "Play"
        case "stage.mute": return stageController?.state["muted"] as? Bool == true ? "Unmute" : "Mute"
        case "appearance.toggle":
            let dark = window.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            return dark ? "Switch to the Light Appearance" : "Switch to the Dark Appearance"
        default: return nil
        }
    }

    private func menuEnabled(_ id: String) -> Bool {
        let inWorkspace = interfaceState["screen"] as? String == "workspace"
        let overlay = interfaceState["overlay"] as? Bool ?? false
        if id.hasPrefix("session.goto") {
            let n = Int(id.dropFirst("session.goto".count)) ?? 0
            return inWorkspace && n <= (interfaceState["sessionCount"] as? Int ?? 0)
        }
        switch id {
        case "session.close", "session.rename", "session.next", "session.prev", "session.splitRight", "session.splitDown", "session.attachImage",
             "session.focusLeft", "session.focusRight", "session.focusUp", "session.focusDown", "workspace.close", "continuity.open", "agents.open":
            return inWorkspace && !overlay
        case "terminal.find", "terminal.clear":
            // These act on a terminal; a Unified conversation has neither.
            return inWorkspace && !overlay && interfaceState["focusedKind"] as? String != "unified"
        case "session.needsYou": return interfaceState["needsYou"] as? Bool ?? false
        case "stage.playPause": return stageController?.state["canPause"] as? Bool == true
        case "stage.mute": return stageController?.state["canMute"] as? Bool == true
        case "stage.openInBrowser": return stageController?.outsideURL != nil
        default: return true
        }
    }

    /// An edit command from the menu or its key. When the keyboard is somewhere that is not the
    /// interface (a site in the Stage, a field of a system panel), the command belongs there,
    /// as in any app: a paste meant for a site's search box must not land in a terminal.
    private func editFromMenu(_ op: String) {
        if let key = NSApp.keyWindow, let holder = key.firstResponder as? NSView, !(key === window && holder.isDescendant(of: web)) {
            let action: Selector
            switch op {
            case "cut": action = #selector(NSText.cut(_:))
            case "copy": action = #selector(NSText.copy(_:))
            case "paste": action = #selector(NSText.paste(_:))
            default: action = #selector(NSText.selectAll(_:))
            }
            NSApp.sendAction(action, to: nil, from: self)
            return
        }
        edit(op)
    }

    /// Cut, copy, paste and select all. The terminal's selection is not a page selection, so the
    /// interface answers first and the pasteboard is handled here.
    ///
    /// The pasteboard is read here and only here: once, when the person pastes. Text is pasted
    /// as it always was. Files or a picture are offered to the interface by kind alone; if a
    /// session has the keyboard it asks for them, and the host gives them to it (`ImageHost`).
    /// The self-test pastes from a pasteboard of its own, never the person's.
    func edit(_ op: String, from pb: NSPasteboard = .general) {
        switch op {
        case "paste":
            let text = pb.string(forType: .string) ?? ""
            let offer = ImageHost.offer(pb, text: text)
            web.callAsyncJavaScript("return okk.edit(op, text, kind)", arguments: ["op": op, "text": text, "kind": offer?.kind ?? ""], in: nil, in: .page) { [weak self] result in
                guard let self, let offer, case .success(let value) = result,
                      let answer = value as? [String: Any], let id = answer["session"] as? Int else { return }
                self.images.give(offer.source, to: id) { r in self.js("okk.pictures(id, r)", ["id": id, "r": r]) }
            }
        default:
            web.callAsyncJavaScript("return okk.edit(op, null)", arguments: ["op": op], in: nil, in: .page) { result in
                if case .success(let v) = result, let s = v as? String, !s.isEmpty {
                    pb.clearContents()
                    pb.setString(s, forType: .string)
                }
            }
        }
    }

    // MARK: Settings

    private func settingChanged(_ key: String) {
        if key == "shortcuts" { menus.applyShortcuts() }
        if key.hasPrefix("smartFocus.") || key == "terminal.bell" { sessions.settingsChanged(); unified.settingsChanged(sessions.speaking()) }
        if key == "appearance.interface" { applyAppearanceSetting() }
        js("okk.settings(s)", ["s": settings.all])
    }

    private func applyAppearanceSetting() {
        switch settings.string("appearance.interface") {
        case "light": NSApp.appearance = NSAppearance(named: .aqua)
        case "dark": NSApp.appearance = NSAppearance(named: .darkAqua)
        default: NSApp.appearance = nil
        }
        appearanceChanged()
    }

    private func appearanceChanged() {
        let dark = window?.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
        stageHost?.applyAppearance(dark: dark)
        floatPanel.applyAppearance(dark: dark)
        window?.backgroundColor = dark ? NSColor(hex: 0x0B0C0B) : NSColor(hex: 0xFAFAF8)
    }

    // MARK: Stage

    func ensureStage() -> StageController {
        if let s = stageController { return s }
        let s = StageController(config: config, store: stageStore(appState.stageProfile) ?? mainStageStore)
        s.onChange = { [weak self] in self?.pushStage() }
        stageController = s
        stageViews += 1
        let host = StageHost(controller: s, window: window, panel: floatPanel)
        host.covered = stageCovered
        stageHost = host
        floatPanel.onPlayPause = { [weak self] in self?.stageCommand(self?.stageController?.isPlaying == true ? "pause" : "play") }
        floatPanel.onDock = { [weak self] in self?.command("stage.float") }
        floatPanel.onHide = { [weak self] in self?.command("stage.toggle") }
        floatPanel.onFrameChange = { [weak self] f in self?.settings.set("stage.floatFrame", f) }
        floatPanel.restore(frame: settings.string("stage.floatFrame"), near: window)
        appearanceChanged()
        return s
    }

    private func stageLayout(_ b: [String: Any]) {
        let mode = StageHost.Mode(rawValue: b["mode"] as? String ?? "hidden") ?? .hidden
        // Kept for when the Stage's view is made anew (another profile): where it sits, not the
        // fade that brought it there.
        var kept = b
        kept["ease"] = nil
        lastStageLayout = kept
        if mode == .hidden && stageHost == nil { return }
        let s = ensureStage()
        let wasVisible = stageHost?.mode != .hidden
        var rect: CGRect?
        if let r = b["rect"] as? [Double], r.count == 4 { rect = CGRect(x: r[0], y: r[1], width: r[2], height: r[3]) }
        // The interface asks for a fade only for a change made in one step, and never under its
        // own reduced-motion setting; the system's setting is checked here as well.
        let ease = (b["ease"] as? Bool ?? false) && !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        stageHost?.set(mode: mode, rect: rect, above: web, ease: ease)
        if mode == .hidden && wasVisible && settings.bool("stage.pauseWhenHidden") { Task { await s.pause() } }
        pushStage()
    }

    private func stageLoad(_ b: [String: Any]) {
        let s = ensureStage()
        if let id = b["platform"] as? String, let home = config.platform(id: id)?["home"] as? String, let u = URL(string: home) {
            s.load(u)
        } else if let text = b["url"] as? String, let u = Self.stageURL(text) {
            s.load(u, holdPlayback: b["hold"] as? Bool ?? false)
        }
    }

    /// A pasted address, made into a web address. Only http and https load in the Stage.
    static func stageURL(_ text: String) -> URL? {
        var t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, !t.contains(" ") else { return nil }
        if !t.contains("://") { t = "https://" + t }
        guard let u = URL(string: t), ["https", "http"].contains(u.scheme?.lowercased() ?? ""), let h = u.host, h.contains(".") else { return nil }
        return u
    }

    func stageCommand(_ cmd: String) {
        guard let s = stageController else { return }
        switch cmd {
        case "play":
            smartFocus.personResumed()
            Task { await s.play() }
        case "pause":
            Task { await s.pause() }
        case "mute":
            Task { await s.mute(true) }
        case "unmute":
            if smartFocus.quiet == .muted { smartFocus.personResumed() } else { Task { await s.mute(false) } }
        case "browser":
            // Said to be open in the browser only once the browser has been given the page.
            // A self-test run opens nothing; there the page only counts as opened.
            if let u = s.outsideURL, options.selfTest || NSWorkspace.shared.open(u) { s.wentOutside(u) }
        case "back":
            s.goBack()
        case "forward":
            s.goForward()
        case "reload":
            s.reload()
        case "dismiss":
            s.dismissNotes()
        case "signedOut":
            s.keepWatchingSignedOut()
        default: break
        }
    }

    // MARK: Stage profiles

    /// The main profile's store. In a self-test run it is a store in memory, so a test never
    /// touches the person's own sign-ins.
    private var mainStageStore: WKWebsiteDataStore {
        options.selfTest ? testStageStore : WKWebsiteDataStore(forIdentifier: AppStateStore.mainStore)
    }

    /// The website data store a profile keeps its sign-ins in (D-042). Nil for anything that
    /// is not a profile's id: WebKit is only ever given a name a profile's store may have.
    func stageStore(_ profile: String) -> WKWebsiteDataStore? {
        if profile == AppStateStore.mainProfile { return mainStageStore }
        guard let text = AppStateStore.storeID(profile), let id = UUID(uuidString: text) else { return nil }
        return WKWebsiteDataStore(forIdentifier: id)
    }

    func stageProfilesInfo(error: String? = nil) -> [String: Any] {
        var out: [String: Any] = ["profiles": appState.stageProfiles.map { ["id": $0.id, "name": $0.name] },
                                  "current": appState.stageProfile, "max": AppStateStore.maxProfiles]
        if let error { out["error"] = error }
        return out
    }

    private static let profileNameRule = "Use a name of 1 to 32 characters that no other profile has."

    private func stageProfileMessage(_ type: String, _ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        let id = b["id"] as? String ?? ""
        let name = b["name"] as? String ?? ""
        switch type {
        case "stage.profiles":
            reply(stageProfilesInfo(), nil)
        case "stage.profile.add":
            if appState.stageProfiles.count >= AppStateStore.maxProfiles {
                reply(stageProfilesInfo(error: "There can be \(AppStateStore.maxProfiles) profiles at most. Remove one first."), nil)
            } else {
                // A self-test run makes its profile in one store of its own, the same every run.
                let added = appState.addStageProfile(name, id: options.selfTest ? SelfTest.profileStore : UUID())
                reply(stageProfilesInfo(error: added == nil ? Self.profileNameRule : nil), nil)
            }
        case "stage.profile.rename":
            reply(stageProfilesInfo(error: appState.renameStageProfile(id, to: name) ? nil : Self.profileNameRule), nil)
        case "stage.profile.use":
            if id != appState.stageProfile, appState.useStageProfile(id) { rebuildStage() }
            reply(stageProfilesInfo(), nil)
        case "stage.profile.clear":
            guard appState.stageProfiles.contains(where: { $0.id == id }) else { reply(stageProfilesInfo(), nil); return }
            clearStageData(of: [id]) { [weak self] in reply(self?.stageProfilesInfo(), nil) }
        case "stage.profile.remove":
            let wasCurrent = id == appState.stageProfile
            guard appState.removeStageProfile(id) else { reply(stageProfilesInfo(), nil); return }
            if wasCurrent { rebuildStage() }
            removeStageStore(id) { [weak self] removed in
                var out = self?.stageProfilesInfo() ?? [:]
                out["storeRemoved"] = removed
                reply(out, nil)
            }
        default:
            reply(nil, "unknown message")
        }
    }

    /// Lets the Stage's web view go, with the page in it and every page behind it: nothing of
    /// it keeps playing, and its store has no user left. Answers with the front page of the
    /// site it was showing and whether it was playing, for the web view that comes next.
    private func closeStage() -> (front: URL?, playing: Bool)? {
        guard let old = stageController else { return nil }
        let was = (front: old.currentURL.flatMap { Platforms.frontPage(of: $0, in: config.platforms) }, playing: old.isPlaying)
        smartFocus.stageReplaced()
        stageHost?.set(mode: .hidden, rect: nil, above: web)
        old.close()
        stageController = nil
        stageHost = nil
        return was
    }

    /// A new web view for the profile in use, where the last one was. It opens the front page
    /// of the site that was showing, never the same address, unless something was opened in
    /// it meanwhile.
    private func reopenStage(front: URL?, hold: Bool) {
        let s = ensureStage()
        if let layout = lastStageLayout { stageLayout(layout) }
        if let front, s.currentURL == nil { s.load(front, holdPlayback: hold) }
        pushStage()
    }

    /// A web view keeps the data store it was made with, so another profile means another web
    /// view. The old one is let go first. The new one starts paused unless something was playing.
    private func rebuildStage() {
        guard let was = closeStage() else { return }
        reopenStage(front: was.front, hold: !was.playing)
    }

    /// Signs profiles out of every site: all cookies and storage in their stores. The Stage's
    /// own web view goes first when its profile is one of them: a page left open could write
    /// back what is being removed, and the pages behind it would still show the account. The
    /// next web view opens the site's front page, paused.
    private func clearStageData(of ids: [String], done: @escaping () -> Void) {
        let current = appState.stageProfile
        let was = ids.contains(current) ? closeStage() : nil
        let group = DispatchGroup()
        for id in ids {
            guard let store = stageStore(id) else { continue }
            group.enter()
            store.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) {
                _ = store  // kept until its data is gone
                group.leave()
            }
        }
        group.notify(queue: .main) { [weak self] in
            if let self, let was { self.reopenStage(front: self.appState.stageProfile == current ? was.front : nil, hold: true) }
            done()
        }
    }

    /// A store that may be taken away: one a profile could have had, and that no profile on
    /// the list has now. Never the main store.
    private func removable(_ id: String) -> UUID? {
        guard let text = AppStateStore.storeID(id), !appState.stageProfiles.contains(where: { $0.id == text }) else { return nil }
        return UUID(uuidString: text)
    }

    /// Takes a removed profile's store away: its data first, which always works, then the
    /// store itself, which WebKit refuses while anything still uses it. A store that stays
    /// behind is empty, stays on the list, and is tried again at the next launch. `done` says
    /// whether the store itself is gone.
    private func removeStageStore(_ id: String, tries: Int = 4, done: @escaping (Bool) -> Void) {
        guard let uuid = removable(id) else { done(false); return }
        let store = WKWebsiteDataStore(forIdentifier: uuid)
        store.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) { [weak self] in
            _ = store  // kept until its data is gone, then let go so the store has no user
            DispatchQueue.main.async { self?.dropStageStore(uuid, tries: tries, done: done) }
        }
    }

    private func dropStageStore(_ uuid: UUID, tries: Int, done: @escaping (Bool) -> Void) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
            // Asked again each time: the same store may belong to a profile again by now.
            guard let self, self.removable(uuid.uuidString) != nil else { done(false); return }
            WKWebsiteDataStore.remove(forIdentifier: uuid) { [weak self] error in
                guard let self else { done(false); return }
                if error == nil { self.appState.storeRemoved(uuid.uuidString); done(true) }
                else if tries > 1 { self.dropStageStore(uuid, tries: tries - 1, done: done) }
                else { self.emptyAgain(uuid, done: done) }
            }
        }
    }

    /// The store could not be taken away this time. Whatever was still using it may have
    /// written to it since it was emptied, so it is emptied once more before it is left.
    private func emptyAgain(_ uuid: UUID, done: @escaping (Bool) -> Void) {
        guard removable(uuid.uuidString) != nil else { done(false); return }
        let store = WKWebsiteDataStore(forIdentifier: uuid)
        store.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) {
            _ = store
            DispatchQueue.main.async { done(false) }
        }
    }

    /// Part of signing the Stage out of everything: stores of removed profiles that are still
    /// on this Mac are emptied and taken away, those on the list to try again and any other
    /// that WebKit holds for Okkutsu and no profile has (a store whose profile was lost with
    /// the list). Not in a self-test run, which has a list of its own and must leave the
    /// person's stores alone.
    private func removeLeftStores(done: @escaping () -> Void) {
        guard !options.selfTest else { done(); return }
        WKWebsiteDataStore.fetchAllDataStoreIdentifiers { [weak self] found in
            guard let self else { done(); return }
            var ids = self.appState.staleStores
            for id in found.map(\.uuidString) where !ids.contains(id) { ids.append(id) }
            let group = DispatchGroup()
            for id in ids where self.removable(id) != nil {
                group.enter()
                self.removeStageStore(id, tries: 2) { _ in group.leave() }
            }
            group.notify(queue: .main, execute: done)
        }
    }

    func pushStage() {
        guard let s = stageController else { return }
        var st = s.state
        st["quiet"] = smartFocus.quiet?.rawValue ?? ""
        st["pausedFor"] = smartFocus.pausedForText ?? ""
        st["view"] = stageViews
        // The floating window names the site first, and the profile where there is a choice:
        // the title is the page's own words and comes after them.
        var place = st["place"] as? String ?? ""
        let profiles = appState.stageProfiles
        if profiles.count > 1, let p = profiles.first(where: { $0.id == appState.stageProfile }) {
            place += place.isEmpty ? p.name : " (\(p.name))"
        }
        var said = ""
        if st["signinBlocked"] as? Bool == true { said = "sign-in refused here" }
        else if s.failedLoad != nil { said = "a page did not load" }
        else if st["windowRefused"] as? Bool == true { said = "no window opened" }
        else if st["outside"] as? Bool == true { said = "also in your browser" }
        floatPanel.update(place: place, said: said, title: st["title"] as? String ?? "", playing: s.isPlaying, canPause: st["canPause"] as? Bool ?? false)
        stageHost?.setQuieted(smartFocus.quiet != nil)
        js("okk.stage(s)", ["s": st])
    }

    // MARK: Window and quitting

    func windowDidBecomeKey(_ n: Notification) { js("okk.window(w)", ["w": windowState()]) }
    func windowDidResignKey(_ n: Notification) { sessions.setFocus(nil); unified.setFocus(nil); js("okk.window(w)", ["w": windowState()]) }
    func windowDidEnterFullScreen(_ n: Notification) { web.dragEnabled = false; js("okk.window(w)", ["w": windowState()]) }
    func windowDidExitFullScreen(_ n: Notification) { web.dragEnabled = true; js("okk.window(w)", ["w": windowState()]) }
    func applicationDidBecomeActive(_ n: Notification) { js("okk.window(w)", ["w": windowState()]) }
    func applicationDidResignActive(_ n: Notification) { js("okk.window(w)", ["w": windowState()]) }

    private func windowState() -> [String: Any] {
        ["active": NSApp.isActive && window.isKeyWindow, "fullscreen": window.styleMask.contains(.fullScreen),
         "visible": window.occlusionState.contains(.visible)]
    }

    func windowDidChangeOcclusionState(_ n: Notification) {
        js("okk.window(w)", ["w": windowState()])
        appearanceChanged()
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        NSApp.terminate(nil)
        return false
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        let running = sessions.runningCount + unified.workingCount
        if running > 0 && settings.bool("general.confirmClose") && !options.selfTest {
            let a = NSAlert()
            a.messageText = "Quit \(config.appName)?"
            a.informativeText = running == 1 ? "A session is still running something. Quitting ends it."
                : "\(running) sessions are still running something. Quitting ends them."
            a.addButton(withTitle: "Quit")
            a.addButton(withTitle: "Cancel")
            if a.runModal() != .alertFirstButtonReturn { return .terminateCancel }
        }
        return .terminateNow
    }

    func applicationWillTerminate(_ n: Notification) {
        selfTest?.quitting()
        if !options.selfTest || options.testRestore != nil { appState.setWorkspaces(enrichedWorkspaces()) }
        sessions.hangUpAll()
        unified.closeAll()
        images.quit()
    }

    /// The interface's description of the open workspaces, with each session's current folder,
    /// read from the kernel at the moment of saving.
    private func enrichedWorkspaces() -> String? {
        guard let json = workspacesJSON, let data = json.data(using: .utf8),
              var root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              var list = root["workspaces"] as? [[String: Any]] else { return workspacesJSON }
        for i in list.indices {
            guard var ss = list[i]["sessions"] as? [[String: Any]] else { continue }
            for j in ss.indices {
                guard let id = ss[j]["id"] as? Int else { continue }
                if let cwd = sessions.cwd(id) { ss[j]["cwd"] = cwd }
                // A Unified conversation is found again by the agent's own id for it.
                if let u = unified.info(id) { ss[j]["cwd"] = u["cwd"]; ss[j]["agentSession"] = u["agentSession"] }
            }
            list[i]["sessions"] = ss
        }
        root["workspaces"] = list
        guard let out = try? JSONSerialization.data(withJSONObject: root) else { return workspacesJSON }
        return String(data: out, encoding: .utf8)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        window.makeKeyAndOrderFront(nil)
        return true
    }
}

/// A window AppKit does not shrink to fit the screen. Used only by the self-test.
private final class UnconstrainedWindow: NSWindow {
    override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect { frameRect }
}
