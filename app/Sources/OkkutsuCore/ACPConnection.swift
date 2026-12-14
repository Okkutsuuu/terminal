import Foundation

/// One agent process speaking the Agent Client Protocol: JSON-RPC 2.0, one JSON object per line,
/// on the agent's stdin and stdout (PROVIDERS.md). This is the transport and the bookkeeping of
/// requests; what the messages mean is `UnifiedSession`'s business.
///
/// Everything an agent sends is untrusted input: lines that are not JSON-RPC are skipped, a line
/// longer than `maxLine` ends the connection, and nothing received is ever run.
///
/// Callbacks arrive on `queue`. Call every method from that queue.
public final class ACPConnection {
    public struct Failure: Error, Equatable {
        public let code: Int
        public let message: String
        /// The error's `data` when it was text, for the person to read.
        public let detail: String

        public init(code: Int, message: String, detail: String = "") {
            self.code = code; self.message = message; self.detail = detail
        }

        /// The protocol's "sign in first".
        public static let authRequired = -32000
        public static let methodNotFound = -32601
        // Not from the wire:
        public static let closed = -1
        public static let timedOut = -2
        public static let unsendable = -3
    }

    public typealias Reply = (Result<[String: Any], Failure>) -> Void

    /// A message from the agent that expects no answer.
    public var onNotification: ((String, [String: Any]) -> Void)?
    /// A request from the agent. Call the reply exactly once.
    public var onRequest: ((String, [String: Any], @escaping Reply) -> Void)?
    /// The agent's process ended: its exit status and the last of what it wrote to stderr.
    public var onClose: ((Int32, String) -> Void)?

    public static let maxLine = 32 << 20

    private let process = Process()
    private let input = Pipe(), output = Pipe(), errors = Pipe()
    private let queue: DispatchQueue
    private let reader = DispatchQueue(label: "okkutsu.acp.read")
    private let writer = DispatchQueue(label: "okkutsu.acp.write")
    private var buffer = Data()         // reader queue
    private var errorTail = Data()      // reader queue
    private var pending: [Int: Reply] = [:]
    private var nextID = 1
    private var closing = false
    private var ended = false

    public private(set) var running = false
    public var processIdentifier: pid_t { process.processIdentifier }

    public init(executable: String, arguments: [String], environment: [String: String], directory: String?,
                queue: DispatchQueue = .main) {
        self.queue = queue
        process.executableURL = URL(fileURLWithPath: executable)
        process.arguments = arguments
        process.environment = environment
        if let directory { process.currentDirectoryURL = URL(fileURLWithPath: directory) }
        process.standardInput = input
        process.standardOutput = output
        process.standardError = errors
    }

    deinit { close() }

