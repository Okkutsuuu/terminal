import AppKit
import OkkutsuCore

/// Project context and handoffs, for the interface (CONTINUITY.md). Lives on the main thread;
/// git is read on a queue of its own, and only ever read.
///
/// Nothing here starts an agent or sends anything to one. It prepares the text of a handoff
/// for the person to read, and keeps the record of what they approved.
final class ContinuityHost {
    let store: ContinuityStore
    private let settings: SettingsStore
    private let home = NSHomeDirectory()
    private let queue = DispatchQueue(label: "okkutsu.continuity", qos: .userInitiated)

    /// The person's PATH, for finding git. Set once their login shell has been asked.
    var searchPath = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin" { didSet { queue.async { self.gitLooked = false } } }
    /// Where git is, once looked for. Both are only touched on `queue`.
    private var git: String?
    private var gitLooked = false

    /// "working", "needs" (waiting for the person), "resting", or "unknown" when the session's
    /// program does not say.
    var sessionState: ((Int) -> String)?
    var sessionFolder: ((Int) -> String?)?
    /// Self-test: exports are written here, with no save window.
    var exportFolder: URL?
    weak var window: NSWindow?

    /// A session that is open now → its record.
    private var live: [Int: (root: String, key: String)] = [:]
    private var starting = Set<Int>()
    private var waiting: [Int: [(inout ProjectContext, Int) -> Void]] = [:]
    private var endedEarly = Set<Int>()
    /// A conversation → the handoff text it was just given, which is not kept as something "asked".
    private var handoffNext: [Int: String] = [:]

    private struct Prepared {
        let root: String
        let folder: String
        let from: Int?
        /// Catalog id of the agent the handoff was prepared for. It goes to no other.
        let to: String
        var before: [String]
        /// The folder could be read when the text was last put together.
        var compared: Bool
        var draft: HandoffDraft
        /// Each part as Okkutsu built it, to tell when the person changed one.
        let original: [String: String]
        /// Exactly what the person approved. Only this is ever handed to an agent.
        var text = ""
        /// Put together, within the limit, with the agent being left at rest.
        var ready = false
        var taken = false
    }
    private var prepared: [String: Prepared] = [:]
    private var order: [String] = []

    static let instructionFiles = ["AGENTS.md", "CLAUDE.md", "GEMINI.md"]

    init(store: ContinuityStore, settings: SettingsStore) {
        self.store = store
        self.settings = settings
    }

    private var on: Bool { settings.bool("continuity.enabled") }

    /// Whether what is sent for a project is kept in its context: the setting, and the
    /// project's own switch.
    func keeps(_ root: String) -> Bool { on && store.context(root).enabled }

    // MARK: Reading the repository

    private struct Reading {
        var state: GitState?
        /// False when git was asked and gave no answer: then the project's top folder is not
        /// known, and `root` is only the folder that was asked about.
        var answered: Bool
        var root: String
        var files: [String]
        var print: [String]
    }

    /// Reads what git says about a folder, on the queue, and comes back on the main thread.
    private func read(_ folder: String, _ then: @escaping (Reading) -> Void) {
        let path = searchPath
        queue.async {
            // With no git on this Mac there is nothing to ask: the folder is the project.
            var r = Git.Reading(state: nil, answered: true)
            if let git = self.program(path) { r = Git.read(git: git, folder: folder, path: path) }
            let root = r.state?.root ?? folder
            let files = ContinuityHost.instructionFiles.filter { FileManager.default.fileExists(atPath: root + "/" + $0) }
            let reading = Reading(state: r.state, answered: r.answered, root: root, files: files, print: r.state?.fingerprint() ?? [])
            DispatchQueue.main.async { then(reading) }
        }
    }

