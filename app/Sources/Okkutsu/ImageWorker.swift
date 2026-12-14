import Foundation
import WebKit
import OkkutsuCore

/// Where a picture the person pasted, dropped or chose is opened (D-038).
///
/// Opening a picture means running a decoder over bytes that came from anywhere, and decoders
/// are where malformed files do their damage. So no picture is ever opened in this process, nor
/// in the interface's, which can type into every terminal. It is opened in a web view of its own
/// that has nothing: no page, no network, no message handler, no files. One function runs there
/// (web/js/imagework.js); it draws the picture and writes it out again as a new PNG or JPEG. That
/// result is all that comes back, and it is checked here like a stranger's before it is used.
/// If the picture breaks its process, the process is gone and the picture is refused.
///
/// One picture at a time. The web view is made when first needed and let go when idle.
/// Lives on the main thread.
final class ImageWorker: NSObject, WKNavigationDelegate {
    struct Prepared {
        let data: Data
        /// "image/png" or "image/jpeg".
        let mime: String
        /// A small JPEG as a `data:` address, checked: safe to show as it is.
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

    private let source: String
    private var view: WKWebView?
    private var ready = false
    private var queue: [Job] = []
    private var running: ((Prepared?) -> Void)?
    private var turn = 0
    private var rest: DispatchWorkItem?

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

    private func next() {
        guard running == nil, !queue.isEmpty else { return }
        rest?.cancel()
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
        let limits: [String: Any] = ["edge": Pictures.edge, "bytes": Pictures.weight, "thumb": Pictures.preview]
        view.callAsyncJavaScript(source + "\nreturn await prepareImage(b64, type, limits);",
                                 arguments: ["b64": job.data.base64EncodedString(), "type": job.mime, "limits": limits],
                                 in: nil, in: .defaultClient) { [weak self] result in
            var out: Prepared?
            if case .success(let value) = result, let d = value as? [String: Any] { out = Self.checked(d) }
            self?.finish(mine, out)
        }
    }

    private func finish(_ mine: Int, _ result: Prepared?) {
        guard turn == mine, let done = running else { return }
        running = nil
        done(result)
        next()
        if running == nil && queue.isEmpty {
            let item = DispatchWorkItem { [weak self] in
                guard let self, self.running == nil, self.queue.isEmpty else { return }
                self.discard()
            }
            rest = item
            DispatchQueue.main.asyncAfter(deadline: .now() + 60, execute: item)
        }
    }

    /// What came back, taken only if it is exactly what was asked for: a PNG or JPEG that begins
    /// as one, within the bounds, with a preview that is a small JPEG and nothing else.
    static func checked(_ d: [String: Any]) -> Prepared? {
        guard let type = d["type"] as? String, type == "image/png" || type == "image/jpeg",
              let url = d["data"] as? String, let data = Pictures.dataURL(url, type: type),
              !data.isEmpty, data.count <= Pictures.weight, Pictures.kind(of: data)?.mime == type else { return nil }
        guard let thumb = d["thumb"] as? String, let small = Pictures.dataURL(thumb, type: "image/jpeg"),
              !small.isEmpty, small.count <= 200_000, Pictures.kind(of: small)?.mime == "image/jpeg" else { return nil }
        guard let w = d["width"] as? Int, let h = d["height"] as? Int, (1...Pictures.edge).contains(w), (1...Pictures.edge).contains(h),
              let sw = d["sourceWidth"] as? Int, let sh = d["sourceHeight"] as? Int, sw >= w, sh >= h, sw < 1_000_000, sh < 1_000_000 else { return nil }
        return Prepared(data: data, mime: type, thumb: thumb, width: w, height: h, sourceWidth: sw, sourceHeight: sh)
    }

    // MARK: The web view

    private func open() {
        let wc = WKWebViewConfiguration()
        wc.websiteDataStore = .nonPersistent()
        wc.preferences.javaScriptCanOpenWindowsAutomatically = false
        // Not in any window: it must still be let run.
        wc.preferences.inactiveSchedulingPolicy = .none
        let v = WKWebView(frame: CGRect(x: 0, y: 0, width: 64, height: 64), configuration: wc)
        v.navigationDelegate = self
        view = v
        ready = false
        // An empty page that may load nothing at all. The function is handed in from here.
        v.loadHTMLString("<!doctype html><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'\"><title></title>", baseURL: nil)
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
