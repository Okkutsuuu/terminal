import Foundation
import CPTY

/// One pseudo-terminal running one process. Output, signals and exit arrive on the main queue,
/// and everything else here is called from it.
///
/// Output is flow controlled: whoever takes it from `onData` says when it is done with it by
/// calling `consumed`. While more than `highWater` bytes are waiting, the terminal is not read and
/// the kernel holds the program back, as it does for any terminal that draws slowly.
public final class PTYSession {
    public static let highWater = 1 << 20
    public static let lowWater = 1 << 18

    public let id: Int
    public let pid: pid_t
    private let io: Channel
    private var exitSource: DispatchSourceProcess?
    private var exitCode: Int32?
    private var channelClosed = false
    private var reported = false
    private var skipUntil: UInt64 = 0
    public private(set) var size: (cols: UInt16, rows: UInt16)

    public var onData: ((Data) -> Void)?
    public var onSignal: ((SignalScanner.Signal) -> Void)?
    /// Called once, after the process has ended and its last output has been delivered.
    public var onExit: ((Int32) -> Void)?

    /// True once the process has ended. Its process id means nothing after that.
    public var exited: Bool { exitCode != nil }

    /// Why the system last refused a terminal or a process to a session being started (an
    /// `errno`), also when asking again then worked; 0 while it never has. Main queue only.
    public private(set) static var lastSpawnRefusal: Int32 = 0

    /// Spawns `argv` on a new terminal. `argv[0]` may differ from `path` ("-zsh" for a login shell).
    public init?(id: Int, path: String, argv: [String], env: [String: String], cwd: String?, cols: UInt16, rows: UInt16,
                 replayCapacity: Int = ReplayBuffer.defaultCapacity) {
        self.id = id
        let envList = env.map { "\($0.key)=\($0.value)" }
        var master: Int32 = -1
        var refused: Int32 = 0
        let child: pid_t = withCStrings(argv) { argvPtr in
            withCStrings(envList) { envPtr in okk_pty_spawn(path, argvPtr, envPtr, cwd, cols, rows, &master, &refused) }
        }
        if refused != 0 { PTYSession.lastSpawnRefusal = refused }
        guard child > 0, master >= 0 else { return nil }
        pid = child
        size = (cols, rows)
        io = Channel(fd: master, replayCapacity: replayCapacity)

        io.onOutput = { [weak self] data, end, signals in
            DispatchQueue.main.async { self?.delivered(data, end: end, signals: signals) }
        }
        io.onClosed = { [weak self] in
            DispatchQueue.main.async {
                guard let self else { return }
                self.channelClosed = true
                self.reportExit()
            }
        }
        io.start()

        let ps = DispatchSource.makeProcessSource(identifier: child, eventMask: .exit, queue: .main)
        ps.setEventHandler { [weak self] in
            guard let self, self.exitCode == nil else { return }
            var status: Int32 = 0
            waitpid(self.pid, &status, 0)
            self.exitCode = (status & 0x7f) == 0 ? (status >> 8) & 0xff : -(status & 0x7f)
            self.exitSource?.cancel()
            self.exitSource = nil
            // What the program wrote last is still in the terminal. It is read to its end, within
            // limits: something left running in the background may hold the terminal open for good.
            let io = self.io
            io.drain()
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { io.stop() }
            self.reportExit()
        }
        ps.resume()
        exitSource = ps
    }

    deinit {
        io.stop()
        exitSource?.cancel()
    }

    private func delivered(_ data: Data, end: UInt64, signals: [SignalScanner.Signal]) {
        // Output that a replay has already handed over is not drawn a second time.
        let start = end - UInt64(data.count)
        if start >= skipUntil {
            onData?(data)
        } else if end > skipUntil {
            onData?(data.subdata(in: (data.startIndex + Int(skipUntil - start))..<data.endIndex))
        }
        for s in signals { onSignal?(s) }
    }

    private func reportExit() {
        guard let code = exitCode, channelClosed, !reported else { return }
        reported = true
        onExit?(code)
    }

    public func write(_ data: Data) { io.send(data) }

    /// The consumer has finished with `count` bytes of output.
    public func consumed(_ count: Int) { io.consumed(count) }

    /// How often reading has been held back for the consumer, and how much is waiting now.
    public var flow: (pauses: Int, waiting: Int) { io.flow }

    /// Recent output in a form that redraws the screen in a terminal engine starting from nothing:
    /// the modes the program had set, then what it wrote last. Everything read so far counts as
    /// consumed and is not delivered again.
    public func replay() -> Data {
        let (data, end) = io.snapshot()
        skipUntil = end
        return data
    }

    public func resize(cols: UInt16, rows: UInt16) {
        guard cols > 0, rows > 0 else { return }
        size = (cols, rows)
        _ = io.withDescriptor { okk_pty_resize($0, cols, rows) }
    }

