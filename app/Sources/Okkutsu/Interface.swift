import AppKit
import WebKit
import UniformTypeIdentifiers

/// Serves the bundled interface from okkutsu://app/. Nothing else is ever served, and the
/// Content Security Policy forbids the interface from loading or connecting anywhere.
final class InterfaceSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "okkutsu"
    static let host = "app"
    static let csp = "default-src 'none'; script-src okkutsu:; style-src okkutsu: 'unsafe-inline'; font-src okkutsu:; img-src okkutsu: data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
    private let root: URL

    init(root: URL) { self.root = root.standardizedFileURL }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == Self.host else { task.didFailWithError(URLError(.badURL)); return }
        let rel = url.path.isEmpty || url.path == "/" ? "index.html" : String(url.path.dropFirst())
        let file = root.appendingPathComponent(rel).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) else {
            task.didReceive(HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: [:])!)
            task.didFinish(); return
        }
        let mime = file.pathExtension == "js" || file.pathExtension == "mjs" ? "text/javascript"
            : UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        let headers = ["Content-Type": mime, "Content-Security-Policy": Self.csp, "Cache-Control": "no-store"]
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

/// The interface web view. The top bar's empty space moves the window, as a title bar does.
final class InterfaceWebView: WKWebView {
    /// Rectangles in the top bar that are controls, in the interface's coordinates.
    var barControls: [CGRect] = []
    var barHeight: CGFloat = 52
    var dragEnabled = true

    override func mouseDown(with event: NSEvent) {
        let p = convert(event.locationInWindow, from: nil)
        let y = isFlipped ? p.y : bounds.height - p.y
        if dragEnabled, y < barHeight, !barControls.contains(where: { $0.contains(CGPoint(x: p.x, y: y)) }) {
            if event.clickCount == 2 {
                let action = UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") ?? "Maximize"
                if action == "Minimize" { window?.performMiniaturize(nil) } else if action != "None" { window?.performZoom(nil) }
            } else {
                window?.performDrag(with: event)
            }
            return
        }
        super.mouseDown(with: event)
    }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}
