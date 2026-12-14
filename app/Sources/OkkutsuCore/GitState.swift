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
    /// The repository names filter programs of its own for some files. They are not run for a
    /// reading, so a file whose time changed can be listed as changed when its content did not.
    public var filtersOff = false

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

    /// Characters that are read but not seen, or that end a line in some reader's eyes: a file's
    /// name holding one could pass for a line of its own, or hide part of itself.
    static func hidden(_ c: Unicode.Scalar) -> Bool {
        switch c.value {
        case 0..<0x20, 0x7F...0x9F, 0x00AD, 0x061C, 0x200B, 0x200E, 0x200F, 0x2028...0x202E, 0x2060...0x206F, 0xFEFF, 0xE0000...0xE007F: return true
        default: return false
        }
    }

    /// A path as it is written into text for a person or an agent: as it is, unless it holds
    /// something that could pass for another line or cannot be seen (a line end of any kind, a
    /// control character, a character that turns the text around), in which case it is written
    /// in quotes with those spelled out, the way git itself prints such names.
    public static func display(_ path: String) -> String {
        // No real path is longer than this. One that claims to be is shown by its start.
        let path = path.utf8.count > 1024 ? String(path.prefix(300)) + "…" : path
        let plain = path.unicodeScalars.allSatisfy { c in !hidden(c) && c != "\"" && c != "\\" }
        guard !plain else { return path }
        var out = "\""
        for c in path.unicodeScalars {
            switch c {
            case "\n": out += "\\n"
            case "\t": out += "\\t"
            case "\r": out += "\\r"
            case "\"": out += "\\\""
            case "\\": out += "\\\\"
            default:
                if c.value < 0x20 || c.value == 0x7F { out += "\\" + String(c.value, radix: 8) }
                else if hidden(c) { out += "\\u{" + String(c.value, radix: 16) + "}" }
                else { out.unicodeScalars.append(c) }
            }
        }
        return out + "\""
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

/// Reading from a pipe with the system's own call. `FileHandle.availableData` raises an
/// exception when a read fails, and Swift cannot catch one.
enum PipeRead {
    /// What the pipe holds now, waiting until it holds something. Empty at its end, or when it
    /// cannot be read. Only for a handle that this reader alone closes.
    static func some(_ handle: FileHandle) -> Data {
        var buffer = [UInt8](repeating: 0, count: 1 << 16)
        let fd = handle.fileDescriptor
        while true {
            let n = buffer.withUnsafeMutableBytes { read(fd, $0.baseAddress, $0.count) }
            if n > 0 { return Data(buffer[0..<n]) }
            if n < 0 && errno == EINTR { continue }
            return Data()
        }
    }
}

/// Runs git to read a folder. Every call only reads (SECURITY.md, D-033).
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
    /// run (a file-watching helper, hooks), and a folder inside a repository can be made to look
    /// like a repository of its own; these switch that off for the call.
    static let guards = ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "safe.bareRepository=explicit"]

    /// What a program answered: how it ended and what it printed.
    public struct Answer {
        public var status: Int32
        public var data: Data
    }

    private final class Box: @unchecked Sendable {
        let lock = NSLock()
        var data = Data()
    }

    /// Runs a program and gives back how it ended and what it printed, or nil when it could not
    /// be started, printed more than `limit` bytes, or took longer than `timeout`. `path` is the
    /// PATH it runs with: the person's own, so that the tools they set up for git are found.
    /// With `errors`, what it said on its error stream comes back in the same data (for telling
    /// the person why git refused something). Blocks: call it off the main thread.
    public static func launch(_ program: String, in directory: String, _ arguments: [String], path: String = "/usr/bin:/bin",
                              extra: [String: String] = [:], limit: Int = 8 << 20, timeout: TimeInterval = 8, errors: Bool = false) -> Answer? {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: program)
        p.arguments = arguments
        p.currentDirectoryURL = URL(fileURLWithPath: directory)
        // Only folders named in full: a relative one would mean "wherever git happens to be".
        let folders = path.split(separator: ":").filter { $0.hasPrefix("/") }.joined(separator: ":")
        // Nothing is fetched: git is not let near a network or a helper program for one. Git LFS,
        // where the person uses it, is told to download nothing either: a file whose content
        // would have to be fetched stays the small pointer file that git itself holds.
        var env = ["PATH": folders.isEmpty ? "/usr/bin:/bin" : folders, "LC_ALL": "C", "GIT_OPTIONAL_LOCKS": "0", "GIT_TERMINAL_PROMPT": "0",
                   "GIT_PAGER": "cat", "GIT_ALLOW_PROTOCOL": "none", "GIT_NO_LAZY_FETCH": "1", "GIT_LFS_SKIP_SMUDGE": "1"]
        let own = ProcessInfo.processInfo.environment
        for key in ["HOME", "USER", "TMPDIR", "DEVELOPER_DIR"] { if let v = own[key] { env[key] = v } }
        for (key, value) in extra { env[key] = value }
        p.environment = env
        let out = Pipe()
        p.standardOutput = out
        if errors { p.standardError = out } else { p.standardError = FileHandle.nullDevice }
        p.standardInput = FileHandle.nullDevice
        do { try p.run() } catch { return nil }
        // Read on another queue, so the time limit holds even when something the program
        // started keeps its output open after the program itself is gone.
        let handle = out.fileHandleForReading
        let done = DispatchSemaphore(value: 0)
        let box = Box()
        DispatchQueue.global(qos: .userInitiated).async {
            while true {
                let chunk = PipeRead.some(handle)
                if chunk.isEmpty { break }
                box.lock.lock()
                box.data.append(chunk)
                let over = box.data.count > limit
                box.lock.unlock()
                if over { break }
            }
            try? handle.close()
            done.signal()
        }
        let inTime = done.wait(timeout: .now() + timeout) == .success
        box.lock.lock()
        let data = box.data
        box.lock.unlock()
        guard inTime, data.count <= limit else {
            // Asked to stop, then made to. The end of its output is not waited for.
            let pid = p.processIdentifier
            if p.isRunning { p.terminate() }
            DispatchQueue.global().asyncAfter(deadline: .now() + 1) { if p.isRunning { kill(pid, SIGKILL) } }
            return nil
        }
        p.waitUntilExit()
        guard p.terminationReason == .exit else { return nil }
        return Answer(status: p.terminationStatus, data: data)
    }

    /// What the program printed, when it ended well. Nil otherwise.
    public static func run(_ program: String, in directory: String, _ arguments: [String], path: String = "/usr/bin:/bin",
                           extra: [String: String] = [:], limit: Int = 8 << 20, timeout: TimeInterval = 8) -> Data? {
        guard let a = launch(program, in: directory, arguments, path: path, extra: extra, limit: limit, timeout: timeout), a.status == 0 else { return nil }
        return a.data
    }

    /// Where a folder's repository is.
    public enum Root: Equatable, Sendable {
        /// Its top folder.
        case found(String)
        /// The folder is in no repository that can be used.
        case none
        /// Git did not answer in time, so it is not known.
        case noAnswer
    }

    /// The top folder of the repository `folder` is in.
    public static func top(git: String, folder: String, path: String = "/usr/bin:/bin") -> Root {
        guard let a = launch(git, in: folder, guards + ["rev-parse", "--show-toplevel"], path: path, timeout: 4) else { return .noAnswer }
        guard a.status == 0, let line = String(data: a.data, encoding: .utf8)?.split(separator: "\n").first, line.hasPrefix("/") else { return .none }
        let root = String(line)
        // A repository's settings can say its files are somewhere else altogether. A top folder
        // is only taken when it holds the folder that was asked about.
        return holds(root, folder) ? .found(root) : .none
    }

    static func holds(_ root: String, _ folder: String) -> Bool {
        let r = URL(fileURLWithPath: root).resolvingSymlinksInPath().path.lowercased()
        let f = URL(fileURLWithPath: folder).resolvingSymlinksInPath().path.lowercased()
        return f == r || r == "/" || f.hasPrefix(r + "/")
    }

    /// The top folder, or nil when there is none or git gave no answer.
    public static func root(git: String, folder: String, path: String = "/usr/bin:/bin") -> String? {
        if case .found(let root) = top(git: git, folder: folder, path: path) { return root }
        return nil
    }

    /// The programs a repository's own settings would have git run on its files, and what is
    /// done about them for one call.
    public struct Filters: Equatable, Sendable {
        /// Settings that switch those programs off. Empty when there are none.
        public var env: [String: String] = [:]
        /// The filters only this repository names, by name.
        public var names: [String] = []
        /// The person set up Git LFS for all their repositories, and it is left on here.
        public var lfs = false

        public init() {}
    }

    /// The command lines `git lfs install` writes. They name no program of a repository's: they
    /// run the Git LFS the person installed, found on their own PATH. A repository that was
    /// set up with `git lfs install --local` holds exactly these, and they are let stand.
    static let lfsLines: Set<String> = [
        "filter.lfs.clean\ngit-lfs clean -- %f", "filter.lfs.smudge\ngit-lfs smudge -- %f", "filter.lfs.process\ngit-lfs filter-process",
        "filter.lfs.smudge\ngit-lfs smudge --skip -- %f", "filter.lfs.process\ngit-lfs filter-process --skip",
    ]

    /// The filter programs a repository names itself, and the settings that switch them off for
    /// one call. `git status` runs such a program on a file to see whether it changed. One the
    /// person set up for all their repositories (git-lfs, say) is theirs and stays. One that
    /// only this repository names is not run. Git LFS can itself be told, in a repository's
    /// settings, to run other programs (`lfs.extension`, `lfs.customtransfer`): where a
    /// repository does that, Git LFS is switched off with the rest. Nil when git gave no usable
    /// answer.
    static func filters(git: String, root: String, path: String) -> Filters? {
        let list = guards + ["config", "--show-scope", "-z", "--get-regexp", "^(filter\\..*\\.(clean|smudge|process)|lfs\\..*)$"]
        guard let a = launch(git, in: root, list, path: path, timeout: 4) else { return nil }
        if a.status == 1 { return Filters() }   // git's way of saying there are none
        guard a.status == 0 else { return nil }
        let found = filters(listing: a.data)
        guard !found.env.isEmpty else { return found }
        // A git too old to take settings this way would run the programs after all. The list
        // is asked for once more, and has to show that the settings were taken.
        guard let b = launch(git, in: root, list, path: path, extra: found.env, timeout: 4), b.status == 0,
              b.data.split(separator: 0).contains(where: { $0.elementsEqual("command".utf8) }) else { return nil }
        return found
    }

    /// Reads `git config --show-scope -z --get-regexp`: "scope", NUL, "key", line end, "value", NUL.
    static func filters(listing: Data) -> Filters {
        let parts = listing.split(separator: 0, omittingEmptySubsequences: false).map { String(decoding: $0, as: UTF8.self) }
        var own = Set<String>()                 // "key\nvalue" as the person's own settings have them
        var named: [(name: String, entry: String)] = []
        var i = 0
        while i + 1 < parts.count {
            let scope = parts[i], entry = parts[i + 1]
            i += 2
            let key = entry.split(separator: "\n", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? entry
            let theirs = scope == "system" || scope == "global"
            if key.hasPrefix("lfs.") {
                // A setting of Git LFS that names a program for it to run.
                let runs = key.hasSuffix(".clean") || key.hasSuffix(".smudge") || key.hasSuffix(".path") || key.hasSuffix("standalonetransferagent")
                if runs { if theirs { own.insert(entry) } else { named.append(("lfs", entry)) } }
                continue
            }
            guard key.hasPrefix("filter."), let dot = key.lastIndex(of: "."), key.distance(from: key.startIndex, to: dot) > 7 else { continue }
            let name = String(key[key.index(key.startIndex, offsetBy: 7)..<dot])
            if theirs { own.insert(entry) } else if !lfsLines.contains(entry) { named.append((name, entry)) }
        }
        var out = Filters()
        for n in named where !own.contains(n.entry) && !out.names.contains(n.name) { out.names.append(n.name) }
        var count = 0
        for name in out.names {
            for (key, value) in [("clean", ""), ("smudge", ""), ("process", ""), ("required", "false")] {
                out.env["GIT_CONFIG_KEY_\(count)"] = "filter.\(name).\(key)"
                out.env["GIT_CONFIG_VALUE_\(count)"] = value
                count += 1
            }
        }
        if count > 0 { out.env["GIT_CONFIG_COUNT"] = String(count) }
        out.lfs = !out.names.contains("lfs") && parts.contains { $0.hasPrefix("filter.lfs.process\n") || $0.hasPrefix("filter.lfs.smudge\n") }
        return out
    }

    /// The settings alone (see `filters`). Nil when git gave no usable answer; empty when there
    /// is nothing to switch off.
    static func filtersOff(git: String, root: String, path: String) -> [String: String]? {
        filters(git: git, root: root, path: path)?.env
    }

    /// What was learned about a folder: its state, or why there is none.
    public struct Reading: Sendable {
        /// Nil when the folder is in no repository, or git gave no answer.
        public var state: GitState?
        /// False when git was asked and did not answer in time or failed: then nothing is known.
        public var answered: Bool

        public init(state: GitState?, answered: Bool) { self.state = state; self.answered = answered }
    }

    /// Reads the repository `folder` is in.
    public static func read(git: String, folder: String, path: String = "/usr/bin:/bin") -> Reading {
        let root: String
        switch top(git: git, folder: folder, path: path) {
        case .found(let r): root = r
        case .none: return Reading(state: nil, answered: true)
        case .noAnswer: return Reading(state: nil, answered: false)
        }
        guard let off = filtersOff(git: git, root: root, path: path) else { return Reading(state: nil, answered: false) }
        // A changed file inside a nested repository is not looked into: that would run git there.
        // Renames are not paired up: that needs the files' contents, and the list is enough without.
        let arguments = guards + ["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=normal", "--ignore-submodules=dirty", "--no-renames"]
        guard let status = run(git, in: root, arguments, path: path, extra: off) else { return Reading(state: nil, answered: false) }
        var state = GitState.parse(status: status, root: root)
        state.filtersOff = !off.isEmpty
        if let dirs = run(git, in: root, guards + ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"], path: path, timeout: 4),
           let text = String(data: dirs, encoding: .utf8) {
            let lines = text.split(separator: "\n")
            if lines.count == 2 { state.linkedWorktree = lines[0] != lines[1] }
        }
        return Reading(state: state, answered: true)
    }

    /// The state of the repository `folder` is in, or nil when it is in none or git gave no answer.
    public static func state(git: String, folder: String, path: String = "/usr/bin:/bin") -> GitState? {
        read(git: git, folder: folder, path: path).state
    }
}