    /// Makes the program draw its screen again, the way dragging the window's edge does: one
    /// column narrower for a moment, then back.
    public func redraw() {
        guard size.cols > 2 else { return }
        let s = size
        _ = io.withDescriptor { okk_pty_resize($0, s.cols - 1, s.rows) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) { [weak self] in
            guard let self else { return }
            let now = self.size
            _ = self.io.withDescriptor { okk_pty_resize($0, now.cols, now.rows) }
        }
    }

    /// The foreground process group, or -1 once the terminal is closed.
    public var foregroundGroup: pid_t { io.withDescriptor { tcgetpgrp($0) } ?? -1 }

    /// True when the shell itself is in front: nothing else is running in the session.
    public var foregroundIsShell: Bool {
        guard let pg = io.withDescriptor({ tcgetpgrp($0) }) else { return true }
        return pg == pid
    }

    /// The name of the program in front, if it is not the shell.
    public var foregroundProgram: String? {
        let pg = foregroundGroup
        guard pg > 0, pg != pid else { return nil }
        return Self.name(of: pg)
    }

    /// The shell's working directory, read from the kernel. No shell integration needed.
    public var currentDirectory: String? {
        guard !exited else { return nil }
        var buf = [CChar](repeating: 0, count: Int(MAXPATHLEN))
        guard okk_proc_cwd(pid, &buf, Int32(buf.count)) == 0 else { return nil }
        let s = String(cString: buf)
        return s.isEmpty ? nil : s
    }

    public static func name(of pid: pid_t) -> String? {
        var buf = [CChar](repeating: 0, count: 256)
        guard okk_proc_name(pid, &buf, Int32(buf.count)) == 0 else { return nil }
        return String(cString: buf)
    }

    /// Processor time a process has used since it started, in milliseconds. Nil when the kernel
    /// does not say. The self-test's measurements use it; nothing else does.
    public static func processorMilliseconds(of pid: pid_t) -> Double? {
        let ms = okk_proc_cpu_ms(pid)
        return ms < 0 ? nil : ms
    }

    /// Hang up the session the way a terminal window closing does. A shell that has not gone two
    /// seconds later is ended: it is this session's own process, started here.
    public func hangUp() {
        guard !exited else { return }
        kill(pid, SIGHUP)
        let pg = foregroundGroup
        if pg > 0 && pg != pid { kill(-pg, SIGHUP) }
        io.stop()
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
            guard let self, !self.exited else { return }
            kill(self.pid, SIGKILL)
        }
    }
}

/// The terminal's master side and everything that happens to it off the main queue. It owns the
/// descriptor, which is closed exactly once, by the read source's cancel handler, however the
/// session ends. Nothing can use it after that: every use goes through `withDescriptor`.
private final class Channel: @unchecked Sendable {
    private let fd: Int32
    private let lock = NSLock()
    private let writeQueue = DispatchQueue(label: "okkutsu.pty.write")
    private var source: DispatchSourceRead?
    private var open = true
    private var stopped = false
    private var paused = false
    private var draining = false
    private var drainLeft = 4 << 20
    private var waiting = 0
    private var pauses = 0
    private var replay: ReplayBuffer
    private var scanner = SignalScanner()      // read queue only

    /// Output, the position just after it, and the signals found in it. Called on the read queue.
    var onOutput: ((Data, UInt64, [SignalScanner.Signal]) -> Void)?
    /// Called once, on the read queue, after the last output has been handed over.
    var onClosed: (() -> Void)?

    init(fd: Int32, replayCapacity: Int) {
        self.fd = fd
        replay = ReplayBuffer(capacity: replayCapacity)
    }

    func start() {
        let rs = DispatchSource.makeReadSource(fileDescriptor: fd, queue: .global(qos: .userInteractive))
        // Both handlers hold this object, so it lives until the descriptor is closed.
        rs.setEventHandler { self.readable() }
        rs.setCancelHandler { self.closeDescriptor() }
        lock.lock()
        source = rs
        lock.unlock()
        rs.resume()
    }

    private func readable() {
        var buf = [UInt8](repeating: 0, count: 65536)
        let n = read(fd, &buf, buf.count)
        let err = errno
        if n > 0 {
            let data = Data(buf[0..<n])
            // Scanned here, off the main thread, so detection never waits for the interface.
            let (signals, reply) = scanner.feed(data)
            if let reply { send(reply) }
            lock.lock()
            replay.append(data)
            let end = replay.total
            waiting += n
            var finished = false
            if draining {
                drainLeft -= n
                finished = drainLeft <= 0
            } else if !paused && !stopped && waiting >= PTYSession.highWater {
                paused = true
                pauses += 1
                source?.suspend()
            }
            lock.unlock()
            onOutput?(data, end, signals)
            if finished { stop() }
        } else if n < 0 && (err == EINTR || err == EAGAIN) {
            return
        } else {
            // End of file, or EIO: the other side is closed.
            stop()
        }
    }

    private func closeDescriptor() {
        lock.lock()
        open = false
        close(fd)
        lock.unlock()
        onClosed?()
    }

