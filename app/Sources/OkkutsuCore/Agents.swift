import Foundation

/// One coding agent Okkutsu knows how to start, as described in `config/agents.json`. The file
/// is data: what the agent is called, how its own command line is asked for a model or a
/// reasoning level, and what it really supports in each mode (PROVIDERS.md). Nothing is
/// installed or changed on the person's Mac, and an agent's own files are never read.
public struct AgentSpec: Codable, Equatable, Sendable {
    public struct Identity: Codable, Equatable, Sendable {
        public var args: [String]
        /// Text the output must contain for the program to be the agent it is named after.
        public var contains: String
    }

    public struct Probe: Codable, Equatable, Sendable {
        /// How the answer is read: "claude", "codex" or "grok" (`AgentProbe`).
        public var kind: String
        public var args: [String]
    }

    public struct Model: Codable, Equatable, Sendable {
        public var id: String
        public var name: String
        /// Reasoning levels this model offers, when the agent says. Nil: the agent's general list.
        public var efforts: [String]?
        public var isDefault: Bool?

        public init(id: String, name: String, efforts: [String]? = nil, isDefault: Bool? = nil) {
            self.id = id; self.name = name; self.efforts = efforts; self.isDefault = isDefault
        }
    }

    public struct Models: Codable, Equatable, Sendable {
        /// "catalog": only the list below. "codex", "grok": the agent is asked (`args`).
        public var kind: String
        public var args: [String]?
        public var note: String
        public var list: [Model]
    }

    /// The agent's own command-line words. `{}` stands for the value. A missing entry means the
    /// agent has no such flag that Okkutsu has checked, and the choice is not offered.
    public struct Native: Codable, Equatable, Sendable {
        public var model: [String]?
        public var effort: [String]?
        public var resumeLast: [String]?
        public var resumeSession: [String]?
        public var sessionID: [String]?
        /// The agent takes a first message as its last argument.
        public var prompt: Bool?
    }

    public struct Unified: Codable, Equatable, Sendable {
        /// Arguments that make the agent speak the Agent Client Protocol on stdin and stdout.
        public var args: [String]
        /// A sign-in method that only uses what the agent's own login saved earlier.
        public var savedSignIn: String?
    }

    public var id: String
    /// The executable's name on the PATH.
    public var binary: String
    public var name: String
    public var vendor: String
    /// The id the agent reports in OSC 7501 `app=`.
    public var statusApp: String
    /// The version of the agent these facts were checked with. Empty: not checked on a Mac.
    public var checkedWith: String
    public var version: [String]?
    public var identity: Identity?
    public var auth: Probe?
    /// The agent's own sign-in command. Okkutsu starts it in a terminal for the person; it never
    /// types into it.
    public var signIn: [String]?
    /// Environment variables that change who pays. Only their names are ever looked at.
    public var billingEnv: [String]
    public var models: Models
    public var efforts: [String]
    public var native: Native
    public var unified: Unified?
    /// Why Unified Mode is not offered, in words for the person.
    public var unifiedWhy: String
    /// mode ("native", "unified") → capability → [level ("yes", "partial", "no"), note].
    public var capabilities: [String: [String: [String]]]

    public var canResume: Bool { native.resumeLast != nil }
}

/// What the person chose for a new Native Mode session.
public struct AgentChoice: Equatable, Sendable {
    public enum Resume: Equatable, Sendable { case last, session(String) }
    public var model: String?
    public var effort: String?
    public var resume: Resume?
    /// A new session id for agents that take one, so this session can be returned to later.
    public var sessionID: String?
    /// A first message: the handoff the person approved, or what the person typed in the
    /// Launchpad's composer (`AgentCatalog.typedFirstMessage`).
    public var prompt: String?

    public init(model: String? = nil, effort: String? = nil, resume: Resume? = nil, sessionID: String? = nil, prompt: String? = nil) {
        self.model = model; self.effort = effort; self.resume = resume; self.sessionID = sessionID; self.prompt = prompt
    }
}

public struct AgentCatalog: Sendable {
    public let specs: [AgentSpec]
    public let checked: String

    public init(specs: [AgentSpec], checked: String = "") { self.specs = specs; self.checked = checked }

    struct Document: Codable {
        var checked: String
        var agents: [AgentSpec]
    }

    /// Reads `agents.json`. A file that cannot be read gives an empty catalog: no agent is
    /// offered rather than one described wrongly.
    public init(url: URL) {
        if let data = try? Data(contentsOf: url), let doc = try? JSONDecoder().decode(Document.self, from: data) {
            self.init(specs: doc.agents, checked: doc.checked)
        } else {
            self.init(specs: [])
        }
    }

