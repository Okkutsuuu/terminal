import Foundation
import CPTY

/// One pseudo-terminal running one process. Output, signals and exit arrive on the main queue.
public final class PTYSession {
    public let id: Int
    public let pid: pid_t
    private let fd: Int32
    private var readSource: DispatchSourceRead?
    private var exitSource: DispatchSourceProcess?
    private let writeQueue = DispatchQueue(label: "okkutsu.pty.write")
    private var scanner = SignalScanner()
    private var closed = false

    public var onData: ((Data) -> Void)?
    public var onSignal: ((SignalScanner.Signal) -> Void)?
    public var onExit: ((Int32) -> Void)?

    /// Spawns `argv` on a new terminal. `argv[0]` may differ from `path` ("-zsh" for a login shell).
    public init?(id: Int, path: String, argv: [String], env: [String: String], cwd: String?, cols: UInt16, rows: UInt16) {
        self.id = id
        let envList = env.map { "\($0.key)=\($0.value)" }
        var master: Int32 = -1
        let child: pid_t = withCStrings(argv) { argvPtr in
            withCStrings(envList) { envPtr in okk_pty_spawn(path, argvPtr, envPtr, cwd, cols, rows, &master) }
        }
        guard child > 0, master >= 0 else { return nil }
        pid = child
        fd = master

        let rs = DispatchSource.makeReadSource(fileDescriptor: fd, queue: .global(qos: .userInteractive))
        rs.setEventHandler { [weak self] in
            guard let self else { return }
            var buf = [UInt8](repeating: 0, count: 65536)
            let n = read(self.fd, &buf, buf.count)
            if n > 0 {
                let data = Data(buf[0..<n])
                // Scanned here, off the main thread, so detection never waits for the interface.
                let (signals, reply) = self.scanner.feed(data)
                if let reply { self.write(reply) }
                DispatchQueue.main.async {
                    self.onData?(data)
                    for s in signals { self.onSignal?(s) }
                }
            } else if n < 0 && (errno == EINTR || errno == EAGAIN) {
                return
            } else {
                // EOF or EIO: the other side closed. The exit is reported by the process source.
                rs.cancel()
            }
        }
        rs.setCancelHandler { [weak self] in self?.closeDescriptor() }
        rs.resume()
        readSource = rs

        let ps = DispatchSource.makeProcessSource(identifier: child, eventMask: .exit, queue: .main)
        ps.setEventHandler { [weak self] in
            guard let self else { return }
            var status: Int32 = 0
            waitpid(self.pid, &status, 0)
            let code: Int32 = (status & 0x7f) == 0 ? (status >> 8) & 0xff : -(status & 0x7f)
            self.exitSource?.cancel()
            self.exitSource = nil
            self.onExit?(code)
        }
        ps.resume()
        exitSource = ps
    }

    deinit { readSource?.cancel(); exitSource?.cancel() }

    public func write(_ data: Data) {
        writeQueue.async { [weak self] in
            guard let self, !self.closed else { return }
            data.withUnsafeBytes { raw in
                var off = 0
                while off < raw.count {
                    let n = Darwin.write(self.fd, raw.baseAddress! + off, raw.count - off)
                    if n < 0 { if errno == EINTR || errno == EAGAIN { continue }; return }
                    off += n
                }
            }
        }
    }

    public func resize(cols: UInt16, rows: UInt16) {
        guard !closed, cols > 0, rows > 0 else { return }
        _ = okk_pty_resize(fd, cols, rows)
    }

    /// True when the shell itself is in front: nothing else is running in the session.
    public var foregroundIsShell: Bool { closed || tcgetpgrp(fd) == pid }

    /// The name of the program in front, if it is not the shell.
    public var foregroundProgram: String? {
        guard !closed else { return nil }
        let pg = tcgetpgrp(fd)
        guard pg > 0, pg != pid else { return nil }
        return Self.name(of: pg)
    }

