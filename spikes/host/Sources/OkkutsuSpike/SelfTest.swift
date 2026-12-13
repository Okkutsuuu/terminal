import AppKit
import WebKit

/// Scripted checks for the Phase Zero spike. Writes results.json and snapshots to the results dir.
final class SelfTest {
    let resultsDir: URL
    let scratchDir: String
    private var r: [String: Any] = [:]
    private var webKitBaseline: Set<Int32> = []

    init(resultsDir: URL, scratchDir: String) {
        self.resultsDir = resultsDir
        self.scratchDir = scratchDir
        try? FileManager.default.createDirectory(at: resultsDir, withIntermediateDirectories: true)
    }

    func uiReady(at seconds: Double, info: [String: Any]) {
        r["startup_ms_to_ui_ready"] = Int(seconds * 1000)
        r["ui_info"] = info.filter { $0.key != "type" }
    }

    func terminalResults(_ body: [String: Any]) { r["terminal"] = body.filter { $0.key != "type" } }
    func note(_ s: String) { r["note"] = s }
    private var checks: [String: Any] = [:]
    func check(_ name: String, _ value: Any) { checks[name] = value; r["terminal_checks"] = checks }
    private var steps: [[String: Any]] = []
    private var signals: [[String: Any]] = []
    func progress(_ step: String, active: Bool, visible: Bool) {
        r["terminal_last_step"] = step
        steps.append(["step": step, "app_active": active, "window_visible": visible]); r["terminal_steps"] = steps
    }
    func signal(_ s: [String: Any]) { if signals.count < 200 { signals.append(s) }; r["native_signals"] = signals }

    // MARK: Stage

    /// A six-second synthetic clip in a local page, so media checks do not depend on any website.
    @discardableResult
    func loadNeutral(_ stage: StageController) -> Bool {
        guard let mp4 = try? Data(contentsOf: Bundle.main.resourceURL!.appendingPathComponent("testmedia/test.mp4")) else { return false }
        let html = """
        <!doctype html><title>Neutral test video</title><body style="margin:0;background:#000">
        <video id=v autoplay muted loop playsinline style="width:100%;height:100%"></video>
        <script>const b=Uint8Array.fromBase64?Uint8Array.fromBase64("\(mp4.base64EncodedString())"):Uint8Array.from(atob("\(mp4.base64EncodedString())"),c=>c.charCodeAt(0));
        document.getElementById('v').src=URL.createObjectURL(new Blob([b],{type:'video/mp4'}));</script>
        """
        stage.webView.loadHTMLString(html, baseURL: URL(string: "https://neutral.okkutsu.invalid/"))
        return true
    }

