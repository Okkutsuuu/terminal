import Foundation

/// Watches a session's raw output for the terminal signals presence and Smart Focus use, in the
/// host, so detection never depends on the interface web view being visible or scheduled.
///
/// - OSC 7501 (Program Status Protocol): answers the `?` capability query and reports states.
/// - OSC 9, OSC 777;notify, OSC 99: desktop-notification requests.
/// - BEL outside any sequence.
///
/// Output is passed through unchanged; xterm.js still renders everything.
struct SignalScanner {
    enum Signal {
        case status([String: String])     // OSC 7501 key=value pairs, msg/title base64-decoded
        case notify(code: Int, body: String)
        case bell
    }

    private enum State { case ground, esc, osc, oscEsc }
    private var state = State.ground
    private var buf = [UInt8]()

    /// Feed a chunk. Returns signals found and any reply to write back to the PTY.
    mutating func feed(_ data: Data) -> (signals: [Signal], reply: Data?) {
        var signals = [Signal](), reply: Data?
        for b in data {
            switch state {
            case .ground:
                if b == 0x1b { state = .esc } else if b == 0x07 { signals.append(.bell) }
            case .esc:
                if b == 0x5d { state = .osc; buf.removeAll(keepingCapacity: true) } else { state = b == 0x1b ? .esc : .ground }
            case .osc:
                if b == 0x07 { finish(terminator: [0x07], &signals, &reply) }
                else if b == 0x1b { state = .oscEsc }
                else if buf.count < 8192 { buf.append(b) }
            case .oscEsc:
                if b == 0x5c { finish(terminator: [0x1b, 0x5c], &signals, &reply) } else { state = .ground }
            }
        }
        return (signals, reply)
    }

    private mutating func finish(terminator: [UInt8], _ signals: inout [Signal], _ reply: inout Data?) {
        state = .ground
        guard let text = String(bytes: buf, encoding: .utf8), let semi = text.firstIndex(of: ";"),
              let code = Int(text[..<semi]) else { return }
        let body = String(text[text.index(after: semi)...])
        switch code {
        case 7501:
            if body == "?" {
                // Same terminator as the query, written before xterm.js answers the DA1 that follows.
                reply = Data([0x1b, 0x5d] + Array("7501;?".utf8) + terminator)
            } else {
                var kv = [String: String]()
                for pair in body.split(separator: ":") {
                    let p = pair.split(separator: "=", maxSplits: 1).map(String.init)
                    guard p.count == 2 else { continue }
                    if p[0] == "msg" || p[0] == "title", let d = Data(base64Encoded: p[1]), let s = String(data: d, encoding: .utf8) {
                        kv[p[0]] = s
                    } else { kv[p[0]] = p[1] }
                }
                signals.append(.status(kv))
            }
        case 9, 99, 777:
            signals.append(.notify(code: code, body: body))
        default:
            break
        }
    }
}
