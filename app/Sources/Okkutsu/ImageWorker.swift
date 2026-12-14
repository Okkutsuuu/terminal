import Foundation
import Network
import WebKit
import OkkutsuCore

/// Where a picture the person pasted, dropped or chose is opened (D-038).
///
/// Opening a picture means running a decoder over bytes that came from anywhere, and decoders
/// are where malformed files do their damage. So no picture is ever opened in this process, nor
/// in the interface's, which can type into every terminal. It is opened in a web view of its own
/// that has nothing: no page of Okkutsu's, no message handler, no stored data. One function runs
/// there (web/js/imagework.js); it draws the picture and gives back its pixels. Only that return
/// value comes back, it is checked here like a stranger's, and the PNG or JPEG that is used from
/// then on is written by the host from those pixels (`PictureEncoder`). Nothing that process
/// made is ever read as a picture file again. If the picture breaks its process, the process is
/// gone and the picture is refused.
///
/// One picture at a time. The web view is made when first needed and let go when the work is
/// done, so a later picture does not meet a process an earlier one has been through.
/// Lives on the main thread.
final class ImageWorker: NSObject, WKNavigationDelegate {
    struct Prepared {
        let data: Data
        /// "image/png" or "image/jpeg".
        let mime: String
        /// A small JPEG as a `data:` address, written by the host: safe to show as it is.
        let thumb: String
        let width: Int
        let height: Int
        let sourceWidth: Int
        let sourceHeight: Int
    }

    private struct Job {
        let data: Data
        let mime: String
        let done: (Prepared?) -> Void
    }

    private static let encoding = DispatchQueue(label: "okkutsu.pictures", qos: .userInitiated)

    private let source: String
    private var view: WKWebView?
    private var ready = false
    private var queue: [Job] = []
    private var running: ((Prepared?) -> Void)?
    private var turn = 0
    private var idle: DispatchWorkItem?

    /// `script` is the bundled imagework.js.
    init(script: URL) {
        source = (try? String(contentsOf: script, encoding: .utf8)) ?? ""
        super.init()
    }

    /// Opens a picture and gives it back drawn afresh. `mime` is what its first bytes say it is.
    /// `done` is called once, on the main thread, with nil when the picture could not be opened.
    func prepare(_ data: Data, mime: String, done: @escaping (Prepared?) -> Void) {
        queue.append(Job(data: data, mime: mime, done: done))
        next()
    }

    /// Nothing more is coming for now: the web view is let go at once.
    func rest() {
        guard running == nil, queue.isEmpty else { return }
        idle?.cancel()
        discard()
    }

    private func next() {
        guard running == nil, !queue.isEmpty else { return }
        idle?.cancel()
        if source.isEmpty {
            let all = queue
            queue.removeAll()
            for job in all { job.done(nil) }
            return
        }
        guard let view else { open(); return }
        guard ready else { return }
        let job = queue.removeFirst()
        running = job.done
        turn += 1
        let mine = turn
        // A picture that never comes back is given up on, and its web view with it.
        DispatchQueue.main.asyncAfter(deadline: .now() + 30) { [weak self] in
            guard let self, self.turn == mine, self.running != nil else { return }
            self.discard()
            self.finish(mine, nil)
        }
        let limits: [String: Any] = ["edge": Pictures.edge]
        view.callAsyncJavaScript(source + "\nreturn await prepareImage(b64, type, limits);",
                                 arguments: ["b64": job.data.base64EncodedString(), "type": job.mime, "limits": limits],
                                 in: nil, in: .defaultClient) { [weak self] result in
            guard case .success(let value) = result, let answer = value as? [String: Any] else { self?.finish(mine, nil); return }
            // Checking the answer and writing the picture out is work: not on the main thread.
            Self.encoding.async {
                let made = Self.made(answer)
                DispatchQueue.main.async { self?.finish(mine, made) }
            }
        }
    }

