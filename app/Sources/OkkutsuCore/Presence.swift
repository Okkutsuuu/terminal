import Foundation

/// The four states a session's presence glyph shows.
public enum PresenceState: String, Codable, Sendable {
    case idle, working, done, needs
}

/// Why a session needs the person.
public enum NoticeCause: String, Codable, CaseIterable, Sendable {
    case permission, question, auth, error, notification, bell
}

public struct Presence: Equatable, Sendable {
    public var state: PresenceState = .idle
    /// The tab shows the notice (an ink capsule with words) until the person touches the session.
    public var notice = false
    public var cause: NoticeCause?
    /// A few words for the notice: "Wants to run a command".
    public var reason: String?
    /// The agent reporting through OSC 7501, by its own id: "claude-code", "codex".
    public var agent: String?
    /// True while an agent reports its state. Bell and notification sequences are then ignored,
    /// because the agent's own report is the better source.
    public var reporting = false

    public init() {}
}

/// Presence for one session, driven only by what the session's program reports.
/// Presence is never guessed from the text on screen.
public struct PresenceMachine: Sendable {
    public private(set) var presence = Presence()
    /// The session is focused and its window is the active one.
    public private(set) var focused = false
    /// Causes that raise a notice. Others still change the glyph, but quietly.
    public var speaking: Set<NoticeCause>

    public init(speaking: Set<NoticeCause> = Set(NoticeCause.allCases)) { self.speaking = speaking }

    /// Returns true when the presence changed.
    @discardableResult
    public mutating func handle(_ signal: SignalScanner.Signal) -> Bool {
        let before = presence
        switch signal {
        case .status(let kv): status(kv)
        case .notify(_, let body):
            if !presence.reporting && !focused { raise(.notification, reason: Self.shorten(body)) }
        case .bell:
            if !presence.reporting && !focused { raise(.bell, reason: "Rang the bell") }
        case .title:
            break
        }
        return presence != before
    }

    private mutating func status(_ kv: [String: String]) {
        let state = kv["state"] ?? ""
        if let app = kv["app"], !app.isEmpty { presence.agent = app }
        presence.reporting = state != "clear"
        switch state {
        case "working":
            settle(.working)
        case "blocked":
            let cause: NoticeCause = ["question": .question, "auth": .auth][kv["kind"] ?? ""] ?? .permission
            raise(cause, reason: Self.reason(kind: kv["kind"], message: kv["msg"]))
        case "error":
            raise(.error, reason: "Stopped with an error")
        case "done":
            settle(focused ? .idle : .done)
        case "idle":
            settle(.idle)
        case "clear":
            settle(.idle)
            presence.agent = nil
        default:
            break
        }
    }

    /// What an agent that Okkutsu talks to directly (Unified Mode) is doing, in the same terms
    /// as a terminal agent's own reports.
    public enum Report: Equatable, Sendable {
        case working, done, idle, failed
        case needs(NoticeCause, String)
        /// The agent is gone.
        case cleared
    }

    @discardableResult
    public mutating func report(_ r: Report, app: String) -> Bool {
        let before = presence
        presence.agent = app
        presence.reporting = r != .cleared
        switch r {
        case .working: settle(.working)
        case .done: settle(focused ? .idle : .done)
        case .idle: settle(.idle)
        case .failed: raise(.error, reason: "Stopped with an error")
        case .needs(let cause, let reason): raise(cause, reason: Self.shorten(reason))
        case .cleared:
            settle(.idle)
            presence.agent = nil
        }
        return presence != before
    }

    /// Enter "needs you". A repeat of the same request does not bring back a notice the person
    /// already dismissed by touching the session.
    private mutating func raise(_ cause: NoticeCause, reason: String) {
        let repeated = presence.state == .needs && presence.cause == cause && presence.reason == reason
        presence.state = .needs
        presence.cause = cause
        presence.reason = reason
        if !repeated { presence.notice = speaking.contains(cause) }
    }

    private mutating func settle(_ state: PresenceState) {
        presence.state = state
        presence.notice = false
        presence.cause = nil
        presence.reason = nil
    }

    /// Focus moved to or away from this session. Finished clears once the person looks.
    @discardableResult
    public mutating func setFocused(_ on: Bool) -> Bool {
        let before = presence
        focused = on
        if on && presence.state == .done { presence.state = .idle }
        return presence != before
    }

    /// The person clicked in the session or typed into it. The notice goes; an agent that is
    /// still waiting keeps its "needs you" glyph until it reports something else.
    @discardableResult
    public mutating func touched() -> Bool {
        let before = presence
        presence.notice = false
        if presence.cause == .bell || presence.cause == .notification { settle(.idle) }
        if presence.state == .done { presence.state = .idle }
        return presence != before
    }

    @discardableResult
    public mutating func exited() -> Bool {
        let before = presence
        presence = Presence()
        return presence != before
    }

    /// A few words for the notice. The agent's own message can hold a whole command line, which
    /// is not shown in the chrome.
    public static func reason(kind: String?, message: String?) -> String {
        let m = (message ?? "").lowercased()
        switch kind {
        case "question": return "Has a question"
        case "auth": return "Needs you to sign in"
        default:
            if m.contains("trust") { return "Asks to trust this folder" }
            if m.contains("bash") || m.contains("command") || m.contains("run ") { return "Wants to run a command" }
            if m.contains("edit") || m.contains("write") || m.contains("file") { return "Wants to change a file" }
            if m.contains("fetch") || m.contains("web") { return "Wants to open a web page" }
            return "Wants your permission"
        }
    }

    static func shorten(_ text: String, limit: Int = 60) -> String {
        let line = text.split(whereSeparator: \.isNewline).first.map(String.init) ?? text
        return line.count <= limit ? line : String(line.prefix(limit - 1)) + "…"
    }
}
