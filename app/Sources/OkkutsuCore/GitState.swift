import Foundation

/// What git says about a folder. It is only ever read: no lock is taken, nothing is written, and
/// no program the repository names is run (SECURITY.md, "Reading a repository").
public struct GitState: Equatable, Sendable {
    public struct Change: Equatable, Sendable {
        /// Relative to the repository's top folder.
        public var path: String
        /// The two letters git prints: " M", "A ", "??", "UU" and so on.
        public var code: String
        /// A renamed file's earlier path.
        public var from: String?

        public init(path: String, code: String, from: String? = nil) {
            self.path = path; self.code = code; self.from = from
        }
    }

    /// The repository's top folder.
    public var root: String
    /// Nil when no branch is checked out.
    public var branch: String?
    /// The commit that is checked out. Nil in a repository with no commit yet.
    public var head: String?
    public var upstream: String?
    public var ahead = 0
    public var behind = 0
    /// One of several working folders of the same repository (`git worktree`).
    public var linkedWorktree = false
    public var changes: [Change] = []
    /// There were more changes than were read.
    public var truncated = false

    public init(root: String) { self.root = root }

    public static let maxChanges = 2000

    /// Reads `git status --porcelain=v2 --branch -z`.
    public static func parse(status: Data, root: String, limit: Int = maxChanges) -> GitState {
        var state = GitState(root: root)
        let records = status.split(separator: 0, omittingEmptySubsequences: true).map { String(decoding: $0, as: UTF8.self) }
        var i = 0
        while i < records.count {
            let r = records[i]
            i += 1
            if r.hasPrefix("# ") {
                let words = r.dropFirst(2).split(separator: " ", maxSplits: 1).map(String.init)
                guard words.count == 2 else { continue }
                switch words[0] {
                case "branch.oid": state.head = words[1] == "(initial)" ? nil : words[1]
                case "branch.head": state.branch = words[1] == "(detached)" ? nil : words[1]
                case "branch.upstream": state.upstream = words[1]
                case "branch.ab":
                    for w in words[1].split(separator: " ") {
                        if w.hasPrefix("+") { state.ahead = Int(w.dropFirst()) ?? 0 }
                        if w.hasPrefix("-") { state.behind = Int(w.dropFirst()) ?? 0 }
                    }
                default: break
                }
                continue
            }
            var change: Change?
            let kind: Character = r.first ?? " "
            switch kind {
            case "1":
                let f = r.split(separator: " ", maxSplits: 8, omittingEmptySubsequences: false)
                if f.count == 9 { change = Change(path: String(f[8]), code: Self.code(f[1])) }
            case "2":
                let f = r.split(separator: " ", maxSplits: 9, omittingEmptySubsequences: false)
                // The earlier path is the next record.
                let from = i < records.count ? records[i] : nil
                i += 1
                if f.count == 10 { change = Change(path: String(f[9]), code: Self.code(f[1]), from: from) }
            case "u":
                let f = r.split(separator: " ", maxSplits: 10, omittingEmptySubsequences: false)
                if f.count == 11 { change = Change(path: String(f[10]), code: Self.code(f[1])) }
            case "?":
                change = Change(path: String(r.dropFirst(2)), code: "??")
            default:
                break
            }
            guard let change else { continue }
            if state.changes.count < limit { state.changes.append(change) } else { state.truncated = true }
        }
        return state
    }

    /// Porcelain v2 writes an unchanged side as ".". The older, familiar form uses a space.
    private static func code(_ xy: Substring) -> String { xy.replacingOccurrences(of: ".", with: " ") }