    @MainActor
    func runStage(_ stage: StageController, window: NSWindow, bridge: UIBridge) async {
        var s: [String: Any] = [:]
        func wait(_ sec: Double) async { try? await Task.sleep(nanoseconds: UInt64(sec * 1e9)) }

        // 1. A neutral local video, so WebKit's media API is checked without any site in the way.
        if loadNeutral(stage) {
            await wait(3)
            var n: [String: Any] = [:]
            n["state_after_load"] = await stage.playbackState()
            n["report_after_load"] = stage.lastReport
            n["page_world_sees_webkit"] = await stage.pageWorld("return typeof window.webkit") ?? "error"
            n["page_world_sees_stage_handler"] = await stage.pageWorld("return typeof (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.stage)") ?? "error"
            n["page_world_sees_okkutsu_handler"] = await stage.pageWorld("return typeof (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.okkutsu)") ?? "error"
            n["isolated_world_sees_stage_handler"] = await stage.isolated("return typeof webkit.messageHandlers.stage") ?? "error"
            n["page_fetch_of_app_scheme"] = await stage.pageWorld("try { await fetch('okkutsu://app/index.html'); return 'loaded' } catch (e) { return 'blocked: ' + e.name }") ?? "error"
            await stage.pauseAll(); await wait(0.5)
            n["state_after_pauseAll"] = await stage.playbackState()
            _ = await stage.isolated("await document.querySelector('video').play(); return true"); await wait(0.8)
            n["state_after_isolated_play"] = await stage.playbackState()
            _ = await stage.isolated("document.querySelector('video').muted = true; return true")
            n["muted_via_isolated_world"] = await stage.isolated("return document.querySelector('video').muted") ?? "error"
            stage.webView.isHidden = true; await wait(2)
            n["state_while_view_hidden"] = await stage.playbackState()
            stage.webView.isHidden = false
            n["snapshot_mean_luma"] = await snapshot(stage.webView, name: "stage-neutral.png")
            n["float_and_dock"] = await floatAndDock(stage, window: window)
            await stage.suspend(true); await wait(0.5)
            n["state_when_suspended"] = await stage.playbackState()
            let probe = "const v = document.querySelector('video'); return {paused: v.paused, t: v.currentTime}"
            let s1 = await stage.isolated(probe); await wait(1.5); let s2 = await stage.isolated(probe)
            n["page_view_while_suspended"] = ["t0": s1 ?? NSNull(), "t1_5s": s2 ?? NSNull()]
            await stage.suspend(false); await wait(0.8)
            n["state_after_unsuspend"] = await stage.playbackState()
            // The person pauses, then an agent suspends and releases: their pause must survive.
            await stage.pauseAll(); await wait(0.3)
            await stage.suspend(true); await wait(0.5); await stage.suspend(false); await wait(0.8)
            n["manual_pause_survives_suspend_release"] = await stage.playbackState()
            _ = await stage.isolated("await document.querySelector('video').play(); return true"); await wait(0.5)
            // Navigation policy: a page trying to reach local files or the app's own scheme.
            _ = await stage.pageWorld("location.href = 'file:///etc/hosts'; return true"); await wait(0.5)
            _ = await stage.pageWorld("location.href = 'okkutsu://app/index.html'; return true"); await wait(0.5)
            n["blocked_navigations"] = stage.blockedNavigations
            n["url_after_blocked_navigations"] = stage.webView.url?.absoluteString ?? "nil"
            n["user_agent"] = await stage.pageWorld("return navigator.userAgent") ?? "error"
            s["neutral_video"] = n
        } else {
            s["neutral_video"] = "missing testmedia/test.mp4"
        }

        // 2-5. Real sites. These record what happens; they do not click consent or sign-in.
        let sites: [(String, String, Double)] = [
            ("youtube_watch", "https://www.youtube.com/watch?v=aqz-KE-bpKQ", 9),
            ("youtube_embed_top_level", "https://www.youtube.com/embed/aqz-KE-bpKQ?autoplay=1&mute=1", 7),
            ("google_sign_in", "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F", 6),
            ("instagram_reels", "https://www.instagram.com/reels/", 7),
        ]
        for (key, url, secs) in sites {
            stage.load(URL(string: url)!)
            await wait(secs)
            var o: [String: Any] = ["requested": url]
            o["final_url"] = stage.webView.url?.absoluteString ?? "nil"
            o["title"] = stage.webView.title ?? ""
            o["state"] = await stage.playbackState()
            o["report"] = stage.lastReport
            let probe = "const v = [...document.querySelectorAll('video')].sort((a,b) => (b.videoWidth*b.videoHeight) - (a.videoWidth*a.videoHeight))[0]; if (!v) return null; v.muted = true; return {t: v.currentTime, w: v.videoWidth, h: v.videoHeight, paused: v.paused, count: document.querySelectorAll('video').length}"
            let p1 = await stage.isolated(probe); await wait(4); let p2 = await stage.isolated(probe)
            o["main_video_t0"] = p1 ?? NSNull(); o["main_video_t4s"] = p2 ?? NSNull()
            o["text_excerpt"] = await stage.isolated("return (document.body ? document.body.innerText : '').replace(/\\s+/g,' ').slice(0, 400)") ?? "error"
            o["snapshot_mean_luma"] = await snapshot(stage.webView, name: "stage-\(key).png")
            s[key] = o
        }
        s["popup_requests"] = stage.popupRequests
        r["stage"] = s
        r["bridge_rejected_messages"] = bridge.rejectedMessages
        r["memory"] = measureMemory()
    }

    var smartFocusLog: (() -> [[String: Any]])?

