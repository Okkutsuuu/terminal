import Foundation

/// Watches a session's raw output for the terminal signals that presence and Smart Focus use.
/// It runs in the host, so detection never depends on the interface web view being scheduled.
///
/// - OSC 7501 (Program Status Protocol): answers the `?` capability query and reports states.
/// - OSC 9, OSC 99, OSC 777: desktop-notification requests.
/// - OSC 0 and OSC 2: the title a program gives its terminal.
/// - BEL outside any sequence.
///
/// Output is passed through unchanged; the terminal engine still renders everything.
public struct SignalScanner {
    public enum Signal: Equatable {
        case status([String: String])     // OSC 7501 key=value pairs, msg and title base64-decoded
        case notify(code: Int, body: String)
        case title(String)
        case bell
    }

    private enum State { case ground, esc, osc, oscEsc }
    private var state = State.ground
    private var buf = [UInt8]()
    /// The sequence being read is longer than any that means something here. It is skipped
    /// whole, not cut short and read as if it were complete.
    private var tooLong = false
    static let maxSequence = 8192

    public init() {}

    /// Feed a chunk. Returns the signals found and any reply to write back to the terminal.
    public mutating func feed(_ data: Data) -> (signals: [Signal], reply: Data?) {
        var signals = [Signal](), reply: Data?
        for b in data {
            switch state {
            case .ground:
                if b == 0x1b { state = .esc } else if b == 0x07 { signals.append(.bell) }
            case .esc:
                if b == 0x5d { state = .osc; tooLong = false; buf.removeAll(keepingCapacity: true) } else { state = b == 0x1b ? .esc : .ground }
            case .osc:
                if b == 0x07 { finish(terminator: [0x07], &signals, &reply) }
                else if b == 0x1b { state = .oscEsc }
                else if b == 0x18 || b == 0x1a { state = .ground }      // CAN and SUB abort a sequence
                else if buf.count < Self.maxSequence { buf.append(b) } else { tooLong = true }
            case .oscEsc:
                if b == 0x5c { finish(terminator: [0x1b, 0x5c], &signals, &reply) }
                else if b == 0x5d { state = .osc; tooLong = false; buf.removeAll(keepingCapacity: true) }  // ESC ] starts a new one
                else { state = .ground }
            }
        }
        return (signals, reply)
    }

    private mutating func finish(terminator: [UInt8], _ signals: inout [Signal], _ reply: inout Data?) {
        state = .ground
        guard !tooLong, let text = String(bytes: buf, encoding: .utf8) else { return }
        let code: Int, body: String
        if let semi = text.firstIndex(of: ";") {
            guard let c = Int(text[..<semi]) else { return }
            code = c; body = String(text[text.index(after: semi)...])
        } else {
            guard let c = Int(text) else { return }
            code = c; body = ""
        }
        switch code {
        case 7501:
            if body == "?" {
                // Same terminator as the query, written before the terminal engine answers the DA1 that follows.
                reply = Data([0x1b, 0x5d] + Array("7501;?".utf8) + terminator)
            } else {
                signals.append(.status(Self.parseStatus(body)))
            }
        case 9, 99, 777:
            if let text = Self.notificationText(code: code, body: body) { signals.append(.notify(code: code, body: text)) }
        case 0, 2:
            signals.append(.title(body))
        default:
            break
        }
    }

    /// The words of a desktop-notification request, or nil when the sequence is not one.
    /// OSC 9 is iTerm2's `9;text`; `9;4;…` is ConEmu's progress report, not a notification.
    /// OSC 777 is `777;notify;title;body`. OSC 99 is kitty's `99;metadata;payload`.
    public static func notificationText(code: Int, body: String) -> String? {
        var text: String
        switch code {
        case 9:
            if let first = body.split(separator: ";", maxSplits: 1).first, Int(first) != nil { return nil }
            text = body
        case 777:
            let parts = body.split(separator: ";", maxSplits: 2, omittingEmptySubsequences: false).map(String.init)
            guard parts.first == "notify" else { return nil }
            text = parts.dropFirst().filter { !$0.isEmpty }.joined(separator: ": ")
        case 99:
            guard let semi = body.firstIndex(of: ";") else { return nil }
            text = String(body[body.index(after: semi)...])
        default:
            return nil
        }
        text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return text.isEmpty ? nil : text
    }

    /// `state=blocked:app=codex:kind=permission:msg=<base64>`
    public static func parseStatus(_ body: String) -> [String: String] {
        var kv = [String: String]()
        for pair in body.split(separator: ":") {
            let p = pair.split(separator: "=", maxSplits: 1).map(String.init)
            guard p.count == 2 else { continue }
            if p[0] == "msg" || p[0] == "title" {
                if let d = Data(base64Encoded: p[1]), let s = String(data: d, encoding: .utf8) { kv[p[0]] = s }
            } else {
                kv[p[0]] = p[1]
            }
        }
        return kv
    }
}
