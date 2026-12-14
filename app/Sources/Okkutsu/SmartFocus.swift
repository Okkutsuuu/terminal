import AppKit
import UserNotifications
import OkkutsuCore

/// Smart Focus tells the person an agent is waiting, and can quiet the Stage while it does.
/// It never answers for them, never moves focus and never sends keystrokes.
final class SmartFocus: NSObject, UNUserNotificationCenterDelegate {
    enum Quiet: String { case suspended, muted }

    private let settings: SettingsStore
    private let stage: () -> StageController?
    /// Sessions the media was quieted for, oldest first.
    private(set) var quietedFor: [Int] = []
    private(set) var quiet: Quiet?
    var nameOf: ((Int) -> String)?
    var onChange: (() -> Void)?
    var onOpenSession: ((Int) -> Void)?
    /// What Smart Focus did, for the self-test.
    private(set) var log: [[String: Any]] = []
    private var notificationsReady = false

    init(settings: SettingsStore, stage: @escaping () -> StageController?) {
        self.settings = settings
        self.stage = stage
        super.init()
    }

    var pausedForText: String? {
        guard quiet != nil, let first = quietedFor.first, let name = nameOf?(first) else { return nil }
        return quietedFor.count > 1 ? "\(name) and \(quietedFor.count - 1) more" : name
    }

    func presenceChanged(id: Int, before: Presence, after: Presence) {
        if after.notice && !before.notice { noticeRaised(id: id, presence: after) }
        if before.state == .needs && after.state != .needs { agentContinued(id: id) }
        if before.state != .done && after.state == .done && settings.bool("smartFocus.onFinish") && !NSApp.isActive {
            notify(id: id, title: "\(nameOf?(id) ?? "A session") finished", body: "Finished its turn.")
        }
    }

    private func noticeRaised(id: Int, presence: Presence) {
        let mode = settings.string("smartFocus.mode")
        var action = "none"
        if let stage = stage(), stage.isPlaying || quiet != nil {
            let state = stage.state
            if mode == "pause", state["canPause"] as? Bool == true {
                if quiet == nil { Task { await stage.suspend(true) }; quiet = .suspended }
                action = "suspend"
            } else if mode == "mute", state["canMute"] as? Bool == true {
                if quiet == nil { Task { await stage.mute(true) }; quiet = .muted }
                action = "mute"
            }
            if quiet != nil && !quietedFor.contains(id) { quietedFor.append(id) }
        }
        log.append(["session": id, "event": "notice", "cause": presence.cause?.rawValue ?? "", "action": action, "mode": mode])
        if mode != "off", settings.bool("smartFocus.systemNotifications"), !NSApp.isActive {
            let name = nameOf?(id) ?? "A session"
            notify(id: id, title: "\(name) needs you", body: presence.reason ?? "")
        }
        onChange?()
    }

    private func agentContinued(id: Int) {
        guard let i = quietedFor.firstIndex(of: id) else { return }
        quietedFor.remove(at: i)
        if quietedFor.isEmpty, settings.bool("smartFocus.resume") { release(reason: "agent continued") } else { onChange?() }
    }

    /// The session went away: it no longer holds the media.
    func sessionClosed(_ id: Int) { agentContinued(id: id) }

    /// The Stage's web view was replaced (another profile): what was quieted went with it.
    func stageReplaced() {
        guard quiet != nil else { return }
        log.append(["event": "release", "reason": "stage replaced", "was": quiet?.rawValue ?? ""])
        quiet = nil
        quietedFor = []
        onChange?()
    }

    /// The person pressed play (or unmute): Smart Focus lets go.
    func personResumed() {
        guard quiet != nil else { return }
        release(reason: "person")
    }

    private func release(reason: String) {
        guard let q = quiet, let stage = stage() else { quiet = nil; quietedFor = []; onChange?(); return }
        switch q {
        case .suspended: Task { await stage.suspend(false) }
        case .muted: Task { await stage.mute(false) }
        }
        log.append(["event": "release", "reason": reason, "was": q.rawValue])
        quiet = nil
        quietedFor = []
        onChange?()
    }

    // MARK: System notifications

    func requestAuthorization(_ done: @escaping (Bool) -> Void) {
        guard Bundle.main.bundleIdentifier != nil else { done(false); return }
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
            DispatchQueue.main.async { self.notificationsReady = granted; done(granted) }
        }
    }

    func setUp() {
        guard Bundle.main.bundleIdentifier != nil else { return }
        UNUserNotificationCenter.current().delegate = self
        UNUserNotificationCenter.current().getNotificationSettings { s in
            DispatchQueue.main.async { self.notificationsReady = s.authorizationStatus == .authorized }
        }
    }

    private func notify(id: Int, title: String, body: String) {
        guard notificationsReady else { return }
        let c = UNMutableNotificationContent()
        c.title = title
        c.body = body
        c.userInfo = ["session": id]
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "okkutsu-session-\(id)", content: c, trigger: nil))
        log.append(["session": id, "event": "system-notification"])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler done: @escaping () -> Void) {
        if let id = response.notification.request.content.userInfo["session"] as? Int {
            DispatchQueue.main.async { NSApp.activate(ignoringOtherApps: true); self.onOpenSession?(id) }
        }
        done()
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
        done([])  // In front, the tab already shows the notice.
    }
}
