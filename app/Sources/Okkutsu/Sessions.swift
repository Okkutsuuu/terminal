import Foundation
import OkkutsuCore

/// All terminal sessions, with their presence. Lives on the main thread.
final class SessionHost {
    final class Entry {
        let pty: PTYSession
        var machine: PresenceMachine
        /// Catalog id of the agent this session was started with, if any.
        let launchedAgent: String?
        /// The id given to the agent for its own session, where it takes one: its resume needs it.
        var agentSession: String?
        /// The folder the session was started in.
        var startedIn = ""
        /// The agent currently reporting, by catalog id.
        var reportingAgent: String?
        /// The last title the running agent gave its terminal.
        var agentTitle = ""
        var program: String?
        var foregroundGroup: pid_t = 0
        var shellName: String
        init(pty: PTYSession, machine: PresenceMachine, launchedAgent: String?, shellName: String) {
            self.pty = pty; self.machine = machine; self.launchedAgent = launchedAgent; self.shellName = shellName
        }
    }

    private(set) var entries: [Int: Entry] = [:]
    private var nextID = 1
    private let settings: SettingsStore
    private let appState: AppStateStore
    var catalog: AgentCatalog
    var agentPaths: [String: String] = [:]

    var onOutput: ((Int, Data) -> Void)?
    var onExit: ((Int, Int32) -> Void)?
    /// id, presence before, presence after, display name
    var onPresence: ((Int, Presence, Presence) -> Void)?
    var onProgram: ((Int, String?) -> Void)?
    var onBell: ((Int) -> Void)?

    init(settings: SettingsStore, appState: AppStateStore, catalog: AgentCatalog) {
        self.settings = settings
        self.appState = appState
        self.catalog = catalog
    }

    enum SpawnError: Error { case noAgent, failed }

    /// Terminal sessions and Unified conversations take their ids from the same counter.
    func newID() -> Int { nextID += 1; return nextID - 1 }

    /// The shell every session starts through: the one set in Settings, or the login shell.
    func shell() -> String {
        let configured = settings.string("general.shell")
        return !configured.isEmpty && FileManager.default.isExecutableFile(atPath: configured) ? configured : ShellEnvironment.loginShell()
    }

    /// An existing folder to start in.
    static func folder(_ cwd: String?) -> String {
        let dir = cwd ?? NSHomeDirectory()
        var isDir: ObjCBool = false
        return FileManager.default.fileExists(atPath: dir, isDirectory: &isDir) && isDir.boolValue ? dir : NSHomeDirectory()
    }

