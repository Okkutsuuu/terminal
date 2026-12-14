import Foundation

/// Follows the terminal modes a program sets once and then relies on (alternate screen, bracketed
/// paste, mouse reporting, cursor keys and the like). A terminal engine that has to start over can
/// then be put back in the same modes before recent output is replayed into it.
///
/// It reads output; it never changes it. Only sequences that set a lasting mode are looked at.
public struct TerminalModeTracker: Equatable {
    private enum State { case ground, esc, escIntermediate, csi, string, stringEsc }
    private var state = State.ground
    private var params = [UInt8]()

    /// DEC private modes a program has set or reset, by number. Modes never mentioned are absent.
    public private(set) var privateModes = [Int: Bool]()
    public private(set) var keypadApplication = false
    /// Top and bottom margins as written (`CSI t ; b r`), nil for the whole screen.
    public private(set) var scrollRegion: [UInt8]?
    /// The cursor shape as written (`CSI n SP q`).
    public private(set) var cursorStyle: Int?
    /// The kitty keyboard protocol's stack of flags, and xterm's modifyOtherKeys level.
    public private(set) var keyboardFlags = [Int]()
    public private(set) var modifyOtherKeys: Int?

    /// The modes worth restoring. Synchronized output (2026) and save-cursor (1048) are left out
    /// on purpose: they are moments, not states.
    static let tracked: Set<Int> = [1, 6, 7, 9, 12, 25, 45, 47, 66, 1000, 1002, 1003, 1004, 1005, 1006,
                                    1015, 1016, 1047, 1049, 2004, 2027, 2031, 2048]
    static let alternateScreen: [Int] = [47, 1047, 1049]
    static let maxParams = 64

    public init() {}

    /// True between sequences: output can be cut here without splitting one.
    public var isGround: Bool { state == .ground }

    public mutating func feed(_ data: Data) {
        data.withUnsafeBytes { feed($0) }
    }

    public mutating func feed(_ bytes: UnsafeRawBufferPointer) {
        guard let base = bytes.baseAddress else { return }
        let n = bytes.count
        var i = 0
        while i < n {
            if state == .ground {
                // Nothing but an escape changes a mode: skip straight to the next one.
                guard let hit = memchr(base + i, 0x1b, n - i) else { return }
                i = base.distance(to: UnsafeRawPointer(hit)) + 1
                state = .esc
                continue
            }
            step(bytes[i])
            i += 1
        }
    }

    public mutating func feed(byte b: UInt8) {
        if state == .ground { if b == 0x1b { state = .esc } } else { step(b) }
    }

    private mutating func step(_ b: UInt8) {
        switch state {
        case .ground:
            if b == 0x1b { state = .esc }
        case .esc:
            switch b {
            case 0x5b: state = .csi; params.removeAll(keepingCapacity: true)          // [
            case 0x5d, 0x50, 0x5f, 0x5e, 0x58: state = .string                        // ] P _ ^ X
            case 0x3d: keypadApplication = true; state = .ground                      // =
            case 0x3e: keypadApplication = false; state = .ground                     // >
            case 0x63: self = TerminalModeTracker()                                   // c: full reset
            case 0x1b: break
            case 0x20...0x2f: state = .escIntermediate
            default: state = .ground
            }
        case .escIntermediate:
            if b == 0x1b { state = .esc } else if !(0x20...0x2f).contains(b) { state = .ground }
        case .csi:
            switch b {
            case 0x20...0x3f: if params.count < Self.maxParams { params.append(b) }
            case 0x40...0x7e: state = .ground; csi(final: b)
            case 0x1b: state = .esc
            case 0x18, 0x1a: state = .ground
            default: break
            }
        case .string:
            if b == 0x07 || b == 0x18 || b == 0x1a { state = .ground } else if b == 0x1b { state = .stringEsc }
        case .stringEsc:
            // ESC \ ends the string. Any other escape starts a new sequence.
            if b == 0x5c { state = .ground } else { state = .esc; step(b) }
        }
    }

    private mutating func csi(final: UInt8) {
        guard params.count < Self.maxParams else { return }
        let lead = params.first
        switch final {
        case 0x68, 0x6c:                                                               // h, l
            guard lead == 0x3f else { return }                                         // ?
            let on = final == 0x68
            for n in Self.numbers(params.dropFirst()) where Self.tracked.contains(n) {
                privateModes[n] = on
                if Self.alternateScreen.contains(n) { scrollRegion = nil }
            }
        case 0x72:                                                                     // r
            guard params.allSatisfy({ (0x30...0x39).contains($0) || $0 == 0x3b }) else { return }
            scrollRegion = params.isEmpty ? nil : params
        case 0x71:                                                                     // q
            if params.last == 0x20 { cursorStyle = Self.numbers(params.dropLast()).first ?? 0 }
        case 0x75:                                                                     // u
            let v = Self.numbers(params.dropFirst())
            if lead == 0x3e {                                                          // > push
                if keyboardFlags.count < 16 { keyboardFlags.append(v.first ?? 0) }
            } else if lead == 0x3c {                                                   // < pop
                keyboardFlags.removeLast(min(keyboardFlags.count, max(1, v.first ?? 1)))
            } else if lead == 0x3d {                                                   // = set
                if keyboardFlags.isEmpty { keyboardFlags.append(v.first ?? 0) } else { keyboardFlags[keyboardFlags.count - 1] = v.first ?? 0 }
            }
        case 0x6d:                                                                     // m
            guard lead == 0x3e else { return }                                         // > 4 ; level
            let v = Self.numbers(params.dropFirst())
            if v.first == 4 { modifyOtherKeys = v.count > 1 ? v[1] : nil }
        case 0x70:                                                                     // p
            if params == [0x21] {                                                      // ! p: soft reset
                for n in [1, 6, 7, 25] { privateModes[n] = nil }
                keypadApplication = false
                scrollRegion = nil
            }
        default:
            break
        }
    }