    /// The project a folder belongs to: its repository's top folder, or the folder itself when
    /// it is in no repository. Nil when git gave no answer: nothing is recorded under a guess.
    private func rootOf(_ folder: String, _ then: @escaping (String?) -> Void) {
        let path = searchPath
        queue.async {
            var root: String? = folder
            if let git = self.program(path) {
                switch Git.top(git: git, folder: folder, path: path) {
                case .found(let r): root = r
                case .none: root = folder
                case .noAnswer: root = nil
                }
            }
            DispatchQueue.main.async { then(root) }
        }
    }

    /// Git's place on this Mac, looked for once per PATH. Call on `queue`.
    private func program(_ path: String) -> String? {
        if !gitLooked {
            git = Git.locate(path: path)
            gitLooked = true
        }
        return git
    }

    // MARK: What Okkutsu notices by itself

    /// An agent session started in a project. A session that is returned to keeps its record.
    func sessionStarted(id: Int, agent: String, agentName: String, mode: String, agentSession: String?, model: String, effort: String, folder: String) {
        guard on else { return }
        starting.insert(id)
        rootOf(folder) { [weak self] root in
            guard let self, self.starting.remove(id) != nil else { return }
            guard let root else {
                self.waiting[id] = nil
                self.endedEarly.remove(id)
                return
            }
            var key = UUID().uuidString
            self.store.record(root) { c in
                if let sid = agentSession, let at = c.sessions.lastIndex(where: { $0.agent == agent && $0.agentSession == sid }) {
                    key = c.sessions[at].key
                    c.sessions[at].ended = nil
                } else {
                    c.sessions.append(.init(key: key, agent: agent, agentName: agentName, mode: mode, agentSession: agentSession,
                                            model: model, effort: effort, folder: folder, started: Date()))
                }
            }
            self.live[id] = (root, key)
            for edit in self.waiting.removeValue(forKey: id) ?? [] { self.apply(id, edit) }
            if self.endedEarly.remove(id) != nil { self.live[id] = nil }
        }
    }

    private func change(_ id: Int, _ edit: @escaping (inout ProjectContext, Int) -> Void) {
        if live[id] != nil { apply(id, edit) } else if starting.contains(id) { waiting[id, default: []].append(edit) }
    }

    private func apply(_ id: Int, _ edit: (inout ProjectContext, Int) -> Void) {
        guard on, let l = live[id] else { return }
        store.record(l.root) { c in
            if let at = c.sessions.firstIndex(where: { $0.key == l.key }) { edit(&c, at) }
        }
    }

    /// The agent gave the conversation its own id: what its resume needs.
    func sessionID(_ id: Int, _ agentSession: String) {
        change(id) { c, at in c.sessions[at].agentSession = agentSession }
    }

    /// A turn of a Unified conversation ended. What was asked and answered is kept with
    /// anything that looks like a secret taken out: filtered first, shortened second.
    func turn(_ id: Int, agentName: String, _ t: UnifiedSession.Turn) {
        let isHandoff = handoffNext.removeValue(forKey: id) == t.asked
        let home = self.home
        let asked = t.asked.trimmingCharacters(in: .whitespacesAndNewlines)
        let keptAsked = asked.isEmpty || isHandoff ? "" : Redactor.bounded(asked, max: ProjectContext.maxWords, home: home)
        let keptSaid = Redactor.bounded(t.said, max: ProjectContext.maxWords, home: home)
        let plan = t.plan.map { (Redactor.bounded($0.0, max: ProjectContext.maxTask, home: home), $0.1) }
        let files = t.files.filter { $0.utf8.count <= ProjectContext.maxPath }
        change(id) { c, at in
            if !keptAsked.isEmpty {
                c.sessions[at].asked.append(keptAsked)
                let extra = c.sessions[at].asked.count - ProjectContext.maxAsked
                if extra > 0 { c.sessions[at].asked.removeFirst(extra) }
            }
            if !keptSaid.isEmpty { c.sessions[at].said = keptSaid }
            for f in files where !c.sessions[at].files.contains(f) { c.sessions[at].files.append(f) }
            let more = c.sessions[at].files.count - ProjectContext.maxFiles
            if more > 0 { c.sessions[at].files.removeFirst(more) }
            if !plan.isEmpty { c.setPlan(plan, by: agentName) }
        }
    }