    /// `command` runs first, in the person's shell, which then stays open: an agent's own sign-in,
    /// for one. It is only ever built from the catalog, never from the interface's words. The one
    /// other command is a run's test command, the person's own line as the host keeps it
    /// (ORCHESTRATION.md): with `stay` off the shell ends with it, and its exit status is the result.
    func spawn(cwd: String?, cols: Int, rows: Int, agent: String?, choice: AgentChoice = AgentChoice(),
               command fixed: String? = nil, stay: Bool = true) throws -> (id: Int, shell: String, dropped: [String]) {
        let shell = shell()
        var command = fixed
        var dropped = [String]()
        var first: String?
        if let agent {
            guard let spec = catalog.spec(agent), let exe = agentPaths[agent] else { throw SpawnError.noAgent }
            let built = AgentCatalog.nativeArguments(for: spec, choice: choice)
            dropped = built.dropped
            first = built.first
            // A first message only goes through a shell whose command line Okkutsu is sure of.
            if first != nil, !ShellEnvironment.takesFirstMessage(shell: shell) { first = nil; dropped.append("prompt") }
            // The message is not on the command line: it waits in the session's environment,
            // and the agent is started with it as its last argument (D-037).
            command = first == nil ? AgentCatalog.command(executable: exe, arguments: built.args, shell: shell)
                : AgentCatalog.command(executable: exe, arguments: built.args, shell: shell, firstMessageIn: ShellEnvironment.firstMessageKey)
        }
        let dir = Self.folder(cwd)
        let id = newID()
        var env = ShellEnvironment.make(sessionID: id)
        if let first { env[ShellEnvironment.firstMessageKey] = first }
        let argv = ShellEnvironment.argv(shell: shell, command: command, clearing: first == nil ? nil : ShellEnvironment.firstMessageKey, stay: stay)
        guard let pty = PTYSession(id: id, path: shell, argv: argv, env: env, cwd: dir,
                                   cols: UInt16(clamping: max(cols, 2)), rows: UInt16(clamping: max(rows, 1))) else {
            throw SpawnError.failed
        }
        let entry = Entry(pty: pty, machine: PresenceMachine(speaking: speaking()), launchedAgent: agent,
                          shellName: (shell as NSString).lastPathComponent)
        entry.startedIn = dir
        if agent != nil {
            if case .session(let sid)? = choice.resume { entry.agentSession = sid } else { entry.agentSession = choice.sessionID }
        }
        entries[id] = entry
        pty.onData = { [weak self] data in
            guard let self else { return }
            self.onOutput?(id, data)
            self.checkProgram(id)
        }
        pty.onSignal = { [weak self] sig in self?.signal(id, sig) }
        pty.onExit = { [weak self] code in
            guard let self, let e = self.entries[id] else { return }
            self.recordStop(e)
            let before = e.machine.presence
            e.machine.exited()
            self.onPresence?(id, before, e.machine.presence)
            self.entries[id] = nil
            self.onExit?(id, code)
        }
        return (id, entry.shellName, dropped)
    }

    func write(_ id: Int, _ data: Data, typed: Bool) {
        guard let e = entries[id] else { return }
        e.pty.write(data)
        if typed { touch(id) }
    }

    func resize(_ id: Int, cols: Int, rows: Int) {
        entries[id]?.pty.resize(cols: UInt16(clamping: cols), rows: UInt16(clamping: rows))
    }

    func touch(_ id: Int) {
        guard let e = entries[id] else { return }
        let before = e.machine.presence
        if e.machine.touched() { onPresence?(id, before, e.machine.presence) }
    }

    /// The session the person is looking at (nil when the window is not active).
    func setFocus(_ focusedID: Int?) {
        for (id, e) in entries {
            let before = e.machine.presence
            if e.machine.setFocused(id == focusedID) { onPresence?(id, before, e.machine.presence) }
        }
    }

    func info(_ id: Int) -> [String: Any] {
        guard let e = entries[id] else { return ["running": false] }
        var out: [String: Any] = ["running": !e.pty.foregroundIsShell]
        if let p = e.pty.foregroundProgram { out["program"] = displayName(e, program: p) }
        if let cwd = e.pty.currentDirectory { out["cwd"] = cwd }
        return out
    }

    func cwd(_ id: Int) -> String? { entries[id]?.pty.currentDirectory }

    /// The interface has drawn `count` bytes of a session's output.
    func consumed(_ id: Int, _ count: Int) { entries[id]?.pty.consumed(count) }

