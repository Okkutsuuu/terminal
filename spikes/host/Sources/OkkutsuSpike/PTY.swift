import Foundation
import CPTY

/// One pseudo-terminal running one process. Output is delivered on the main queue.
final class PTYSession {
    let id: Int
    let pid: pid_t
    private let fd: Int32
    private var readSource: DispatchSourceRead?
    private var exitSource: DispatchSourceProcess?
    private let writeQueue = DispatchQueue(label: "okkutsu.pty.write")
    var onData: ((Data) -> Void)?
    var onExit: ((Int32) -> Void)?
    var onSignal: ((SignalScanner.Signal, TimeInterval) -> Void)?
    private var scanner = SignalScanner()

    /// Spawns `argv` on a new PTY. `argv[0]` may differ from `path` (e.g. "-zsh" for a login shell).
    init?(id: Int, path: String, argv: [String], env: [String: String], cwd: String?, cols: UInt16, rows: UInt16) {
        self.id = id
        let envList = env.map { "\($0.key)=\($0.value)" }
        var master: Int32 = -1
        let child: pid_t = withCStrings(argv) { argvPtr in
            withCStrings(envList) { envPtr in
                okk_pty_spawn(path, argvPtr, envPtr, cwd, cols, rows, &master)
            }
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
                // Scan here, off the main thread and independent of the interface web view.
                let (signals, reply) = self.scanner.feed(data)
                if let reply { self.write(reply) }
                let at = ProcessInfo.processInfo.systemUptime
                DispatchQueue.main.async {
                    self.onData?(data)
                    for sig in signals { self.onSignal?(sig, at) }
                }
            } else {
                // EOF or EIO: the slave side closed. Exit is reported by the process source.
                rs.cancel()
            }
        }
        rs.resume()
        readSource = rs

        let ps = DispatchSource.makeProcessSource(identifier: child, eventMask: .exit, queue: .main)
        ps.setEventHandler { [weak self] in
            guard let self else { return }
            var status: Int32 = 0
            waitpid(self.pid, &status, 0)
            let code: Int32 = (status & 0x7f) == 0 ? (status >> 8) & 0xff : -(status & 0x7f)
            self.exitSource?.cancel()
            self.onExit?(code)
        }
        ps.resume()
        exitSource = ps
    }

    func write(_ data: Data) {
        writeQueue.async { [fd] in
            data.withUnsafeBytes { raw in
                var off = 0
                while off < raw.count {
                    let n = Darwin.write(fd, raw.baseAddress! + off, raw.count - off)
                    if n < 0 { if errno == EINTR || errno == EAGAIN { continue }; return }
                    off += n
                }
            }
        }
    }

    func resize(cols: UInt16, rows: UInt16) { _ = okk_pty_resize(fd, cols, rows) }

    /// True when the shell itself is the foreground process group (nothing else is running).
    /// The same check backs "ask before closing a session that is still running something".
    var foregroundIsShell: Bool { tcgetpgrp(fd) == pid }
    var foregroundGroup: pid_t { tcgetpgrp(fd) }

    /// Hang up the session the way a terminal window closing does.
    func hangUp() {
        kill(pid, SIGHUP)
        readSource?.cancel()
        close(fd)
    }
}

/// Build a NULL-terminated C string array for the lifetime of `body`.
private func withCStrings<R>(_ strings: [String], _ body: (UnsafePointer<UnsafeMutablePointer<CChar>?>) -> R) -> R {
    var ptrs: [UnsafeMutablePointer<CChar>?] = strings.map { strdup($0) }
    ptrs.append(nil)
    defer { ptrs.forEach { free($0) } }
    return ptrs.withUnsafeBufferPointer { body($0.baseAddress!) }
}

enum ShellEnvironment {
    /// The environment a session starts with. A GUI app inherits launchd's minimal environment,
    /// so the login shell is relied on to build PATH from /etc/zprofile and the person's dotfiles.
    static func make(sessionID: Int) -> [String: String] {
        var env = ProcessInfo.processInfo.environment
        // Never leak a parent agent's session markers into sessions (only matters when the app
        // itself was started from inside an agent, as during development).
        // CLAUDE_CODE_DISABLE_TERMINAL_TITLE also turns off Claude's OSC 7501 status reports.
        for key in ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SSE_PORT", "CLAUDE_CODE_DISABLE_TERMINAL_TITLE",
                    "CODEX_SANDBOX", "CODEX_SANDBOX_NETWORK_DISABLED"] {
            env.removeValue(forKey: key)
        }
        env["TERM"] = "xterm-256color"
        env["COLORTERM"] = "truecolor"
        env["TERM_PROGRAM"] = "Okkutsu"
        env["TERM_PROGRAM_VERSION"] = "0.0.0-spike"
        env["OKKUTSU_SESSION_ID"] = String(sessionID)
        if env["LANG"] == nil { env["LANG"] = "en_US.UTF-8" }
        return env
    }

    static func loginShell() -> String {
        if let pw = getpwuid(getuid()), let sh = pw.pointee.pw_shell { return String(cString: sh) }
        return "/bin/zsh"
    }
}
