import Foundation
import CryptoKit

/// What Okkutsu remembers about one project, on this Mac only (CONTINUITY.md). It belongs to no
/// agent: it is what lets the person move from one agent to another without explaining the
/// project again. The person can read, edit, clear, export and switch off all of it.
///
/// What git says (branch, changed files) is not kept here. It is read fresh each time it is
/// shown or handed over, so it is never stale.
public struct ProjectContext: Codable, Equatable, Sendable {
    public struct TaskItem: Codable, Equatable, Sendable {
        public var text: String
        /// "pending", "current" or "done".
        public var state: String
        /// "you", or the name of the agent whose plan it came from.
        public var by: String

        public init(text: String, state: String, by: String) { self.text = text; self.state = state; self.by = by }
    }

    /// One agent session that worked in this project.
    public struct Session: Codable, Equatable, Sendable {
        /// Okkutsu's own name for this record.
        public var key: String
        /// Catalog id.
        public var agent: String
        public var agentName: String
        /// "native" or "unified".
        public var mode: String
        /// The agent's own id for the session: what its resume needs.
        public var agentSession: String?
        public var model: String
        public var effort: String
        public var folder: String
        public var started: Date
        public var ended: Date?
        /// The person's latest messages to it, newest last. Only a Unified conversation has these:
        /// what is typed into an agent's own terminal is not read.
        public var asked: [String]
        /// Its last reply, as it wrote it. Nobody checked it.
        public var said: String
        /// Files it reported changing.
        public var files: [String]
        /// The agent the project was handed to from here.
        public var handedTo: String?

        public init(key: String, agent: String, agentName: String, mode: String, agentSession: String?, model: String, effort: String,
                    folder: String, started: Date) {
            self.key = key; self.agent = agent; self.agentName = agentName; self.mode = mode; self.agentSession = agentSession
            self.model = model; self.effort = effort; self.folder = folder; self.started = started
            asked = []; said = ""; files = []
        }
    }

    public struct Handoff: Codable, Equatable, Sendable {
        public var at: Date
        /// The agent handed over from, when there was one.
        public var from: String?
        public var to: String
        public var provider: String
        public var billing: String
        public var mode: String
        /// Exactly what was sent.
        public var text: String
        /// "delivered", or why it was not.
        public var outcome: String
        /// What the check of the working folder found after the new agent was ready.
        public var check: String

        public init(at: Date, from: String?, to: String, provider: String, billing: String, mode: String, text: String, outcome: String, check: String) {
            self.at = at; self.from = from; self.to = to; self.provider = provider; self.billing = billing; self.mode = mode
            self.text = text; self.outcome = outcome; self.check = check
        }
    }

    /// A part of the notes the person keeps.
    public struct Section: Equatable, Sendable {
        public let id: String
        public let title: String
        public let hint: String
    }

    public static let sections: [Section] = [
        Section(id: "objectives", title: "What this project is for", hint: "The goal, in a few sentences."),
        Section(id: "requirements", title: "What you asked for", hint: "Requirements an agent has to keep to."),
        Section(id: "decisions", title: "Decisions", hint: "Choices already made about how it is built, and why."),
        Section(id: "instructions", title: "Instructions for agents", hint: "How you want the work done here."),
        Section(id: "defects", title: "Known problems", hint: "What is broken or unfinished."),
        Section(id: "tests", title: "Tests and what was verified", hint: "How to run the tests, what passed, what was checked by hand."),
    ]

    public static let maxNote = 16 * 1024
    public static let maxTasks = 200
    public static let maxSessions = 50
    public static let maxHandoffs = 30
    public static let maxHandoffText = 48_000
    public static let maxAsked = 5
    public static let maxWords = 2000
    public static let maxFiles = 200

    public var version = 1
    /// The repository's top folder, or the folder that was opened when it is not a repository.
    public var root: String
    public var name: String
    /// Off: nothing more is recorded for this project and nothing of it is offered in a handoff.
    public var enabled = true
    /// The person's notes, by section id.
    public var notes: [String: String] = [:]
    public var tasks: [TaskItem] = []
    public var sessions: [Session] = []
    public var handoffs: [Handoff] = []
    public var updated = Date(timeIntervalSince1970: 0)

    public init(root: String) {
        self.root = root
        name = root == "/" ? "/" : (root as NSString).lastPathComponent
    }

    /// True when there is nothing in it worth keeping in a file.
    public var isEmpty: Bool {
        enabled && notes.values.allSatisfy { $0.isEmpty } && tasks.isEmpty && sessions.isEmpty && handoffs.isEmpty
    }

    /// Keeps everything within its limits.
    public mutating func tidy() {
        for (key, value) in notes {
            if Self.sections.contains(where: { $0.id == key }) { notes[key] = String(value.prefix(Self.maxNote)) } else { notes[key] = nil }
        }
        tasks = tasks.prefix(Self.maxTasks).compactMap { t -> TaskItem? in
            let text = t.text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !text.isEmpty else { return nil }
            return TaskItem(text: String(text.prefix(500)), state: ["pending", "current", "done"].contains(t.state) ? t.state : "pending",
                        by: String(t.by.prefix(80)))
        }
        if sessions.count > Self.maxSessions { sessions.removeFirst(sessions.count - Self.maxSessions) }
        if handoffs.count > Self.maxHandoffs { handoffs.removeFirst(handoffs.count - Self.maxHandoffs) }
    }