    /// The shell's working directory, read from the kernel. No shell integration needed.
    public var currentDirectory: String? {
        var buf = [CChar](repeating: 0, count: Int(MAXPATHLEN))
        guard okk_proc_cwd(pid, &buf, Int32(buf.count)) == 0 else { return nil }
        let s = String(cString: buf)
        return s.isEmpty ? nil : s
    }

    /// The foreground process group, or -1 once closed.
    public var foregroundGroup: pid_t { closed ? -1 : tcgetpgrp(fd) }

    public static func name(of pid: pid_t) -> String? {
        var buf = [CChar](repeating: 0, count: 256)
        guard okk_proc_name(pid, &buf, Int32(buf.count)) == 0 else { return nil }
        return String(cString: buf)
    }

    /// Hang up the session the way a terminal window closing does.
    public func hangUp() {
        guard !closed else { return }
        kill(pid, SIGHUP)
        let pg = tcgetpgrp(fd)
        if pg > 0 && pg != pid { kill(-pg, SIGHUP) }
        readSource?.cancel()
    }

    private func closeDescriptor() {
        writeQueue.sync {
            guard !closed else { return }
            closed = true
            close(fd)
        }
    }
}

/// Build a NULL-terminated C string array for the lifetime of `body`.
private func withCStrings<R>(_ strings: [String], _ body: (UnsafePointer<UnsafeMutablePointer<CChar>?>) -> R) -> R {
    var ptrs: [UnsafeMutablePointer<CChar>?] = strings.map { strdup($0) }
    ptrs.append(nil)
    defer { ptrs.forEach { free($0) } }
    return ptrs.withUnsafeBufferPointer { body($0.baseAddress!) }
}

public enum ShellEnvironment {
    public static let version = "0.1.0"

    /// The environment a session starts with. A GUI app inherits launchd's small environment, so
    /// the login shell is relied on to build PATH from /etc/zprofile and the person's own files.
    public static func make(sessionID: Int, base: [String: String] = ProcessInfo.processInfo.environment) -> [String: String] {
        var env = base
        // Never pass a parent agent's session markers on (only matters when Okkutsu itself was
        // started from inside an agent). CLAUDE_CODE_DISABLE_TERMINAL_TITLE would also turn off
        // Claude Code's status reports.
        for key in ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SSE_PORT", "CLAUDE_CODE_DISABLE_TERMINAL_TITLE",
                    "CODEX_SANDBOX", "CODEX_SANDBOX_NETWORK_DISABLED", "TERM_SESSION_ID", "ITERM_SESSION_ID",
                    "TERM_PROGRAM", "TERM_PROGRAM_VERSION", "__CFBundleIdentifier", "XPC_SERVICE_NAME"] {
            env.removeValue(forKey: key)
        }
        env["TERM"] = "xterm-256color"
        env["COLORTERM"] = "truecolor"
        env["TERM_PROGRAM"] = "Okkutsu"
        env["TERM_PROGRAM_VERSION"] = version
        env["OKKUTSU_SESSION_ID"] = String(sessionID)
        if env["LANG"] == nil { env["LANG"] = "en_US.UTF-8" }
        return env
    }

    public static func loginShell() -> String {
        if let pw = getpwuid(getuid()), let sh = pw.pointee.pw_shell {
            let s = String(cString: sh)
            if FileManager.default.isExecutableFile(atPath: s) { return s }
        }
        return "/bin/zsh"
    }

    /// argv for a login shell, and for a login shell that runs one command and then stays open
    /// as an ordinary shell in the same folder.
    public static func argv(shell: String, command: String?) -> [String] {
        let name = (shell as NSString).lastPathComponent
        guard let command else { return ["-" + name] }
        return ["-" + name, "-i", "-c", "\(command); exec \(shellQuote(shell)) -l"]
    }

    public static func shellQuote(_ s: String) -> String {
        "'" + s.replacingOccurrences(of: "'", with: "'\\''") + "'"
    }
}