    private static func numbers<S: Sequence>(_ bytes: S) -> [Int] where S.Element == UInt8 {
        var out = [Int](), cur = 0, any = false
        for b in bytes {
            if (0x30...0x39).contains(b) { cur = min(cur * 10 + Int(b - 0x30), 100_000); any = true }
            else if b == 0x3b { out.append(any ? cur : 0); cur = 0; any = false }
            else { return out }
        }
        if any { out.append(cur) }
        return out
    }

    /// The sequences that put a fresh terminal engine into the tracked modes.
    public var preamble: Data {
        var s = ""
        for n in Self.alternateScreen where privateModes[n] == true { s += "\u{1b}[?\(n)h" }
        for n in privateModes.keys.sorted() where !Self.alternateScreen.contains(n) {
            s += "\u{1b}[?\(n)\(privateModes[n] == true ? "h" : "l")"
        }
        if let r = scrollRegion { s += "\u{1b}[" + String(decoding: r, as: UTF8.self) + "r" }
        if let c = cursorStyle { s += "\u{1b}[\(c) q" }
        if keypadApplication { s += "\u{1b}=" }
        for f in keyboardFlags { s += "\u{1b}[>\(f)u" }
        if let m = modifyOtherKeys { s += "\u{1b}[>4;\(m)m" }
        return Data(s.utf8)
    }
}

/// The most recent output of one session, kept in the host so the session's screen can be drawn
/// again by a terminal engine that starts from nothing (ARCHITECTURE.md, "When the interface's
/// process dies"). Older output is forgotten, but the modes it set are remembered.
public struct ReplayBuffer {
    public static let defaultCapacity = 512 * 1024

    public let capacity: Int
    private var storage = [UInt8]()
    private var head = 0                       // the oldest byte, once the buffer has wrapped
    /// How many bytes were ever appended: the position in the output just after the newest byte.
    public private(set) var total: UInt64 = 0
    private var modes = TerminalModeTracker()  // the modes as of the oldest byte kept

    public init(capacity: Int = ReplayBuffer.defaultCapacity) {
        self.capacity = max(capacity, 16)
    }

    public var count: Int { storage.count }

    public mutating func append(_ data: Data) {
        total += UInt64(data.count)
        let cap = capacity
        data.withUnsafeBytes { (all: UnsafeRawBufferPointer) in
            var src = all
            if src.count >= cap {
                // Everything kept so far is pushed out, and so is the start of this chunk.
                forgetOldest(storage.count)
                let drop = src.count - cap
                modes.feed(UnsafeRawBufferPointer(rebasing: src[..<drop]))
                storage.removeAll(keepingCapacity: true)
                storage.append(contentsOf: UnsafeRawBufferPointer(rebasing: src[drop...]))
                head = 0
                return
            }
            let room = cap - storage.count
            if room > 0 {
                let k = min(room, src.count)
                storage.append(contentsOf: UnsafeRawBufferPointer(rebasing: src[..<k]))
                src = UnsafeRawBufferPointer(rebasing: src[k...])
            }
            let n = src.count
            guard n > 0, let from = src.baseAddress else { return }
            forgetOldest(n)
            let at = head
            let first = min(n, cap - at)
            storage.withUnsafeMutableBytes { dst in
                guard let to = dst.baseAddress else { return }
                (to + at).copyMemory(from: from, byteCount: first)
                if n > first { to.copyMemory(from: from + first, byteCount: n - first) }
            }
            head = (at + n) % cap
        }
    }

    /// The `n` oldest bytes are about to be overwritten: the modes they set are kept.
    private mutating func forgetOldest(_ count: Int) {
        guard count > 0, !storage.isEmpty else { return }
        let n = min(count, storage.count)
        let at = head
        let first = min(n, storage.count - at)
        var m = modes
        storage.withUnsafeBytes { all in
            m.feed(UnsafeRawBufferPointer(rebasing: all[at..<at + first]))
            if n > first { m.feed(UnsafeRawBufferPointer(rebasing: all[0..<n - first])) }
        }
        modes = m
    }

    /// The modes to set, then the kept output from the first point where it can be cut cleanly:
    /// between escape sequences and between characters.
    public func snapshot() -> Data {
        var m = modes
        let n = storage.count
        var i = 0
        while i < n {
            let b = storage[(head + i) % n]
            if m.isGround && b & 0xC0 != 0x80 { break }
            m.feed(byte: b)
            i += 1
        }
        var out = m.preamble
        let start = n == 0 ? 0 : (head + i) % n
        if i < n {
            if start < head || head == 0 {
                out.append(contentsOf: storage[start..<(start < head ? head : n)])
            } else {
                out.append(contentsOf: storage[start..<n])
                out.append(contentsOf: storage[0..<head])
            }
        }
        return out
    }
}
