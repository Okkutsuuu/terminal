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
    /// Conversations whose next message is a handoff, which is not kept as something "asked".
    private var handoffNext = Set<Int>()

    private struct Prepared {
        let root: String
        let folder: String
        let from: Int?
        var before: [String]
        var draft: HandoffDraft
        var text = ""
    }
    private var prepared: [String: Prepared] = [:]
    private var order: [String] = []

    static let instructionFiles = ["AGENTS.md", "CLAUDE.md", "GEMINI.md"]

    init(store: ContinuityStore, settings: SettingsStore) {
        self.store = store
        self.settings = settings
    }

    private var on: Bool { settings.bool("continuity.enabled") }

    // MARK: Reading the repository

    private struct Reading {
        var state: GitState?
        var root: String
        var files: [String]
        var print: [String]
    }

    /// Reads what git says about a folder, on the queue, and comes back on the main thread.
    private func read(_ folder: String, _ then: @escaping (Reading) -> Void) {
        let path = searchPath
        queue.async {
            let state = self.program(path).flatMap { Git.state(git: $0, folder: folder) }
            let root = state?.root ?? folder
            let files = ContinuityHost.instructionFiles.filter { FileManager.default.fileExists(atPath: root + "/" + $0) }
            let reading = Reading(state: state, root: root, files: files, print: state?.fingerprint() ?? [])
            DispatchQueue.main.async { then(reading) }
        }
    }

    private func rootOf(_ folder: String, _ then: @escaping (String) -> Void) {
        let path = searchPath
        queue.async {
            let root = self.program(path).flatMap { Git.root(git: $0, folder: folder) } ?? folder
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
    /// anything that looks like a secret taken out.
    func turn(_ id: Int, agentName: String, _ t: UnifiedSession.Turn) {
        let isHandoff = handoffNext.remove(id) != nil
        let home = self.home
        change(id) { c, at in
            let asked = t.asked.trimmingCharacters(in: .whitespacesAndNewlines)
            if !asked.isEmpty, !isHandoff {
                c.sessions[at].asked.append(Redactor.redact(String(asked.prefix(ProjectContext.maxWords)), home: home).text)
                let extra = c.sessions[at].asked.count - ProjectContext.maxAsked
                if extra > 0 { c.sessions[at].asked.removeFirst(extra) }
            }
            if !t.said.isEmpty { c.sessions[at].said = Redactor.redact(String(t.said.prefix(ProjectContext.maxWords)), home: home).text }
            for f in t.files where !c.sessions[at].files.contains(f) { c.sessions[at].files.append(f) }
            let more = c.sessions[at].files.count - ProjectContext.maxFiles
            if more > 0 { c.sessions[at].files.removeFirst(more) }
            if !t.plan.isEmpty { c.setPlan(t.plan, by: agentName) }
        }
    }

    /// The next message to this conversation is a handoff.
    func handoffComes(_ id: Int) { handoffNext.insert(id) }

    func sessionEnded(_ id: Int) {
        change(id) { c, at in c.sessions[at].ended = Date() }
        // A session that ends before its record exists is taken off the list once it does.
        if starting.contains(id) { endedEarly.insert(id) }
        live[id] = nil
        handoffNext.remove(id)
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
            let c = store.update(root) { c in
                if let on = b["enabled"] as? Bool { c.enabled = on }
                if let notes = b["notes"] as? [String: String] { for (k, v) in notes { c.notes[k] = v } }
                if let tasks = b["tasks"] as? [[String: Any]] {
                    c.tasks = tasks.map { ProjectContext.TaskItem(text: $0["text"] as? String ?? "", state: $0["state"] as? String ?? "pending", by: $0["by"] as? String ?? "you") }
                }
            }
            reply(["context": contextJSON(c)], nil)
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
        let c = store.context(r.root)
        var open = [String: Int]()
        for (id, l) in live where l.root == r.root { open[l.key] = id }
        return ["on": on, "root": r.root, "folder": folder, "git": gitJSON(r.state), "files": r.files, "context": contextJSON(c), "open": open,
                "sections": ProjectContext.sections.map { ["id": $0.id, "title": $0.title, "hint": $0.hint] }]
    }

    private func gitJSON(_ g: GitState?) -> Any {
        guard let g else { return NSNull() }
        let out: [String: Any] = [
            "branch": g.branch.map { $0 as Any } ?? NSNull(), "head": g.head.map { String($0.prefix(12)) as Any } ?? NSNull(),
            "upstream": g.upstream.map { $0 as Any } ?? NSNull(), "ahead": g.ahead, "behind": g.behind, "worktree": g.linkedWorktree,
            "count": g.changes.count, "truncated": g.truncated,
            "changes": g.changes.prefix(200).map { ["path": $0.path, "code": $0.code] },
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
        return ["root": c.root, "name": c.name, "enabled": c.enabled, "notes": c.notes,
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
        let folder = from.flatMap { sessionFolder?($0) } ?? SessionHost.folder(b["cwd"] as? String)
        read(folder) { [weak self] r in
            guard let self else { return }
            let stored = self.on ? self.store.load(r.root) : nil
            var source: HandoffDraft.Source?
            if let from, let name = b["fromName"] as? String {
                source = HandoffDraft.Source(agentName: name, mode: b["fromMode"] as? String ?? "native")
                if let l = self.live[from], let s = stored?.sessions.first(where: { $0.key == l.key }), stored?.enabled == true {
                    source = HandoffDraft.Source(agentName: s.agentName, mode: s.mode, model: s.model, hasSessionID: s.agentSession != nil,
                                   asked: s.asked, said: s.said, files: s.files)
                }
            }
            let draft = HandoffDraft.build(context: stored, git: r.state, folder: folder, source: source, instructionFiles: r.files, home: self.home)
            let token = UUID().uuidString
            self.prepared[token] = Prepared(root: r.root, folder: folder, from: from, before: r.print, draft: draft)
            self.order.append(token)
            while self.order.count > 4 { self.prepared[self.order.removeFirst()] = nil }
            reply(["token": token, "intro": draft.intro, "closing": draft.closing, "removed": draft.removed, "folder": folder,
                   "sections": draft.sections.map { ["id": $0.id, "title": $0.title, "kind": $0.kind, "text": $0.text, "on": $0.on] },
                   "git": self.gitJSON(r.state), "state": from.flatMap { self.sessionState?($0) } ?? "none",
                   "kept": stored?.enabled == true, "limit": ProjectContext.maxHandoffText], nil)
        }
    }

    /// Puts together the text as the person left it, and looks at the folder again: files that
    /// changed while they were reading mean something is still writing there.
    private func compose(_ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        guard let token = b["token"] as? String, var p = prepared[token] else { reply(nil, "This handoff is no longer open."); return }
        for edit in b["sections"] as? [[String: Any]] ?? [] {
            guard let id = edit["id"] as? String, let at = p.draft.sections.firstIndex(where: { $0.id == id }) else { continue }
            if let on = edit["on"] as? Bool { p.draft.sections[at].on = on }
            if let text = edit["text"] as? String { p.draft.sections[at].text = String(text.prefix(ProjectContext.maxNote)) }
        }
        let text = p.draft.composed()
        p.text = text
        prepared[token] = p
        let before = p.before
        read(p.folder) { [weak self] r in
            guard let self, var p = self.prepared[token] else { reply(nil, "This handoff is no longer open."); return }
            let moved = GitState.differences(before, r.print)
            p.before = r.print
            self.prepared[token] = p
            reply(["text": text, "length": text.count, "tooLong": text.count > ProjectContext.maxHandoffText, "secrets": Redactor.count(text),
                   "moved": Array(moved.prefix(12)), "state": p.from.flatMap { self.sessionState?($0) } ?? "none"], nil)
        }
    }

    /// The switch ended, one way or the other. The folder is looked at once more, and what
    /// happened goes into the project's record.
    private func done(_ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        guard let token = b["token"] as? String, let p = prepared[token] else { reply(nil, "This handoff is no longer open."); return }
        prepared[token] = nil
        order.removeAll { $0 == token }
        let ok = b["ok"] as? Bool ?? false
        read(p.folder) { [weak self] r in
            guard let self else { return }
            let changed = GitState.differences(p.before, r.print)
            let check = r.state == nil ? "The folder is not a git repository, so its files were not compared."
                : changed.isEmpty ? "The working folder was the same after the switch as before it."
                : "These changed during the switch: \(changed.prefix(12).joined(separator: ", "))."
            let to = b["to"] as? String ?? ""
            if self.on {
                self.store.record(p.root) { c in
                    var fromName: String?
                    if let from = p.from, let l = self.live[from], let at = c.sessions.firstIndex(where: { $0.key == l.key }) {
                        fromName = c.sessions[at].agentName
                        if ok { c.sessions[at].handedTo = to }
                    }
                    c.handoffs.append(.init(at: Date(), from: fromName ?? (b["fromName"] as? String), to: to, provider: b["provider"] as? String ?? "",
                                            billing: b["billing"] as? String ?? "", mode: b["mode"] as? String ?? "",
                                            text: String(p.text.prefix(ProjectContext.maxHandoffText)),
                                            outcome: ok ? "delivered" : String((b["error"] as? String ?? "not delivered").prefix(300)), check: check))
                }
            }
            reply(["changed": Array(changed.prefix(12)), "check": check, "compared": r.state != nil], nil)
        }
    }
}