    /// Stops reading and closes the descriptor. Safe to call more than once, from any queue.
    func stop() {
        lock.lock()
        defer { lock.unlock() }
        guard !stopped else { return }
        stopped = true
        source?.cancel()
        // A suspended source never runs its cancel handler.
        if paused { paused = false; source?.resume() }
    }

    /// The process has ended: read what is left without holding back, up to a limit.
    func drain() {
        lock.lock()
        defer { lock.unlock() }
        guard !stopped else { return }
        draining = true
        if paused { paused = false; source?.resume() }
    }

    func consumed(_ count: Int) {
        lock.lock()
        defer { lock.unlock() }
        waiting = max(0, waiting - count)
        if paused && !stopped && waiting <= PTYSession.lowWater { paused = false; source?.resume() }
    }

    var flow: (pauses: Int, waiting: Int) {
        lock.lock()
        defer { lock.unlock() }
        return (pauses, waiting)
    }

    func snapshot() -> (Data, UInt64) {
        lock.lock()
        defer { lock.unlock() }
        waiting = 0
        if paused && !stopped { paused = false; source?.resume() }
        return (replay.snapshot(), replay.total)
    }

    /// Runs `body` with the descriptor, or returns nil once it is closed.
    func withDescriptor<R>(_ body: (Int32) -> R) -> R? {
        lock.lock()
        defer { lock.unlock() }
        return open ? body(fd) : nil
    }

    func send(_ data: Data) {
        writeQueue.async { self.write(data) }
    }

    /// Writes all of `data`, waiting while the program is not reading its input. Gives up once
    /// the descriptor is closed. The descriptor does not block (cpty.c), so a full input queue
    /// can never hold the lock.
    private func write(_ data: Data) {
        data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
            guard let base = raw.baseAddress else { return }
            var off = 0
            while off < raw.count {
                var err: Int32 = 0
                let sent: Int? = withDescriptor { fd in
                    let r = Darwin.write(fd, base + off, raw.count - off)
                    if r < 0 { err = errno }
                    return r
                }
                guard let n = sent else { return }
                if n >= 0 { off += n }
                else if err == EAGAIN { usleep(2000) }
                else if err != EINTR { return }
            }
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
    public static let version = "0.3.0"

    /// The environment a session starts with. A GUI app inherits launchd's small environment, so
    /// the login shell is relied on to build PATH from /etc/zprofile and the person's own files.
    public static func make(sessionID: Int, base: [String: String] = ProcessInfo.processInfo.environment) -> [String: String] {
        var env = base
        // Never pass a parent agent's session markers on (only matters when Okkutsu itself was
        // started from inside an agent). CLAUDE_CODE_DISABLE_TERMINAL_TITLE would also turn off
        // Claude Code's status reports.
        for key in ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SSE_PORT", "CLAUDE_CODE_DISABLE_TERMINAL_TITLE",
                    "CODEX_SANDBOX", "CODEX_SANDBOX_NETWORK_DISABLED", "TERM_SESSION_ID", "ITERM_SESSION_ID",
                    "TERM_PROGRAM", "TERM_PROGRAM_VERSION", "__CFBundleIdentifier", "XPC_SERVICE_NAME", firstMessageKey] {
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
    /// as an ordinary shell in the same folder. `clearing` names an environment variable the
    /// shell that stays open must not carry on (a first message, D-037). Without `stay` the
    /// shell ends with the command, and with the command's exit status (a run's tests).
    public static func argv(shell: String, command: String?, clearing: String? = nil, stay: Bool = true) -> [String] {
        let name = (shell as NSString).lastPathComponent
        guard let command else { return ["-" + name] }
        guard stay else { return ["-" + name, "-i", "-c", command] }
        let stay = (clearing.map { "exec /usr/bin/env -u \($0) " } ?? "exec ") + quote(shell, for: shell) + " -l"
        return ["-" + name, "-i", "-c", "\(command); \(stay)"]
    }

    /// One word for a POSIX shell's command line (zsh, bash, sh, dash, ksh).
    public static func shellQuote(_ s: String) -> String {
        "'" + s.replacingOccurrences(of: "'", with: "'\\''") + "'"
    }

    /// The environment variable a first message travels in (D-037).
    public static let firstMessageKey = "OKKUTSU_FIRST_MESSAGE"

    static func kind(_ shell: String) -> String { (shell as NSString).lastPathComponent }

    /// One word for the command line of the shell that will read it. fish reads two things
    /// inside single quotes, `\\` and `\'`; the POSIX shells read nothing inside them.
    public static func quote(_ s: String, for shell: String) -> String {
        guard kind(shell) == "fish" else { return shellQuote(s) }
        return "'" + s.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "'", with: "\\'") + "'"
    }

    /// The shells an agent can be started through with a first message: the ones whose command
    /// line Okkutsu is sure how to write. Through any other shell the agent starts without one,
    /// and the interface says so.
    public static func takesFirstMessage(shell: String) -> Bool {
        ["zsh", "bash", "sh", "dash", "ksh", "fish"].contains(kind(shell))
    }
}