    private func finish(_ mine: Int, _ result: Prepared?) {
        guard turn == mine, let done = running else { return }
        running = nil
        done(result)
        next()
        if running == nil && queue.isEmpty && view != nil {
            // Whoever gave the work says when it is over (`rest`); this is for when nobody does.
            let item = DispatchWorkItem { [weak self] in
                guard let self, self.running == nil, self.queue.isEmpty else { return }
                self.discard()
            }
            idle = item
            DispatchQueue.main.asyncAfter(deadline: .now() + 20, execute: item)
        }
    }

    /// What came back, taken only if it is exactly what was asked for: a size within the bounds
    /// and that many pixels, no more and no fewer. Nil for anything else.
    static func pixels(_ d: [String: Any]) -> (data: Data, width: Int, height: Int, sourceWidth: Int, sourceHeight: Int)? {
        guard let w = d["width"] as? Int, let h = d["height"] as? Int, (1...Pictures.edge).contains(w), (1...Pictures.edge).contains(h),
              let sw = d["sourceWidth"] as? Int, let sh = d["sourceHeight"] as? Int, sw >= w, sh >= h, sw < 1_000_000, sh < 1_000_000,
              let text = d["pixels"] as? String, text.utf8.count == (w * h * 4 + 2) / 3 * 4,
              let data = Data(base64Encoded: text), data.count == w * h * 4 else { return nil }
        return (data, w, h, sw, sh)
    }

    /// The picture written out by the host from the pixels that came back.
    static func made(_ d: [String: Any]) -> Prepared? {
        guard let p = pixels(d), let e = PictureEncoder.encode(pixels: p.data, width: p.width, height: p.height) else { return nil }
        return Prepared(data: e.data, mime: e.mime, thumb: "data:image/jpeg;base64," + e.preview.base64EncodedString(),
                        width: e.width, height: e.height, sourceWidth: p.sourceWidth, sourceHeight: p.sourceHeight)
    }

    // MARK: The web view

    private func open() {
        let wc = WKWebViewConfiguration()
        let store = WKWebsiteDataStore.nonPersistent()
        // The page may load nothing (its own policy, below). That policy is kept by the very
        // process a bad picture would take over, so the same is asked of WebKit's network
        // process, which is another: everything this web view could ask for goes to a proxy
        // that is not there, and is not tried any other way.
        var nowhere = ProxyConfiguration(socksv5Proxy: NWEndpoint.hostPort(host: "127.0.0.1", port: 9))
        nowhere.allowFailover = false
        store.proxyConfigurations = [nowhere]
        wc.websiteDataStore = store
        wc.preferences.javaScriptCanOpenWindowsAutomatically = false
        // Not in any window: it must still be let run.
        wc.preferences.inactiveSchedulingPolicy = .none
        let v = WKWebView(frame: CGRect(x: 0, y: 0, width: 64, height: 64), configuration: wc)
        v.navigationDelegate = self
        view = v
        ready = false
        // An empty page that may load nothing at all. The function is handed in from here.
        v.loadHTMLString("<!doctype html><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'\"><title></title>", baseURL: nil)
        // A page that never finishes loading must not hold pictures up for ever.
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self, weak v] in
            guard let self, let v, self.view === v, !self.ready else { return }
            self.failed(v)
        }
    }

    private func discard() {
        view?.navigationDelegate = nil
        view = nil
        ready = false
    }

    /// Only its own empty page ever loads there: an `about:` address reaches nothing.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.scheme == "about" ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView === view else { return }
        ready = true
        next()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed(webView) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(webView) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { failed(webView) }

    /// The web view is no use any more. The picture in hand, if any, is refused; with none in
    /// hand (the page itself did not load) the next one waiting is, so nothing waits for ever.
    private func failed(_ webView: WKWebView) {
        guard webView === view else { return }
        discard()
        if running != nil { finish(turn, nil); return }
        if !queue.isEmpty { queue.removeFirst().done(nil) }
        next()
    }
}
