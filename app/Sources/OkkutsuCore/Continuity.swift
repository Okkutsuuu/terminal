import Foundation
import CryptoKit

private extension KeyedDecodingContainer {
    /// A field that is missing, or holds something other than expected, reads as `fallback`: a
    /// file written by another version of Okkutsu is read as far as it is understood, and is
    /// never thrown away because of one field.
    func read<T: Decodable>(_ key: Key, _ fallback: T) -> T { (try? decodeIfPresent(T.self, forKey: key)) ?? fallback }
    func maybe<T: Decodable>(_ key: Key) -> T? { try? decodeIfPresent(T.self, forKey: key) }
}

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

        public init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            text = c.read(.text, "")
            state = c.read(.state, "pending")
            by = c.read(.by, "you")
        }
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

        public init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            key = c.read(.key, UUID().uuidString)
            agent = c.read(.agent, "")
            agentName = c.read(.agentName, "")
            mode = c.read(.mode, "native")
            agentSession = c.maybe(.agentSession)
            model = c.read(.model, "")
            effort = c.read(.effort, "")
            folder = c.read(.folder, "")
            started = c.read(.started, Date(timeIntervalSince1970: 0))
            ended = c.maybe(.ended)
            asked = c.read(.asked, [])
            said = c.read(.said, "")
            files = c.read(.files, [])
            handedTo = c.maybe(.handedTo)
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
        /// "delivered": the agent took the message (a conversation). "started": the agent was
        /// started with it as its first message (its own terminal interface). Anything else
        /// says why it did not get that far.
        public var outcome: String
        /// What the check of the working folder found after the new agent was ready.
        public var check: String

        public init(at: Date, from: String?, to: String, provider: String, billing: String, mode: String, text: String, outcome: String, check: String) {
            self.at = at; self.from = from; self.to = to; self.provider = provider; self.billing = billing; self.mode = mode
            self.text = text; self.outcome = outcome; self.check = check
        }

        public init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            at = c.read(.at, Date(timeIntervalSince1970: 0))
            from = c.maybe(.from)
            to = c.read(.to, "")
            provider = c.read(.provider, "")
            billing = c.read(.billing, "")
            mode = c.read(.mode, "")
            text = c.read(.text, "")
            outcome = c.read(.outcome, "")
            check = c.read(.check, "")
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
    /// A file's path is never longer than this on a Mac.
    public static let maxPath = 1024
    public static let maxTask = 500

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
    /// Goes up each time the tasks change, so a list the person edited is not written over a
    /// newer one (an agent's plan that arrived meanwhile).
    public var taskRev = 0

    public init(root: String) {
        self.root = root
        name = root == "/" ? "/" : (root as NSString).lastPathComponent
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        // Without its folder it is not a project's context at all.
        root = try c.decode(String.self, forKey: .root)
        version = c.read(.version, 1)
        name = c.read(.name, root == "/" ? "/" : (root as NSString).lastPathComponent)
        enabled = c.read(.enabled, true)
        notes = c.read(.notes, [:])
        tasks = c.read(.tasks, [])
        sessions = c.read(.sessions, [])
        handoffs = c.read(.handoffs, [])
        updated = c.read(.updated, Date(timeIntervalSince1970: 0))
        taskRev = c.read(.taskRev, 0)
    }

    /// True when there is nothing in it worth keeping in a file.
    public var isEmpty: Bool {
        enabled && notes.values.allSatisfy { $0.isEmpty } && tasks.isEmpty && sessions.isEmpty && handoffs.isEmpty
    }

    private static func cut(_ s: String, _ max: Int) -> String { s.count > max ? String(s.prefix(max)) : s }

    /// Keeps everything within its limits: every list and every text has one, whoever wrote it.
    public mutating func tidy() {
        name = Self.cut(HandoffDraft.flat(name), 200)
        for (key, value) in notes {
            if Self.sections.contains(where: { $0.id == key }) { notes[key] = Self.cut(value, Self.maxNote) } else { notes[key] = nil }
        }
        tasks = tasks.prefix(Self.maxTasks).compactMap { t -> TaskItem? in
            // One line each: a task can never pass for a line of something else.
            let text = HandoffDraft.flat(t.text)
            guard !text.isEmpty else { return nil }
            return TaskItem(text: Self.cut(text, Self.maxTask), state: ["pending", "current", "done"].contains(t.state) ? t.state : "pending",
                            by: Self.cut(HandoffDraft.flat(t.by), 80))
        }
        if sessions.count > Self.maxSessions { sessions.removeFirst(sessions.count - Self.maxSessions) }
        for i in sessions.indices {
            sessions[i].key = Self.cut(sessions[i].key, 80)
            sessions[i].agent = Self.cut(sessions[i].agent, 80)
            sessions[i].agentName = Self.cut(HandoffDraft.flat(sessions[i].agentName), 80)
            sessions[i].mode = sessions[i].mode == "unified" ? "unified" : "native"
            sessions[i].agentSession = sessions[i].agentSession.map { Self.cut($0, 100) }
            sessions[i].model = Self.cut(HandoffDraft.flat(sessions[i].model), 120)
            sessions[i].effort = Self.cut(HandoffDraft.flat(sessions[i].effort), 120)
            sessions[i].folder = Self.cut(sessions[i].folder, Self.maxPath)
            sessions[i].asked = sessions[i].asked.suffix(Self.maxAsked).map { Self.cut($0, Self.maxWords) }
            sessions[i].said = Self.cut(sessions[i].said, Self.maxWords)
            sessions[i].files = Array(sessions[i].files.filter { $0.utf8.count <= Self.maxPath }.suffix(Self.maxFiles))
            sessions[i].handedTo = sessions[i].handedTo.map { Self.cut(HandoffDraft.flat($0), 80) }
        }
        if handoffs.count > Self.maxHandoffs { handoffs.removeFirst(handoffs.count - Self.maxHandoffs) }
        for i in handoffs.indices {
            handoffs[i].from = handoffs[i].from.map { Self.cut(HandoffDraft.flat($0), 80) }
            handoffs[i].to = Self.cut(HandoffDraft.flat(handoffs[i].to), 80)
            handoffs[i].provider = Self.cut(HandoffDraft.flat(handoffs[i].provider), 80)
            handoffs[i].billing = Self.cut(HandoffDraft.flat(handoffs[i].billing), 200)
            handoffs[i].mode = handoffs[i].mode == "unified" ? "unified" : "native"
            handoffs[i].text = Self.cut(handoffs[i].text, Self.maxHandoffText)
            handoffs[i].outcome = Self.cut(HandoffDraft.flat(handoffs[i].outcome), 300)
            handoffs[i].check = Self.cut(HandoffDraft.flat(handoffs[i].check), 600)
        }
    }

    /// An agent's plan takes the place of the tasks that came from that agent before. The
    /// person's own tasks are not touched.
    public mutating func setPlan(_ plan: [(String, String)], by agent: String) {
        tasks.removeAll { $0.by == agent }
        for (text, status) in plan {
            let state = status == "completed" ? "done" : (status == "in_progress" ? "current" : "pending")
            tasks.append(TaskItem(text: text, state: state, by: agent))
        }
        taskRev += 1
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
                // What is kept from a conversation in Okkutsu, so a handoff can say where things stood.
                if !s.asked.isEmpty {
                    out.append("  - Your last messages to it:")
                    for a in s.asked { out.append("    > " + a.replacingOccurrences(of: "\n", with: "\n    > ")) }
                }
                if !s.said.isEmpty {
                    out.append("  - Its last reply, which nobody checked:")
                    out.append("    > " + s.said.replacingOccurrences(of: "\n", with: "\n    > "))
                }
                if !s.files.isEmpty { out.append("  - Files it said it changed: " + s.files.map { GitState.display(short($0)) }.joined(separator: ", ")) }
            }
        }
        if !handoffs.isEmpty {
            out += ["", "## Handoffs", ""]
            for hnd in handoffs {
                let who = hnd.from.map { $0 + " to " + hnd.to } ?? "to " + hnd.to
                out.append("### \(dates.string(from: hnd.at)): \(who) (\(hnd.provider), \(hnd.billing))")
                let outcome = hnd.outcome == "delivered" ? "Delivered: the agent took the message"
                    : hnd.outcome == "started" ? "The agent was started with it as its first message" : "Not handed over: \(hnd.outcome)"
                out += ["", "\(outcome). \(hnd.check)", "", "````", hnd.text, "````", ""]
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
    /// Projects whose file could not be read. The file was set aside, not written over.
    public private(set) var unreadable = Set<String>()
    /// The last change could not be written to the disk. It is still held in memory.
    public private(set) var writeFailed = false

    /// More than a context can hold at its limits. A larger file is not one of ours.
    static let maxFileSize = 16 << 20

    public init(directory: URL?) { self.directory = directory }

    /// The file's name says nothing about the project: it is made from the folder's path.
    public static func fileName(root: String) -> String {
        SHA256.hash(data: Data(root.utf8)).prefix(12).map { String(format: "%02x", $0) }.joined() + ".json"
    }

    private func url(_ root: String) -> URL? { directory?.appendingPathComponent(Self.fileName(root: root)) }

    /// Where a file that could not be read is put.
    public static func aside(_ url: URL) -> URL { url.deletingPathExtension().appendingPathExtension("unreadable") }

    /// Reads a context as it is kept in a file. Nil when the data is not one.
    public static func decode(_ data: Data) -> ProjectContext? {
        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .iso8601
        guard var c = try? dec.decode(ProjectContext.self, from: data) else { return nil }
        c.tidy()
        return c
    }

    public func load(_ root: String) -> ProjectContext? {
        if let c = cache[root] { return c }
        guard let url = url(root), FileManager.default.fileExists(atPath: url.path) else { return nil }
        let size = ((try? FileManager.default.attributesOfItem(atPath: url.path))?[.size] as? NSNumber)?.intValue ?? 0
        if size <= Self.maxFileSize, let data = try? Data(contentsOf: url), let c = Self.decode(data), c.root == root {
            cache[root] = c
            return c
        }
        // Not written over and not deleted: it is moved aside, and the person is told.
        let aside = Self.aside(url)
        try? FileManager.default.removeItem(at: aside)
        try? FileManager.default.moveItem(at: url, to: aside)
        unreadable.insert(root)
        return nil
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
        writeFailed = !save(c)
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
        unreadable.remove(root)
        if let url = url(root) {
            try? FileManager.default.removeItem(at: url)
            try? FileManager.default.removeItem(at: Self.aside(url))
        }
        if off { update(root) { $0.enabled = false } }
    }

    /// Forgets every project. A project that was switched off stays switched off: forgetting
    /// must never start the keeping again.
    public func clearAll() {
        var off = Set(cache.values.filter { !$0.enabled }.map(\.root))
        cache.removeAll()
        unreadable.removeAll()
        if let directory, let files = try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil) {
            for f in files where f.pathExtension == "json" {
                if let data = try? Data(contentsOf: f), let c = Self.decode(data), !c.enabled { off.insert(c.root) }
            }
            for f in files where ["json", "unreadable", "new"].contains(f.pathExtension) { try? FileManager.default.removeItem(at: f) }
        }
        for root in off { update(root) { $0.enabled = false } }
    }

    /// Writes a context to its file. False when that failed.
    private func save(_ c: ProjectContext) -> Bool {
        guard let directory, let url = url(c.root) else { return true }
        if c.isEmpty {
            try? FileManager.default.removeItem(at: url)
            return !FileManager.default.fileExists(atPath: url.path)
        }
        let enc = JSONEncoder()
        enc.dateEncodingStrategy = .iso8601
        enc.outputFormatting = [.prettyPrinted, .sortedKeys]
        guard let data = try? enc.encode(c), !data.isEmpty else { return false }
        // Only the person's own account may read it: notes about a project can be private. The
        // file has that mode from the moment it exists, and takes the old one's place whole.
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let tmp = url.path + ".new"
        let fd = open(tmp, O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW, 0o600)
        guard fd >= 0 else { return false }
        fchmod(fd, 0o600)
        var ok = data.withUnsafeBytes { (buf: UnsafeRawBufferPointer) -> Bool in
            guard let base = buf.baseAddress else { return false }
            var done = 0
            while done < buf.count {
                let n = write(fd, base + done, buf.count - done)
                if n < 0 && errno == EINTR { continue }
                if n <= 0 { return false }
                done += n
            }
            return true
        }
        if close(fd) != 0 { ok = false }
        if ok { ok = rename(tmp, url.path) == 0 }
        if !ok { unlink(tmp) }
        return ok
    }
}