    /// The state as lines that can be compared later: the commit, the branch, and every changed
    /// file with its size and the time it was last written. Two equal lists mean nothing in the
    /// working folder was added, removed or rewritten in between.
    public func fingerprint(fileManager: FileManager = .default) -> [String] {
        var lines = ["head \(head ?? "-")", "branch \(branch ?? "-")"]
        for c in changes {
            let attrs = try? fileManager.attributesOfItem(atPath: (root as NSString).appendingPathComponent(c.path))
            let size = (attrs?[.size] as? NSNumber)?.int64Value ?? -1
            let time = (attrs?[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0
            lines.append("\(c.code) \(c.path) \(size) \(Int64(time * 1000))")
        }
        return lines
    }

    /// The files whose lines differ between two fingerprints, and whether the commit or branch does.
    public static func differences(_ a: [String], _ b: [String]) -> [String] {
        func name(_ line: String) -> String {
            if line.hasPrefix("head ") { return "the checked out commit" }
            if line.hasPrefix("branch ") { return "the branch" }
            // "XY path size time": the path may hold spaces, the last two fields do not.
            let rest = line.dropFirst(3)
            let parts = rest.split(separator: " ", omittingEmptySubsequences: false)
            return parts.count > 2 ? parts.dropLast(2).joined(separator: " ") : String(rest)
        }
        let before = Set(a), after = Set(b)
        var out = [String]()
        for line in a where !after.contains(line) { let n = name(line); if !out.contains(n) { out.append(n) } }
        for line in b where !before.contains(line) { let n = name(line); if !out.contains(n) { out.append(n) } }
        return out
    }
}

/// Runs git to read a folder. Every call is read-only.
public enum Git {
    /// Finds git on the person's PATH. `/usr/bin/git` on a Mac without developer tools is a
    /// stand-in that opens an install window: it is only used when the tools are there.
    public static func locate(path: String, fileManager: FileManager = .default) -> String? {
        for dir in path.split(separator: ":") where dir.hasPrefix("/") {
            let candidate = "\(dir)/git"
            guard fileManager.isExecutableFile(atPath: candidate) else { continue }
            if candidate == "/usr/bin/git", !developerToolsInstalled(fileManager) { continue }
            return candidate
        }
        return nil
    }

    static func developerToolsInstalled(_ fileManager: FileManager) -> Bool {
        if fileManager.isExecutableFile(atPath: "/Library/Developer/CommandLineTools/usr/bin/git") { return true }
        guard let out = run("/usr/bin/xcode-select", in: "/", ["-p"], timeout: 3),
              let dir = String(data: out, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines), !dir.isEmpty else { return false }
        return fileManager.isExecutableFile(atPath: dir + "/usr/bin/git")
    }

    /// What every call starts with. A repository's own settings can name programs for git to
    /// run (a file-watching helper, for one); these switch that off for the call.
    static let guards = ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null"]

    /// Runs a program and gives back what it printed, or nil when it failed, printed more than
    /// `limit` bytes, or took longer than `timeout`. Blocks: call it off the main thread.
    public static func run(_ program: String, in directory: String, _ arguments: [String], limit: Int = 8 << 20,
                           timeout: TimeInterval = 8) -> Data? {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: program)
        p.arguments = arguments
        p.currentDirectoryURL = URL(fileURLWithPath: directory)
        var env = ["PATH": "/usr/bin:/bin", "LC_ALL": "C", "GIT_OPTIONAL_LOCKS": "0", "GIT_TERMINAL_PROMPT": "0", "GIT_PAGER": "cat"]
        let own = ProcessInfo.processInfo.environment
        for key in ["HOME", "USER", "TMPDIR", "DEVELOPER_DIR"] { if let v = own[key] { env[key] = v } }
        p.environment = env
        let out = Pipe()
        p.standardOutput = out
        p.standardError = FileHandle.nullDevice
        p.standardInput = FileHandle.nullDevice
        do { try p.run() } catch { return nil }
        // Held weakly: the timer must not keep the process, and its pipe, alive until it fires.
        let late = DispatchWorkItem { [weak p] in if let p, p.isRunning { p.terminate() } }
        DispatchQueue.global().asyncAfter(deadline: .now() + timeout, execute: late)
        var data = Data()
        let handle = out.fileHandleForReading
        while true {
            let chunk = handle.availableData
            if chunk.isEmpty { break }
            data.append(chunk)
            if data.count > limit { p.terminate(); break }
        }
        p.waitUntilExit()
        late.cancel()
        try? handle.close()
        guard p.terminationReason == .exit, p.terminationStatus == 0, data.count <= limit else { return nil }
        return data
    }

    /// The top folder of the repository `folder` is in, or nil when it is in none.
    public static func root(git: String, folder: String) -> String? {
        guard let out = run(git, in: folder, guards + ["rev-parse", "--show-toplevel"], timeout: 4),
              let line = String(data: out, encoding: .utf8)?.split(separator: "\n").first, line.hasPrefix("/") else { return nil }
        return String(line)
    }

    /// The state of the repository `folder` is in, or nil when it is in none or git gave no answer.
    public static func state(git: String, folder: String) -> GitState? {
        guard let root = root(git: git, folder: folder) else { return nil }
        // A changed file inside a nested repository is not looked into: that would run git there.
        guard let status = run(git, in: root, guards + ["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=normal",
                                                        "--ignore-submodules=dirty"]) else { return nil }
        var state = GitState.parse(status: status, root: root)
        if let dirs = run(git, in: root, guards + ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"], timeout: 4),
           let text = String(data: dirs, encoding: .utf8) {
            let lines = text.split(separator: "\n")
            if lines.count == 2 { state.linkedWorktree = lines[0] != lines[1] }
        }
        return state
    }
}