    public static func decode(_ data: Data) throws -> AgentCatalog {
        let doc = try JSONDecoder().decode(Document.self, from: data)
        return AgentCatalog(specs: doc.agents, checked: doc.checked)
    }

    public func adding(_ spec: AgentSpec) -> AgentCatalog { AgentCatalog(specs: specs + [spec], checked: checked) }

    public func spec(_ id: String) -> AgentSpec? { specs.first { $0.id == id } }
    public func spec(statusApp: String) -> AgentSpec? { specs.first { $0.statusApp == statusApp } }
    public func spec(binary: String) -> AgentSpec? { specs.first { $0.binary == binary } }

    /// Find each agent in a PATH string. Returns id → executable path.
    public func detect(path: String, fileManager: FileManager = .default) -> [String: String] {
        var found = [String: String]()
        let dirs = path.split(separator: ":").map(String.init).filter { !$0.isEmpty }
        for spec in specs {
            for dir in dirs {
                let candidate = (dir as NSString).appendingPathComponent(spec.binary)
                var isDir: ObjCBool = false
                if fileManager.fileExists(atPath: candidate, isDirectory: &isDir), !isDir.boolValue,
                   fileManager.isExecutableFile(atPath: candidate) {
                    found[spec.id] = candidate
                    break
                }
            }
        }
        return found
    }

    /// The PATH the person's login shell builds, read once in the background. A GUI app starts
    /// with launchd's minimal PATH, which would miss agents installed under the home folder.
    public static func loginPath(shell: String, timeout: TimeInterval = 5) -> String? {
        guard let text = LoginShell.run(shell: shell, script: "printf '\\n__OKK_PATH__%s__OKK_PATH__\\n' \"$PATH\"", timeout: timeout),
              let a = text.range(of: "__OKK_PATH__"),
              let b = text.range(of: "__OKK_PATH__", range: a.upperBound..<text.endIndex) else { return nil }
        return String(text[a.upperBound..<b.lowerBound])
    }

    /// A model name as an agent's command line takes it: letters, digits and a few signs.
    /// Anything else is refused rather than quoted, so a typed name can never become a command.
    public static func validModel(_ s: String) -> Bool {
        guard !s.isEmpty, s.count <= 120, !s.hasPrefix("-") else { return false }
        return s.unicodeScalars.allSatisfy { c in
            (c.value < 128 && (CharacterSet.alphanumerics.contains(c))) || "._:/@[]-+=".unicodeScalars.contains(c)
        }
    }

    public static func validSessionID(_ s: String) -> Bool {
        !s.isEmpty && s.count <= 100 && !s.hasPrefix("-") && s.unicodeScalars.allSatisfy { c in
            (c.value < 128 && CharacterSet.alphanumerics.contains(c)) || "._-".unicodeScalars.contains(c)
        }
    }

    /// The most a typed first message may hold: more than anyone types, and far less than a
    /// program's arguments and environment may hold together.
    public static let typedFirstMessageMax = 32_000

    /// What the person typed in the Launchpad's composer, as an agent's first message (D-055).
    /// These are the person's own words to their own agent, so nothing is taken out for what
    /// it says. Only what cannot be typed is: characters that are read but not seen
    /// (`Redactor.plain`), and control characters other than a line end and a tab, which a
    /// terminal would read as keys. Nil when nothing is left.
    public static func typedFirstMessage(_ text: String) -> String? {
        let seen = Redactor.plain(text).replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        let kept = seen.unicodeScalars.filter { $0 == "\n" || $0 == "\t" || !Pictures.control($0.value) }
        let words = String(String.UnicodeScalarView(kept)).trimmingCharacters(in: .whitespacesAndNewlines)
        return words.isEmpty ? nil : String(words.prefix(typedFirstMessageMax))
    }