    /// This conversation was just given a handoff: that message is not something the person "asked".
    func handoffComes(_ id: Int, _ text: String) { handoffNext[id] = text }

    /// The text the person approved for a handoff, for the agent it was prepared for, once.
    /// Nothing else is ever handed to an agent as a handoff: not a text the interface names.
    func take(_ token: String, agent: String) -> String? {
        guard var p = prepared[token], p.ready, !p.taken, p.to == agent, !p.text.isEmpty else { return nil }
        p.taken = true
        prepared[token] = p
        return p.text
    }

    /// Takes a session out of the project's record: one started for a handoff that did not go through.
    private func forget(_ id: Int) {
        starting.remove(id)
        waiting[id] = nil
        endedEarly.remove(id)
        handoffNext[id] = nil
        guard let l = live.removeValue(forKey: id) else { return }
        store.update(l.root) { c in c.sessions.removeAll { $0.key == l.key } }
    }

    func sessionEnded(_ id: Int) {
        change(id) { c, at in c.sessions[at].ended = Date() }
        // A session that ends before its record exists is taken off the list once it does.
        if starting.contains(id) { endedEarly.insert(id) }
        live[id] = nil
        handoffNext[id] = nil
    }

    // MARK: Messages from the interface

    func message(_ type: String, _ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        switch type {
        case "continuity.get":
            let folder = (b["id"] as? Int).flatMap { sessionFolder?($0) } ?? SessionHost.folder(b["cwd"] as? String)
            read(folder) { [weak self] r in
                guard let self else { return }
                reply(self.describe(r, folder: folder), nil)
            }
        case "continuity.save":
            guard let root = b["root"] as? String, root.hasPrefix("/") else { reply(nil, "bad"); return }
            let keeping = on
            var stale = false
            let c = store.update(root) { c in
                if let on = b["enabled"] as? Bool { c.enabled = on }
                // With project context switched off, the switch is the only thing that is kept.
                guard keeping else { return }
                if let notes = b["notes"] as? [String: String] { for (k, v) in notes { c.notes[k] = v } }
                if let tasks = b["tasks"] as? [[String: Any]] {
                    // The list the person changed is older than the one kept (an agent's plan
                    // arrived meanwhile): it is not written over the newer one.
                    if let rev = b["rev"] as? Int, rev != c.taskRev { stale = true; return }
                    c.tasks = tasks.map { ProjectContext.TaskItem(text: $0["text"] as? String ?? "", state: $0["state"] as? String ?? "pending", by: $0["by"] as? String ?? "you") }
                    c.taskRev += 1
                }
            }
            reply(["context": contextJSON(c), "stale": stale, "saved": !store.writeFailed], nil)
        case "continuity.clear":
            guard let root = b["root"] as? String, root.hasPrefix("/") else { reply(nil, "bad"); return }
            store.clear(root)
            for (id, l) in live where l.root == root { live[id] = nil }
            reply(["context": contextJSON(store.context(root))], nil)
        case "continuity.clearAll":
            store.clearAll()
            live.removeAll()
            reply(nil, nil)
        case "continuity.export":
            guard let root = b["root"] as? String, root.hasPrefix("/") else { reply(nil, "bad"); return }
            read(root) { [weak self] r in self?.export(root, r.state, reply) }
        case "handoff.state":
            reply(["state": (b["from"] as? Int).flatMap { sessionState?($0) } ?? "none"], nil)
        case "handoff.prepare":
            prepare(b, reply)
        case "handoff.compose":
            compose(b, reply)
        case "handoff.done":
            done(b, reply)
        default:
            reply(nil, "unknown")
        }
    }

