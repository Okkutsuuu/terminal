import Foundation

/// Minimal Smart Focus for the spike: agent status (OSC 7501, detected natively) → Stage media.
/// Uses WebKit's suspend rather than pause, so releasing it only restarts media that was playing;
/// anything the person paused stays paused.
final class SmartFocus {
    private let stage: StageController
    private var suspendedForAgent = false
    private(set) var log: [[String: Any]] = []
    var resumeWhenAgentContinues = true

    init(stage: StageController) { self.stage = stage }

    func handle(_ signal: [String: Any]) {
        guard signal["kind"] as? String == "status", let f = signal["fields"] as? [String: String],
              let state = f["state"], let detectedAt = signal["t"] as? TimeInterval else { return }
        Task { @MainActor in
            if state == "blocked", !self.suspendedForAgent {
                let before = await self.stage.playbackState()
                if before == "playing" { await self.stage.suspend(true); self.suspendedForAgent = true }
                self.log.append(["event": "blocked", "app": f["app"] ?? "", "kind": f["kind"] ?? "", "msg": f["msg"] ?? "",
                                 "media_before": before, "media_after": await self.stage.playbackState(),
                                 "action": before == "playing" ? "suspended" : "none",
                                 "ms_from_bytes_to_action": Int((ProcessInfo.processInfo.systemUptime - detectedAt) * 1000)])
            } else if self.suspendedForAgent, ["working", "idle", "clear", "done"].contains(state) {
                if self.resumeWhenAgentContinues { await self.stage.suspend(false) }
                self.suspendedForAgent = false
                self.log.append(["event": state, "action": self.resumeWhenAgentContinues ? "released" : "left suspended",
                                 "media_after": await self.stage.playbackState()])
            }
        }
    }
}
