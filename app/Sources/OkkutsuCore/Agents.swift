import Foundation

/// The coding agents Okkutsu knows how to start. Detection only looks for executables on the
/// person's PATH. Nothing is installed or changed.
public struct AgentSpec: Sendable, Equatable {
    public let id: String            // catalog id, also the executable name
    public let name: String          // display name
    public let statusApp: String     // the id the agent reports in OSC 7501 `app=`
    public let resumeArgs: [String]? // the agent's own "continue the last session here" command
}

public enum AgentCatalog {
    public static let all: [AgentSpec] = [
        AgentSpec(id: "claude", name: "Claude Code", statusApp: "claude-code", resumeArgs: ["--continue"]),
        AgentSpec(id: "codex", name: "Codex", statusApp: "codex", resumeArgs: ["resume", "--last"]),
        // Grok Build 2.0.21, checked on a Mac: `--continue` is its own flag for the last session here.
        AgentSpec(id: "grok", name: "Grok Build", statusApp: "grok", resumeArgs: ["--continue"]),
        // OpenCode's resume flag has not been checked on a Mac, so it is not offered.
        AgentSpec(id: "opencode", name: "OpenCode", statusApp: "opencode", resumeArgs: nil),
    ]

    public static func spec(_ id: String) -> AgentSpec? { all.first { $0.id == id } }
    public static func spec(statusApp: String) -> AgentSpec? { all.first { $0.statusApp == statusApp } }

    /// Find each agent in a PATH string. Returns id → executable path.
    public static func detect(path: String, fileManager: FileManager = .default) -> [String: String] {
        var found = [String: String]()
        let dirs = path.split(separator: ":").map(String.init).filter { !$0.isEmpty }
        for spec in all {
            for dir in dirs {
                let candidate = (dir as NSString).appendingPathComponent(spec.id)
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
        let p = Process()
        p.executableURL = URL(fileURLWithPath: shell)
        p.arguments = ["-l", "-i", "-c", "printf '\\n__OKK_PATH__%s__OKK_PATH__\\n' \"$PATH\""]
        var env = ShellEnvironment.make(sessionID: 0)
        env["OKKUTSU_SESSION_ID"] = nil
        p.environment = env
        p.currentDirectoryURL = URL(fileURLWithPath: NSHomeDirectory())
        let out = Pipe()
        p.standardOutput = out
        p.standardError = FileHandle.nullDevice
        p.standardInput = FileHandle.nullDevice
        do { try p.run() } catch { return nil }
        let deadline = DispatchTime.now() + timeout
        let done = DispatchSemaphore(value: 0)
        var data = Data()
        DispatchQueue.global().async {
            data = out.fileHandleForReading.readDataToEndOfFile()
            done.signal()
        }
        if done.wait(timeout: deadline) == .timedOut { p.terminate(); return nil }
        p.waitUntilExit()
        guard let text = String(data: data, encoding: .utf8),
              let a = text.range(of: "__OKK_PATH__"),
              let b = text.range(of: "__OKK_PATH__", range: a.upperBound..<text.endIndex) else { return nil }
        return String(text[a.upperBound..<b.lowerBound])
    }

    /// The command line that starts an agent, optionally resuming its last session here.
    public static func command(for spec: AgentSpec, executable: String, resume: Bool) -> String {
        var parts = [ShellEnvironment.shellQuote(executable)]
        if resume, let args = spec.resumeArgs { parts += args }
        return parts.joined(separator: " ")
    }
}