    /// Move the live Stage web view into an always-on-top panel and back, checking playback survives.
    @MainActor
    private func floatAndDock(_ stage: StageController, window: NSWindow) async -> [String: Any] {
        var o: [String: Any] = [:]
        let original = stage.webView.frame
        let panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 360, height: 202),
                            styleMask: [.titled, .closable, .resizable, .utilityWindow, .nonactivatingPanel],
                            backing: .buffered, defer: false)
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.isFloatingPanel = true
        panel.hidesOnDeactivate = false
        if let screen = NSScreen.main?.visibleFrame { panel.setFrameOrigin(NSPoint(x: screen.maxX - 380, y: screen.minY + 20)) }
        stage.webView.removeFromSuperview()
        stage.webView.frame = panel.contentView!.bounds
        stage.webView.autoresizingMask = [.width, .height]
        panel.contentView!.addSubview(stage.webView)
        panel.orderFrontRegardless()
        try? await Task.sleep(nanoseconds: 1_500_000_000)
        o["state_while_floating"] = await stage.playbackState()
        o["panel_level_floating"] = panel.level == .floating
        stage.webView.removeFromSuperview()
        stage.webView.frame = original
        stage.webView.autoresizingMask = [.minXMargin, .minYMargin]
        window.contentView!.addSubview(stage.webView)
        panel.close()
        try? await Task.sleep(nanoseconds: 1_000_000_000)
        o["state_after_dock"] = await stage.playbackState()
        return o
    }

    @MainActor
    func snapshot(_ wv: WKWebView, name: String) async -> Double {
        guard let image = try? await wv.takeSnapshot(configuration: nil),
              let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff) else { return -1 }
        if let png = rep.representation(using: .png, properties: [:]) {
            try? png.write(to: resultsDir.appendingPathComponent(name))
        }
        // Mean luma over a coarse grid: tells a black (undrawn) video layer from a real frame.
        var sum = 0.0, count = 0.0
        let stepX = max(1, rep.pixelsWide / 40), stepY = max(1, rep.pixelsHigh / 40)
        for x in stride(from: 0, to: rep.pixelsWide, by: stepX) {
            for y in stride(from: 0, to: rep.pixelsHigh, by: stepY) {
                if let c = rep.colorAt(x: x, y: y)?.usingColorSpace(.deviceRGB) {
                    sum += 0.2126 * c.redComponent + 0.7152 * c.greenComponent + 0.0722 * c.blueComponent; count += 1
                }
            }
        }
        return count > 0 ? (sum / count * 1000).rounded() / 1000 : -1
    }

    // MARK: Memory

    func recordWebKitBaseline() { webKitBaseline = Set(webKitProcesses().map { $0.pid }) }

    private func webKitProcesses() -> [(pid: Int32, rssKB: Int, name: String)] {
        let p = Process(); p.executableURL = URL(fileURLWithPath: "/bin/ps"); p.arguments = ["-axo", "pid=,rss=,comm="]
        let pipe = Pipe(); p.standardOutput = pipe
        try? p.run()
        // Read before waiting: ps writes more than a pipe buffer holds and would block forever.
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        p.waitUntilExit()
        let out = String(data: data, encoding: .utf8) ?? ""
        return out.split(separator: "\n").compactMap { line in
            let parts = line.split(separator: " ", maxSplits: 2, omittingEmptySubsequences: true)
            guard parts.count == 3, parts[2].contains("com.apple.WebKit"), let pid = Int32(parts[0]), let rss = Int(parts[1]) else { return nil }
            return (pid, rss, String(parts[2]).components(separatedBy: "/").last ?? "")
        }
    }

    private func measureMemory() -> [String: Any] {
        var usage = rusage_info_v4()
        let ok = withUnsafeMutablePointer(to: &usage) {
            $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(getpid(), RUSAGE_INFO_V4, $0) }
        }
        let ours = webKitProcesses().filter { !webKitBaseline.contains($0.pid) }
        return [
            "host_phys_footprint_mb": ok == 0 ? Int(usage.ri_phys_footprint / 1_048_576) : -1,
            "new_webkit_processes": ours.map { ["name": $0.name, "rss_mb": $0.rssKB / 1024] },
            "note": "WebKit processes that appeared after launch; another app starting WebKit at the same time would be counted too",
        ]
    }

    func write() {
        if let log = smartFocusLog?() { r["smart_focus"] = log }
        r["machine"] = machineInfo()
        r["finished_at"] = ISO8601DateFormatter().string(from: Date())
        if let data = try? JSONSerialization.data(withJSONObject: r, options: [.prettyPrinted, .sortedKeys]) {
            try? data.write(to: resultsDir.appendingPathComponent("results.json"))
        }
    }

    private func machineInfo() -> [String: Any] {
        var size = 0; sysctlbyname("machdep.cpu.brand_string", nil, &size, nil, 0)
        var cpu = [CChar](repeating: 0, count: size); sysctlbyname("machdep.cpu.brand_string", &cpu, &size, nil, 0)
        return ["cpu": String(cString: cpu), "memory_gb": ProcessInfo.processInfo.physicalMemory / 1_073_741_824,
                "os": ProcessInfo.processInfo.operatingSystemVersionString]
    }
}