    public func start() throws {
        // A write to an agent that has gone must fail, not end Okkutsu.
        _ = fcntl(input.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)
        output.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil; return }
            self?.reader.async { self?.consume(data) }
        }
        errors.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil; return }
            self?.reader.async {
                guard let self else { return }
                self.errorTail.append(data)
                if self.errorTail.count > 4096 { self.errorTail = Data(self.errorTail.suffix(4096)) }
            }
        }
        process.terminationHandler = { [weak self] p in
            guard let self else { return }
            let status = p.terminationReason == .uncaughtSignal ? -p.terminationStatus : p.terminationStatus
            // After whatever was still being read.
            self.reader.asyncAfter(deadline: .now() + 0.05) {
                let tail = String(decoding: self.errorTail, as: UTF8.self)
                self.queue.async { self.finished(status, tail) }
            }
        }
        try process.run()
        running = true
    }

    /// Sends a request. `done` is called once: with the result, the agent's error, or a local
    /// failure (closed, timed out).
    public func call(_ method: String, _ params: [String: Any] = [:], timeout: TimeInterval? = nil, _ done: @escaping Reply) {
        guard running, !closing else { done(.failure(Failure(code: Failure.closed, message: "The agent is not running"))); return }
        let id = nextID; nextID += 1
        guard send(["jsonrpc": "2.0", "id": id, "method": method, "params": params]) else {
            done(.failure(Failure(code: Failure.unsendable, message: "The request could not be written")))
            return
        }
        pending[id] = done
        if let timeout {
            queue.asyncAfter(deadline: .now() + timeout) { [weak self] in
                guard let self, let waiting = self.pending.removeValue(forKey: id) else { return }
                waiting(.failure(Failure(code: Failure.timedOut, message: "The agent did not answer")))
            }
        }
    }

    public func notify(_ method: String, _ params: [String: Any] = [:]) {
        guard running, !closing else { return }
        _ = send(["jsonrpc": "2.0", "method": method, "params": params])
    }

    /// Ends the connection: the agent's input is closed, which asks it to exit; one that has not
    /// after two seconds is told to (SIGTERM), and after two more is ended (SIGKILL). Only this
    /// connection's own process is ever signalled.
    public func close() {
        guard !closing else { return }
        closing = true
        failPending(Failure(code: Failure.closed, message: "The session was closed"))
        guard running else { return }
        let process = self.process, input = self.input
        writer.async { try? input.fileHandleForWriting.close() }
        DispatchQueue.global().asyncAfter(deadline: .now() + 2) {
            guard process.isRunning else { return }
            process.terminate()
            DispatchQueue.global().asyncAfter(deadline: .now() + 2) {
                if process.isRunning { kill(process.processIdentifier, SIGKILL) }
            }
        }
    }

    // MARK: Reading

    private func consume(_ data: Data) {
        var from = buffer.count   // only the new bytes can hold a line end
        buffer.append(data)
        while from < buffer.count, let end = buffer[from...].firstIndex(of: 0x0A) {
            let line = buffer.subdata(in: 0..<end)
            buffer.removeSubrange(0...end)
            from = 0
            guard !line.isEmpty, let object = try? JSONSerialization.jsonObject(with: line),
                  let message = object as? [String: Any] else { continue }   // shell noise, blank lines
            queue.async { [weak self] in self?.received(message) }
        }
        if buffer.count > Self.maxLine {
            buffer.removeAll()
            queue.async { [weak self] in self?.close() }
        }
    }

    private func received(_ m: [String: Any]) {
        guard !ended else { return }
        if let method = m["method"] as? String {
            let params = m["params"] as? [String: Any] ?? [:]
            guard let id = m["id"], !(id is NSNull) else { onNotification?(method, params); return }
            var answered = false
            let answer: Reply = { [weak self] result in
                guard let self, !answered else { return }
                answered = true
                switch result {
                case .success(let value): _ = self.send(["jsonrpc": "2.0", "id": id, "result": value])
                case .failure(let f): _ = self.send(["jsonrpc": "2.0", "id": id, "error": ["code": f.code, "message": f.message]])
                }
            }
            if let onRequest { onRequest(method, params, answer) }
            else { answer(.failure(Failure(code: Failure.methodNotFound, message: "Method not found: \(method)"))) }
            return
        }
        guard let id = m["id"] as? Int, let waiting = pending.removeValue(forKey: id) else { return }
        if let e = m["error"] as? [String: Any] {
            waiting(.failure(Failure(code: e["code"] as? Int ?? 0, message: e["message"] as? String ?? "The agent reported an error",
                                     detail: e["data"] as? String ?? "")))
        } else {
            waiting(.success(m["result"] as? [String: Any] ?? [:]))
        }
    }

    private func finished(_ status: Int32, _ tail: String) {
        guard !ended else { return }
        ended = true
        running = false
        output.fileHandleForReading.readabilityHandler = nil
        errors.fileHandleForReading.readabilityHandler = nil
        failPending(Failure(code: Failure.closed, message: "The agent stopped", detail: tail))
        onClose?(status, tail)
    }

    private func failPending(_ failure: Failure) {
        let waiting = pending
        pending.removeAll()
        for id in waiting.keys.sorted() { waiting[id]?(.failure(failure)) }
    }

    // MARK: Writing

    private func send(_ message: [String: Any]) -> Bool {
        guard JSONSerialization.isValidJSONObject(message),
              var data = try? JSONSerialization.data(withJSONObject: message, options: [.withoutEscapingSlashes]) else { return false }
        data.append(0x0A)
        let handle = input.fileHandleForWriting
        writer.async { try? handle.write(contentsOf: data) }
        return true
    }
}
