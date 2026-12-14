import Foundation
import OkkutsuCore

/// The Unified Mode conversations: one agent process each, speaking the Agent Client Protocol
/// (PROVIDERS.md). They share their ids with the terminal sessions, so a tab is a tab whichever
/// kind it shows. Lives on the main thread.
///
/// The conversation itself is kept here, not in the interface, so an interface that starts over
/// draws it again (D-022).
final class UnifiedHost {
    final class Entry {
        let id: Int
        let agent: String           // catalog id
        let name: String
        let statusApp: String
        /// The words after the agent's program that start it speaking the protocol.
        let words: [String]
        var launch: UnifiedSession.Launch
        var session: UnifiedSession?
        var machine: PresenceMachine
        /// The agent's own id for the conversation, once it has one.
        var agentSession: String?
        /// Why the agent could not be started at all (its program is not on this Mac).
        var problem: String?
        /// Counts what has been sent to the interface, so a redraw knows where it stands.
        var seq = 0

        init(id: Int, agent: String, name: String, statusApp: String, words: [String], launch: UnifiedSession.Launch, machine: PresenceMachine) {
            self.id = id; self.agent = agent; self.name = name; self.statusApp = statusApp; self.words = words
            self.launch = launch; self.machine = machine
            agentSession = launch.resume
        }
    }

    private(set) var entries: [Int: Entry] = [:]

    /// Where an agent's program is on this Mac, by catalog id. Asked each time an agent is
    /// started, so a conversation brought back at launch does not need the answer yet.
    var executable: ((String) -> String?)?

    /// id, the change, its number.
    var onEvent: ((Int, [String: Any], Int) -> Void)?
    var onPresence: ((Int, Presence, Presence) -> Void)?
    var onSessionID: ((Int, String) -> Void)?
    var onTurn: ((Int, UnifiedSession.Turn) -> Void)?

    /// Self-test only: another home folder for an agent's next starts, by catalog id. There the
    /// agent finds no sign-in of the person's, so what it says without one can be checked with
    /// the real program and without touching the real sign-in.
    var testHome: [String: String] = [:]

    /// Makes a conversation. `asleep` leaves the agent unstarted until the person asks: a
    /// conversation brought back when Okkutsu opens is not started on its own.
    func open(id: Int, spec: AgentSpec, shell: String, directory: String, clientVersion: String,
              model: String?, effort: String?, resume: String?, speaking: Set<NoticeCause>, asleep: Bool) {
        guard let unified = spec.unified else { return }
        var env = ShellEnvironment.make(sessionID: id)
        env["TERM"] = "dumb"
        // The command itself is filled in when the agent is started (`start`).
        let launch = UnifiedSession.Launch(executable: shell, arguments: [], environment: env,
                                           directory: directory, agentName: spec.name, clientVersion: clientVersion,
                                           resume: resume, model: model, effort: effort, savedSignIn: unified.savedSignIn)
        let e = Entry(id: id, agent: spec.id, name: spec.name, statusApp: spec.statusApp, words: unified.args, launch: launch,
                      machine: PresenceMachine(speaking: speaking))
        entries[id] = e
        if !asleep { start(id) }
    }

    /// Starts the agent, or starts it again after it stopped. An earlier conversation is asked
    /// for by the agent's own id, and loaded from the agent's own record.
    func start(_ id: Int) {
        guard let e = entries[id] else { return }
        // Started again after it stopped, or after it asked for a sign-in ("Try again").
        if let old = e.session, old.phase != .failed, old.phase != .closed, old.phase != .signIn { return }
        guard let program = executable?(e.agent) else {
            // Nothing is started. The tab stays, says so, and offers to try again.
            e.problem = "\(e.name) was not found on this Mac."
            send(e, ["op": "state", "state": restState(e)])
            return
        }
        e.problem = nil
        // Through the person's login shell, like every session: the agent sees the PATH and
        // environment it sees in their terminal. Whatever the shell prints first is skipped.
        e.launch.arguments = ["-l", "-i", "-c", "exec " + AgentCatalog.command(executable: program, arguments: e.words, shell: e.launch.executable)]
        if let old = e.session {
            old.close()
            // A conversation that had begun keeps the model and level it had, not the first
            // choice. One that never began (no sign-in, or stopped as it started) has had no
            // chance to take the choice yet, so the choice stands.
            if e.agentSession != nil {
                e.launch.model = nil
                e.launch.effort = nil
            }
        }
        e.launch.resume = e.agentSession
        var launch = e.launch
        if let home = testHome[e.agent] { launch.environment["HOME"] = home }
        let s = UnifiedSession(launch)
        e.session = s
        send(e, ["op": "reset"])
        s.onEvent = { [weak self, weak e, weak s] event in
            guard let self, let e, let s, e.session === s else { return }
            self.send(e, event)
        }
        s.onActivity = { [weak self, weak e, weak s] activity in
            guard let self, let e, let s, e.session === s else { return }
            self.activity(e, activity)
        }
        s.onSessionID = { [weak self, weak e, weak s] sid in
            guard let self, let e, let s, e.session === s else { return }
            e.agentSession = sid
            self.onSessionID?(e.id, sid)
        }
        s.onTurn = { [weak self, weak e, weak s] turn in
            guard let self, let e, let s, e.session === s else { return }
            self.onTurn?(e.id, turn)
        }
        s.start()
    }