    /// Recent output for an interface that starts over, and a nudge so a full-screen program
    /// draws itself again once the replay is on screen.
    func replay(_ id: Int) -> Data? {
        guard let e = entries[id] else { return nil }
        let data = e.pty.replay()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in self?.entries[id]?.pty.redraw() }
        return data
    }

    /// The sessions that are running, for an interface that has to take them up again.
    func live(agentName: (String?) -> String?) -> [[String: Any]] {
        var list = [[String: Any]]()
        for id in entries.keys.sorted() {
            guard let e = entries[id] else { continue }
            var out: [String: Any] = ["id": id, "shell": e.shellName, "cols": Int(e.pty.size.cols), "rows": Int(e.pty.size.rows)]
            if let a = e.launchedAgent { out["agent"] = a }
            if let p = e.program { out["program"] = displayName(e, program: p) }
            let m = e.machine.presence
            out["presence"] = AppController.encode(m, agentName: agentName(m.agent))
            list.append(out)
        }
        return list
    }

    func close(_ id: Int) {
        guard let e = entries[id] else { return }
        recordStop(e)
        e.reportingAgent = nil
        e.pty.hangUp()
    }

    /// Sessions with something other than the shell in front.
    var runningCount: Int { entries.values.filter { !$0.pty.foregroundIsShell }.count }

    func hangUpAll() {
        for e in entries.values { recordStop(e); e.pty.hangUp() }
    }

    /// Smart Focus settings decide which causes raise a notice.
    func speaking() -> Set<NoticeCause> {
        guard settings.string("smartFocus.mode") != "off" else { return [] }
        var s = Set<NoticeCause>()
        if settings.bool("smartFocus.onPermission") { s.formUnion([.permission, .auth]) }
        if settings.bool("smartFocus.onQuestion") { s.insert(.question) }
        if settings.bool("smartFocus.onError") { s.insert(.error) }
        if settings.bool("smartFocus.onBell") {
            s.insert(.notification)
            if settings.string("terminal.bell") != "off" { s.insert(.bell) }
        }
        return s
    }

    func settingsChanged() {
        let s = speaking()
        for e in entries.values { e.machine.speaking = s }
    }

    // MARK: Signals

    private func signal(_ id: Int, _ sig: SignalScanner.Signal) {
        guard let e = entries[id] else { return }
        switch sig {
        case .status(let kv):
            let state = kv["state"]
            if let app = kv["app"], let spec = catalog.spec(statusApp: app) {
                if e.reportingAgent != spec.id { e.reportingAgent = spec.id; e.agentTitle = "" }
            }
            if state == "clear" {
                recordStop(e)
                e.reportingAgent = nil
            }
        case .title(let t):
            if e.reportingAgent != nil || e.launchedAgent != nil {
                let clean = Self.cleanTitle(t, agentNames: catalog.specs.map(\.name))
                if !clean.isEmpty { e.agentTitle = clean }
            }
        case .bell:
            onBell?(id)
            if settings.string("terminal.bell") == "off" { return }
        case .notify:
            break
        }
        let before = e.machine.presence
        if e.machine.handle(sig) { onPresence?(id, before, e.machine.presence) }
    }

    private func checkProgram(_ id: Int) {
        guard let e = entries[id] else { return }
        let pg = e.pty.foregroundGroup
        guard pg != e.foregroundGroup else { return }
        e.foregroundGroup = pg
        let p = pg > 0 && pg != e.pty.pid ? PTYSession.name(of: pg) : nil
        if p != e.program {
            e.program = p
            onProgram?(id, p.map { displayName(e, program: $0) })
        }
    }

    func displayName(_ e: Entry, program: String) -> String {
        if let spec = catalog.spec(binary: program) { return spec.name }
        if let a = e.reportingAgent ?? e.launchedAgent, let spec = catalog.spec(a), program == "node" { return spec.name }
        return program
    }

    /// Remember an agent session that its agent can continue later, for the Launchpad.
    private func recordStop(_ e: Entry) {
        guard let agent = e.reportingAgent, let spec = catalog.spec(agent), spec.canResume,
              let path = e.pty.currentDirectory else { return }
        appState.stopped(agent: agent, path: path, title: e.agentTitle)
    }

    /// "⠋ Fix the flaky retry test | api" → "Fix the flaky retry test". Drops spinners, status
    /// glyphs, Codex's folder suffix and its "Action Required" blink.
    static func cleanTitle(_ raw: String, agentNames: [String]) -> String {
        var t = raw
        if let bar = t.range(of: " | ") { t = String(t[..<bar.lowerBound]) }
        if t.contains("Action Required") { return "" }
        t = String(t.drop { !$0.isLetter && !$0.isNumber })
        t = t.trimmingCharacters(in: .whitespaces)
        if agentNames.contains(t) { return "" }
        return String(t.prefix(120))
    }
}
