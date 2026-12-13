import Foundation
import WebKit
import UniformTypeIdentifiers

/// The privileged side of the security boundary.
/// The interface web view loads only bundled files from okkutsu://app/ and is the only page
/// that can reach the PTY. Remote content never loads in this web view.
final class UIBridge: NSObject, WKScriptMessageHandlerWithReply, WKURLSchemeHandler, WKNavigationDelegate {
    static let scheme = "okkutsu"
    static let host = "app"
    static let csp = "default-src 'none'; script-src okkutsu:; style-src okkutsu: 'unsafe-inline'; font-src okkutsu:; img-src okkutsu: data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"

    private let webRoot: URL
    weak var webView: WKWebView?
    private var sessions: [Int: PTYSession] = [:]
    private var nextID = 1
    private var pending: [Int: Data] = [:]
    private var flushScheduled = false
    /// Messages the interface sends that the host does not handle itself (self-test results, events).
    var onMessage: ((String, [String: Any]) -> Void)?
    var rejectedMessages = 0
    /// Signals detected natively in session output (presence and Smart Focus input).
    var onSignal: (([String: Any]) -> Void)?

    init(webRoot: URL) { self.webRoot = webRoot }

    // MARK: Serving the interface

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == Self.host else {
            task.didFailWithError(URLError(.badURL)); return
        }
        let rel = url.path.isEmpty || url.path == "/" ? "index.html" : String(url.path.dropFirst())
        let file = webRoot.appendingPathComponent(rel).standardizedFileURL
        guard file.path.hasPrefix(webRoot.standardizedFileURL.path + "/"),
              let data = try? Data(contentsOf: file) else {
            task.didReceive(HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: [:])!)
            task.didFinish(); return
        }
        let mime = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        let headers = ["Content-Type": mime, "Content-Security-Policy": Self.csp, "Cache-Control": "no-store"]
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    /// The interface may never navigate away from its own bundle.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let ok = action.request.url?.scheme == Self.scheme && action.request.url?.host == Self.host
        decisionHandler(ok ? .allow : .cancel)
    }

    // MARK: Messages from the interface

    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        // Accept only the interface's own top-level document.
        guard message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.protocol == Self.scheme,
              message.frameInfo.securityOrigin.host == Self.host,
              let body = message.body as? [String: Any], let type = body["type"] as? String else {
            rejectedMessages += 1
            replyHandler(nil, "rejected"); return
        }
        switch type {
        case "spawn":
            let cols = UInt16(body["cols"] as? Int ?? 80), rows = UInt16(body["rows"] as? Int ?? 24)
            let id = nextID; nextID += 1
            let shell = ShellEnvironment.loginShell()
            let argv = ["-" + (shell as NSString).lastPathComponent]  // login shell, like Terminal.app
            let cwd = body["cwd"] as? String ?? NSHomeDirectory()
            guard let s = PTYSession(id: id, path: shell, argv: argv, env: ShellEnvironment.make(sessionID: id),
                                     cwd: cwd, cols: cols, rows: rows) else {
                replyHandler(nil, "spawn failed"); return
            }
            s.onData = { [weak self] d in self?.enqueue(id: id, data: d) }
            s.onSignal = { [weak self] sig, at in
                var o: [String: Any] = ["session": id, "t": at]
                switch sig {
                case .status(let kv): o["kind"] = "status"; o["fields"] = kv
                case .notify(let code, let body): o["kind"] = "notify"; o["code"] = code; o["body"] = body
                case .bell: o["kind"] = "bell"
                }
                self?.onSignal?(o)
            }
            s.onExit = { [weak self] code in
                self?.flush()
                self?.webView?.callAsyncJavaScript("okk.exit(id, code)", arguments: ["id": id, "code": Int(code)], in: nil, in: .page)
                self?.sessions[id] = nil
            }
            sessions[id] = s
            replyHandler(["id": id, "pid": Int(s.pid), "shell": shell], nil)
        case "input":
            if let id = body["id"] as? Int, let text = body["data"] as? String { sessions[id]?.write(Data(text.utf8)) }
            replyHandler(nil, nil)
        case "resize":
            if let id = body["id"] as? Int, let c = body["cols"] as? Int, let r = body["rows"] as? Int {
                sessions[id]?.resize(cols: UInt16(c), rows: UInt16(r))
            }
            replyHandler(nil, nil)
        case "fg":
            if let id = body["id"] as? Int, let s = sessions[id] {
                replyHandler(["shell": s.foregroundIsShell, "pgid": Int(s.foregroundGroup), "shellPid": Int(s.pid)], nil)
            } else { replyHandler(nil, "no session") }
        case "terminate-foreground":
            // Self-test cleanup only: end a program that did not quit, without typing into it.
            if let id = body["id"] as? Int, let s = sessions[id], !s.foregroundIsShell { kill(-s.foregroundGroup, SIGTERM) }
            replyHandler(nil, nil)
        case "hangup":
            if let id = body["id"] as? Int { sessions[id]?.hangUp() }
            replyHandler(nil, nil)
        default:
            onMessage?(type, body)
            replyHandler(nil, nil)
        }
    }

    // MARK: Output, coalesced so a flood of small reads becomes a few calls per frame

    private func enqueue(id: Int, data: Data) {
        pending[id, default: Data()].append(data)
        if !flushScheduled {
            flushScheduled = true
            // Next run-loop turn: whatever arrived meanwhile goes in the same call. No fixed delay.
            DispatchQueue.main.async { [weak self] in self?.flush() }
        }
    }

    private func flush() {
        flushScheduled = false
        let batch = pending; pending.removeAll()
        for (id, data) in batch where !data.isEmpty {
            webView?.callAsyncJavaScript("okk.out(id, b64)", arguments: ["id": id, "b64": data.base64EncodedString()],
                                        in: nil, in: .page)
        }
    }

    func hangUpAll() { sessions.values.forEach { $0.hangUp() } }
}