    /// The arguments that start an agent in Native Mode with the person's choice. Only what the
    /// agent's catalog entry has a flag for is passed; the rest of the choice is left out, and
    /// `dropped` says what, so the interface never claims a choice that was not made. A first
    /// message is given back on its own (`first`): it is the agent's last argument, and it does
    /// not go through a shell's command line (`command(executable:arguments:shell:firstMessageIn:)`).
    public static func nativeArguments(for spec: AgentSpec, choice: AgentChoice) -> (args: [String], dropped: [String], first: String?) {
        var args = [String](), dropped = [String]()
        func fill(_ template: [String], _ value: String) -> [String] { template.map { $0.replacingOccurrences(of: "{}", with: value) } }
        var lead = [String]()
        switch choice.resume {
        case .last:
            if let t = spec.native.resumeLast { lead = t } else { dropped.append("resume") }
        case .session(let id):
            if let t = spec.native.resumeSession, validSessionID(id) { lead = fill(t, id) }
            else if let t = spec.native.resumeLast { lead = t }
            else { dropped.append("resume") }
        case nil:
            if let id = choice.sessionID, let t = spec.native.sessionID, validSessionID(id) { args += fill(t, id) }
        }
        if let m = choice.model, !m.isEmpty {
            if let t = spec.native.model, validModel(m) { args += fill(t, m) } else { dropped.append("model") }
        }
        if let e = choice.effort, !e.isEmpty {
            if let t = spec.native.effort, validModel(e) { args += fill(t, e) } else { dropped.append("effort") }
        }
        // A resume written as a subcommand ("resume --last") comes first; a flag can sit anywhere.
        args = lead + args
        var first: String?
        if let p = choice.prompt, !p.isEmpty {
            // A text that starts with a dash would be read by the agent as one of its options.
            if spec.native.prompt == true, !p.hasPrefix("-"), !p.unicodeScalars.contains(where: { $0.value == 0 }) { first = p } else { dropped.append("prompt") }
        }
        return (args, dropped, first)
    }

    /// The command line for the person's shell: every argument quoted the way that shell reads it.
    public static func command(executable: String, arguments: [String], shell: String = "/bin/zsh") -> String {
        ([executable] + arguments).map { ShellEnvironment.quote($0, for: shell) }.joined(separator: " ")
    }

    /// The command line that starts a program with a first message as its last argument, where
    /// the message itself is not on the command line. It waits in the environment variable
    /// `key`; `/bin/sh` takes it from there, removes the variable, and starts the program with
    /// it. What the person's shell reads is fixed text and the program's own flags, so nothing
    /// in a message can ever be read as a command, whatever shell that is (D-037).
    public static func command(executable: String, arguments: [String], shell: String, firstMessageIn key: String) -> String {
        // Holds no quote and no backslash: every shell reads it the same inside single quotes.
        let script = "p=$\(key); unset \(key); exec \"$0\" \"$@\" \"$p\""
        return (["/bin/sh", "-c", script, executable] + arguments).map { ShellEnvironment.quote($0, for: shell) }.joined(separator: " ")
    }
}

/// Runs a short script through the person's login shell, so it sees the PATH and environment
/// their terminal sessions see. The script itself runs in /bin/sh, whatever the login shell is.
public enum LoginShell {
    /// Returns what the script printed, or nil when the shell could not be started. Reading
    /// stops at the end of the output, once `until` has been printed, or after `timeout`, and
    /// whatever was printed by then is returned. Blocks: call it off the main thread.
    public static func run(shell: String, script: String, timeout: TimeInterval, until: String? = nil,
                           environment: [String: String]? = nil, maxBytes: Int = 16 << 20) -> String? {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: shell)
        p.arguments = ["-l", "-i", "-c", "exec /bin/sh -c " + ShellEnvironment.quote(script, for: shell)]
        var env = environment ?? ShellEnvironment.make(sessionID: 0)
        env["OKKUTSU_SESSION_ID"] = nil
        p.environment = env
        p.currentDirectoryURL = URL(fileURLWithPath: NSHomeDirectory())
        let out = Pipe()
        p.standardOutput = out
        p.standardError = FileHandle.nullDevice
        p.standardInput = FileHandle.nullDevice
        do { try p.run() } catch { return nil }
        let done = DispatchSemaphore(value: 0)
        let box = DataBox()
        let stop = until.map { Data($0.utf8) }
        DispatchQueue.global().async {
            let handle = out.fileHandleForReading
            while true {
                let chunk = PipeRead.some(handle)
                if chunk.isEmpty { break }
                box.lock.lock()
                box.data.append(chunk)
                let enough = box.data.count >= maxBytes || (stop.map { box.data.range(of: $0) != nil } ?? false)
                box.lock.unlock()
                if enough { break }
            }
            done.signal()
        }
        _ = done.wait(timeout: .now() + timeout)
        // The shell may have left something running that still holds its output open.
        if p.isRunning { p.terminate() }
        box.lock.lock()
        let data = box.data
        box.lock.unlock()
        return String(decoding: data, as: UTF8.self)
    }

    private final class DataBox: @unchecked Sendable {
        let lock = NSLock()
        var data = Data()
    }
}