    private func describe(_ r: Reading, folder: String) -> [String: Any] {
        // When git gave no answer the project is not known: nothing of one is shown or changed.
        let c = r.answered ? store.context(r.root) : ProjectContext(root: r.root)
        var open = [String: Int]()
        for (id, l) in live where l.root == r.root { open[l.key] = id }
        return ["on": on, "root": r.root, "folder": folder, "git": gitJSON(r.state), "noAnswer": !r.answered, "files": r.files,
                "context": contextJSON(c), "open": open, "unreadable": store.unreadable.contains(r.root),
                "limits": ["note": ProjectContext.maxNote, "task": ProjectContext.maxTask],
                "sections": ProjectContext.sections.map { ["id": $0.id, "title": $0.title, "hint": $0.hint] }]
    }

    private func gitJSON(_ g: GitState?) -> Any {
        guard let g else { return NSNull() }
        let out: [String: Any] = [
            "branch": g.branch.map { $0 as Any } ?? NSNull(), "head": g.head.map { String($0.prefix(12)) as Any } ?? NSNull(),
            "upstream": g.upstream.map { $0 as Any } ?? NSNull(), "ahead": g.ahead, "behind": g.behind, "worktree": g.linkedWorktree,
            "count": g.changes.count, "truncated": g.truncated, "filtersOff": g.filtersOff,
            "changes": g.changes.prefix(200).map { ["path": GitState.display($0.path), "code": $0.code] },
        ]
        return out
    }

    private func contextJSON(_ c: ProjectContext) -> [String: Any] {
        let dates = ISO8601DateFormatter()
        let sessions = c.sessions.map { s -> [String: Any] in
            var o: [String: Any] = ["key": s.key, "agent": s.agent, "agentName": s.agentName, "mode": s.mode, "model": s.model, "effort": s.effort,
                                    "folder": s.folder, "started": dates.string(from: s.started), "asked": s.asked, "said": s.said, "files": s.files]
            if let id = s.agentSession { o["agentSession"] = id }
            if let e = s.ended { o["ended"] = dates.string(from: e) }
            if let to = s.handedTo { o["handedTo"] = to }
            return o
        }
        let handoffs = c.handoffs.map { x -> [String: Any] in
            var o: [String: Any] = ["at": dates.string(from: x.at), "to": x.to, "provider": x.provider, "billing": x.billing, "mode": x.mode,
                                    "text": x.text, "outcome": x.outcome, "check": x.check]
            if let from = x.from { o["from"] = from }
            return o
        }
        return ["root": c.root, "name": c.name, "enabled": c.enabled, "notes": c.notes, "taskRev": c.taskRev,
                "tasks": c.tasks.map { ["text": $0.text, "state": $0.state, "by": $0.by] }, "sessions": sessions, "handoffs": handoffs]
    }

    private func export(_ root: String, _ git: GitState?, _ reply: @escaping (Any?, String?) -> Void) {
        let c = store.context(root)
        let text = c.markdown(git: git, home: home)
        let name = c.name.replacingOccurrences(of: "/", with: "-") + " context.md"
        func write(_ url: URL) {
            do {
                try Data(text.utf8).write(to: url, options: .atomic)
                reply(["path": url.path], nil)
            } catch { reply(nil, "The file could not be written.") }
        }
        if let exportFolder { write(exportFolder.appendingPathComponent(name)); return }
        guard let window else { reply(nil, "There is no window to ask in."); return }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = name
        panel.message = "Save this project's context as a document."
        panel.beginSheetModal(for: window) { resp in
            if resp == .OK, let url = panel.url { write(url) } else { reply(["path": NSNull()], nil) }
        }
    }

    // MARK: A handoff