    private func send(_ e: Entry, _ event: [String: Any]) {
        e.seq += 1
        onEvent?(e.id, event, e.seq)
    }

    private func activity(_ e: Entry, _ a: UnifiedSession.Activity) {
        let report: PresenceMachine.Report
        switch a {
        case .idle: report = e.session?.phase == .closed ? .cleared : .idle
        case .working: report = .working
        case .done: report = .done
        case .failed: report = .failed
        case .needsYou(let why): report = .needs(why.contains("sign in") ? .auth : .permission, why)
        }
        let before = e.machine.presence
        if e.machine.report(report, app: e.statusApp) { onPresence?(e.id, before, e.machine.presence) }
    }

    // MARK: From the person

    /// `taken`: see `UnifiedSession.prompt`. Called once, and only when this returns true.
    func prompt(_ id: Int, text: String, images: [UnifiedSession.Image], taken: ((Bool, Bool) -> Void)? = nil) -> Bool {
        guard let s = entries[id]?.session else { return false }
        return s.prompt(text, images: images, taken: taken)
    }

    /// Self-test only: ends one conversation's own agent process, as a crash would.
    func testKill(_ id: Int) -> Bool {
        guard let pid = entries[id]?.session?.processIdentifier else { return false }
        return kill(pid, SIGKILL) == 0
    }

    func cancel(_ id: Int) { entries[id]?.session?.cancel() }
    func answer(_ id: Int, item: String, option: String) { entries[id]?.session?.answer(item, option: option) }
    func setOption(_ id: Int, option: String, value: Any) { entries[id]?.session?.setOption(option, value) }
    func signIn(_ id: Int, method: String) { entries[id]?.session?.signIn(method) }

    func close(_ id: Int) {
        guard let e = entries[id] else { return }
        e.session?.close()
        let before = e.machine.presence
        e.machine.exited()
        if before != e.machine.presence { onPresence?(id, before, e.machine.presence) }
        entries[id] = nil
    }

    func closeAll() {
        for e in entries.values { e.session?.close() }
        entries.removeAll()
    }

    // MARK: For the interface

    func snapshot(_ id: Int) -> [String: Any] {
        guard let e = entries[id] else { return [:] }
        var out = e.session?.snapshot() ?? ["state": restState(e), "items": [[String: Any]]()]
        if e.problem != nil { out["state"] = restState(e) }
        out["seq"] = e.seq
        out["cwd"] = e.launch.directory
        return out
    }

    /// The state of a conversation whose agent is not running: asleep, or not found on this Mac.
    private func restState(_ e: Entry) -> [String: Any] {
        ["phase": e.problem == nil ? "asleep" : "failed", "agent": e.name, "images": false, "options": [[String: Any]](),
         "problem": e.problem ?? "", "detail": "", "signingIn": false, "canReopen": e.agentSession != nil]
    }

    func live() -> [[String: Any]] {
        entries.keys.sorted().compactMap { id in
            guard let e = entries[id] else { return nil }
            var out: [String: Any] = ["id": id, "kind": "unified", "agent": e.agent, "shell": e.name]
            if let sid = e.agentSession { out["agentSession"] = sid }
            return out
        }
    }

    func info(_ id: Int) -> [String: Any]? {
        guard let e = entries[id] else { return nil }
        var out: [String: Any] = ["running": e.session?.phase == .working, "program": e.name, "cwd": e.launch.directory, "kind": "unified"]
        if let sid = e.agentSession { out["agentSession"] = sid }
        return out
    }

    var workingCount: Int { entries.values.filter { $0.session?.phase == .working }.count }

    func setFocus(_ focusedID: Int?) {
        for (id, e) in entries {
            let before = e.machine.presence
            if e.machine.setFocused(id == focusedID) { onPresence?(id, before, e.machine.presence) }
        }
    }

    func touch(_ id: Int) {
        guard let e = entries[id] else { return }
        let before = e.machine.presence
        if e.machine.touched() { onPresence?(id, before, e.machine.presence) }
    }

    func settingsChanged(_ speaking: Set<NoticeCause>) {
        for e in entries.values { e.machine.speaking = speaking }
    }
}