    /// An agent's plan takes the place of the tasks that came from that agent before. The
    /// person's own tasks are not touched.
    public mutating func setPlan(_ plan: [(String, String)], by agent: String) {
        tasks.removeAll { $0.by == agent }
        for (text, status) in plan {
            let state = status == "completed" ? "done" : (status == "in_progress" ? "current" : "pending")
            tasks.append(TaskItem(text: text, state: state, by: agent))
        }
        tidy()
    }

    /// Everything kept, as a document for the person. `git` adds what the repository says now.
    public func markdown(git: GitState?, home: String) -> String {
        func short(_ p: String) -> String {
            guard !home.isEmpty, p == home || p.hasPrefix(home + "/") else { return p }
            return "~" + String(p.dropFirst(home.count))
        }
        let dates = ISO8601DateFormatter()
        var out = ["# \(name)", "", "Project context kept by Okkutsu Terminal on this Mac.", "", "Folder: \(short(root))"]
        if let git {
            out.append("Branch: \(git.branch ?? "none (detached)")")
            out.append("Uncommitted changes: \(git.changes.count)\(git.truncated ? " or more" : "")")
        }
        for s in Self.sections {
            guard let text = notes[s.id], !text.isEmpty else { continue }
            out += ["", "## \(s.title)", "", text]
        }
        if !tasks.isEmpty {
            out += ["", "## Tasks", ""]
            for t in tasks {
                var line = t.state == "done" ? "- [x] " : "- [ ] "
                line += t.text
                if t.state == "current" { line += " (in progress)" }
                if t.by != "you" { line += " (from \(t.by))" }
                out.append(line)
            }
        }
        if !sessions.isEmpty {
            out += ["", "## Agent sessions", ""]
            for s in sessions {
                var line = "- \(dates.string(from: s.started)): \(s.agentName), \(s.mode == "unified" ? "Unified" : "Native") Mode"
                if !s.model.isEmpty { line += ", model \(s.model)" }
                if let id = s.agentSession { line += ", its session id \(id)" }
                if let to = s.handedTo { line += ", handed over to \(to)" }
                out.append(line)
            }
        }
        if !handoffs.isEmpty {
            out += ["", "## Handoffs", ""]
            for hnd in handoffs {
                let who = hnd.from.map { $0 + " to " + hnd.to } ?? "to " + hnd.to
                out.append("### \(dates.string(from: hnd.at)): \(who) (\(hnd.provider), \(hnd.billing))")
                out += ["", "Outcome: \(hnd.outcome). \(hnd.check)", "", "```", hnd.text, "```", ""]
            }
        }
        return out.joined(separator: "\n") + "\n"
    }
}

/// The project contexts, one small JSON file each. No database: a project's context is a few
/// kilobytes that are read and written whole.
public final class ContinuityStore {
    /// Nil keeps everything in memory only (tests, self-test runs).
    public let directory: URL?
    private var cache: [String: ProjectContext] = [:]

    public init(directory: URL?) { self.directory = directory }

    /// The file's name says nothing about the project: it is made from the folder's path.
    public static func fileName(root: String) -> String {
        SHA256.hash(data: Data(root.utf8)).prefix(12).map { String(format: "%02x", $0) }.joined() + ".json"
    }

    private func url(_ root: String) -> URL? { directory?.appendingPathComponent(Self.fileName(root: root)) }

    public func load(_ root: String) -> ProjectContext? {
        if let c = cache[root] { return c }
        guard let url = url(root), let data = try? Data(contentsOf: url) else { return nil }
        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .iso8601
        guard let c = try? dec.decode(ProjectContext.self, from: data), c.root == root else { return nil }
        cache[root] = c
        return c
    }

    /// The project's context, or an empty one. An empty one is not written until it holds something.
    public func context(_ root: String) -> ProjectContext { load(root) ?? ProjectContext(root: root) }

    /// Changes a project's context and keeps the result.
    @discardableResult
    public func update(_ root: String, at date: Date = Date(), _ change: (inout ProjectContext) -> Void) -> ProjectContext {
        var c = context(root)
        change(&c)
        c.tidy()
        c.updated = date
        cache[root] = c
        write(c)
        return c
    }

    /// Something Okkutsu noticed by itself. Dropped when the project's context is switched off.
    public func record(_ root: String, at date: Date = Date(), _ change: (inout ProjectContext) -> Void) {
        guard context(root).enabled else { return }
        update(root, at: date, change)
    }

    /// Forgets a project. Its "off" switch is the one thing kept, so it stays off.
    public func clear(_ root: String) {
        let off = !context(root).enabled
        cache[root] = nil
        if let url = url(root) { try? FileManager.default.removeItem(at: url) }
        if off { update(root) { $0.enabled = false } }
    }

    public func clearAll() {
        cache.removeAll()
        guard let directory, let files = try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil) else { return }
        for f in files where f.pathExtension == "json" { try? FileManager.default.removeItem(at: f) }
    }

    private func write(_ c: ProjectContext) {
        guard let directory, let url = url(c.root) else { return }
        if c.isEmpty { try? FileManager.default.removeItem(at: url); return }
        let enc = JSONEncoder()
        enc.dateEncodingStrategy = .iso8601
        enc.outputFormatting = [.prettyPrinted, .sortedKeys]
        guard let data = try? enc.encode(c) else { return }
        // Only the person's own account may read it: notes about a project can be private.
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        try? data.write(to: url, options: .atomic)
        try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
    }
}