    /// Reads the project and puts a draft together. Nothing is sent, and nothing is started.
    private func prepare(_ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        let from = b["from"] as? Int
        let to = b["to"] as? String ?? ""
        let folder = from.flatMap { sessionFolder?($0) } ?? SessionHost.folder(b["cwd"] as? String)
        read(folder) { [weak self] r in
            guard let self else { return }
            // No answer from git: the project is not known, so nothing kept is offered.
            let stored = self.on && r.answered ? self.store.load(r.root) : nil
            var source: HandoffDraft.Source?
            if let from, let name = b["fromName"] as? String {
                source = HandoffDraft.Source(agentName: String(name.prefix(80)), mode: b["fromMode"] as? String ?? "native")
                if let l = self.live[from], let s = stored?.sessions.first(where: { $0.key == l.key }), stored?.enabled == true {
                    source = HandoffDraft.Source(agentName: s.agentName, mode: s.mode, model: s.model, hasSessionID: s.agentSession != nil,
                                                 asked: s.asked, said: s.said, files: s.files)
                }
            }
            let home = self.home
            let kept = self.on && r.answered && (stored?.enabled ?? true)
            // The filter reads every part: off the main thread.
            self.queue.async {
                let draft = HandoffDraft.build(context: stored, git: r.state, answered: r.answered, folder: folder, source: source,
                                               instructionFiles: r.files, home: home)
                DispatchQueue.main.async { reply(self.keep(draft, r, root: r.root, folder: folder, from: from, to: to, kept: kept).shown, nil) }
            }
        }
    }

    /// Keeps a draft under a new token, and says what the person is shown of it.
    private func keep(_ draft: HandoffDraft, _ r: Reading, root: String, folder: String, from: Int?, to: String, kept: Bool) -> (token: String, shown: [String: Any]) {
        let token = UUID().uuidString
        var original = [String: String]()
        for s in draft.sections { original[s.id] = s.text }
        prepared[token] = Prepared(root: root, folder: folder, from: from, to: to, before: r.print, compared: r.state != nil, draft: draft, original: original)
        order.append(token)
        // One sheet is open at a time; a run may be putting a few briefs together beside it.
        while order.count > 8 { prepared[order.removeFirst()] = nil }
        return (token, ["token": token, "intro": draft.intro, "closing": draft.closing, "removed": draft.removed, "folder": folder,
                        "sections": draft.sections.map { ["id": $0.id, "title": $0.title, "kind": $0.kind, "text": $0.text, "on": $0.on] },
                        "git": gitJSON(r.state), "noAnswer": !r.answered, "state": from.flatMap { sessionState?($0) } ?? "none",
                        "kept": kept, "limit": ProjectContext.maxHandoffText, "partLimit": ProjectContext.maxHandoffText])
    }

    /// A brief for a task of a run (ORCHESTRATION.md) is kept like a handoff: the person reads
    /// it and may change it, and what they approve is handed to its agent by its token and in
    /// no other way. `root` is the project it is recorded under; `folder` is where the agent starts.
    func keep(brief draft: HandoffDraft, root: String, folder: String, to: String, _ then: @escaping (_ token: String, _ shown: [String: Any]) -> Void) {
        read(folder) { [weak self] r in
            guard let self else { return }
            let k = self.keep(draft, r, root: root, folder: folder, from: nil, to: to, kept: true)
            then(k.token, k.shown)
        }
    }

    /// Where the agent that a kept text is for will start. Nil when the text is no longer kept.
    func folder(of token: String) -> String? { prepared[token]?.folder }

    /// Puts together the text as the person left it, and looks at the folder again: files that
    /// changed while they were reading mean something is still writing there. The text is kept
    /// here; the interface is told about it, and later names it only by its token.
    private func compose(_ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        guard let token = b["token"] as? String, var p = prepared[token], !p.taken else { reply(nil, "This handoff is no longer open."); return }
        for edit in b["sections"] as? [[String: Any]] ?? [] {
            guard let id = edit["id"] as? String, let at = p.draft.sections.firstIndex(where: { $0.id == id }) else { continue }
            if let on = edit["on"] as? Bool { p.draft.sections[at].on = on }
            if let text = edit["text"] as? String {
                // No part is cut to fit. A handoff that is too long is refused whole: what is
                // sent is never a shortened version of what was read.
                let t = String(text.prefix(ProjectContext.maxHandoffText + 1))
                p.draft.sections[at].text = t
                p.draft.sections[at].edited = t != p.original[id]
            }
        }
        p.ready = false
        p.text = ""
        prepared[token] = p
        let draft = p.draft, before = p.before, folder = p.folder
        queue.async { [weak self] in
            let text = draft.composed()
            let holding = draft.holding()
            let secrets = Redactor.count(text)
            DispatchQueue.main.async { [weak self] in
                guard let self else { reply(nil, "This handoff is no longer open."); return }
                self.read(folder) { [weak self] r in
                    guard let self, var p = self.prepared[token], !p.taken else { reply(nil, "This handoff is no longer open."); return }
                    // A folder that could be read before and cannot be now is not "unchanged".
                    let recheck = r.state != nil || before.isEmpty
                    let moved = r.state != nil && !before.isEmpty ? GitState.differences(before, r.print) : []
                    let state = p.from.flatMap { self.sessionState?($0) } ?? "none"
                    let tooLong = text.count > ProjectContext.maxHandoffText
                    if r.state != nil { p.before = r.print }
                    p.compared = r.state != nil
                    p.text = text
                    p.ready = !tooLong && state != "working" && state != "needs"
                    self.prepared[token] = p
                    reply(["length": text.count, "tooLong": tooLong, "secrets": secrets, "secretsIn": holding, "moved": Array(moved.prefix(12)),
                           "recheck": recheck, "state": state], nil)
                }
            }
        }
    }

    /// The ways a switch can end with the new agent holding the text.
    private static let handed: Set<String> = ["delivered", "started", "unconfirmed", "unseen"]

    /// The switch ended, one way or the other. The folder is looked at once more, and what
    /// happened goes into the project's record.
    private func done(_ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        guard let token = b["token"] as? String, let p = prepared[token] else { reply(nil, "This handoff is no longer open."); return }
        prepared[token] = nil
        order.removeAll { $0 == token }
        let result = b["result"] as? String ?? "failed"
        let ok = Self.handed.contains(result)
        // A try that did not go through leaves no session behind in the project's record.
        if !ok, let session = b["session"] as? Int { forget(session) }
        let home = self.home
        read(p.folder) { [weak self] r in
            guard let self else { return }
            let compared = r.state != nil && p.compared
            let changed = compared ? GitState.differences(p.before, r.print) : []
            let check: String
            if r.state == nil {
                check = r.answered ? "The folder is not a git repository, so its files were not compared."
                                   : "Git gave no answer, so the folder's files were not compared."
            } else if !p.compared {
                check = "Git gave no answer before the switch, so the folder's files were not compared."
            } else if changed.isEmpty {
                check = "The working folder was the same after the switch as when you approved it."
            } else {
                let names = changed.prefix(12).map(GitState.display).joined(separator: ", ")
                check = "These changed after you approved the handoff: \(names). The new agent may have changed them itself."
            }
            let to = String((b["to"] as? String ?? "").prefix(80))
            // Why it failed can hold an agent's own words: filtered like everything that is kept.
            let outcome = ok ? result : Redactor.bounded(b["error"] as? String ?? "not handed over", max: 300, home: home)
            if self.on {
                self.store.record(p.root) { c in
                    var fromName: String?
                    if let from = p.from, let l = self.live[from], let at = c.sessions.firstIndex(where: { $0.key == l.key }) {
                        fromName = c.sessions[at].agentName
                        if ok { c.sessions[at].handedTo = to }
                    }
                    c.handoffs.append(.init(at: Date(), from: fromName ?? (b["fromName"] as? String), to: to, provider: b["provider"] as? String ?? "",
                                            billing: b["billing"] as? String ?? "", mode: b["mode"] as? String ?? "",
                                            text: String(p.text.prefix(ProjectContext.maxHandoffText)), outcome: outcome, check: check))
                }
            }
            reply(["changed": Array(changed.prefix(12).map(GitState.display)), "check": check, "compared": compared, "saved": !self.store.writeFailed], nil)
        }
    }
}
