import AppKit
import WebKit

/// The floating Stage: a small window above other windows, on every Space and beside full-screen
/// apps, with a bar for pause, title, dock and hide. It can be dragged, resized, and snaps to the
/// nearest screen corner when dropped close to one. It does not take focus from the terminal.
final class FloatingStagePanel: NSPanel, NSWindowDelegate {
    static let barHeight: CGFloat = 44
    let media = NSView()
    private let bar = FloatingBar()
    var onPlayPause: (() -> Void)?
    var onDock: (() -> Void)?
    var onHide: (() -> Void)?
    /// The frame as "x,y,w,h", saved after every move or resize.
    var onFrameChange: ((String) -> Void)?
    private var settleWork: DispatchWorkItem?
    private var snapping = false

    init() {
        super.init(contentRect: NSRect(x: 0, y: 0, width: 360, height: 202 + Self.barHeight),
                   styleMask: [.titled, .resizable, .fullSizeContentView, .nonactivatingPanel, .utilityWindow],
                   backing: .buffered, defer: true)
        titleVisibility = .hidden
        titlebarAppearsTransparent = true
        for b in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton] { standardWindowButton(b)?.isHidden = true }
        isFloatingPanel = true
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        hidesOnDeactivate = false
        becomesKeyOnlyIfNeeded = true
        isMovableByWindowBackground = false
        isReleasedWhenClosed = false
        minSize = NSSize(width: 240, height: 135 + Self.barHeight)
        title = "Stage"
        delegate = self

        let root = NSView()
        root.wantsLayer = true
        root.layer?.cornerRadius = 16
        root.layer?.cornerCurve = .continuous
        root.layer?.masksToBounds = true
        contentView = root
        media.wantsLayer = true
        media.layer?.backgroundColor = NSColor.black.cgColor
        root.addSubview(media)
        root.addSubview(bar)
        bar.onPlayPause = { [weak self] in self?.onPlayPause?() }
        bar.onDock = { [weak self] in self?.onDock?() }
        bar.onHide = { [weak self] in self?.onHide?() }
        layoutParts()
    }

    override var canBecomeMain: Bool { false }

    func host(_ web: WKWebView) {
        if web.superview !== media {
            web.removeFromSuperview()
            media.addSubview(web)
        }
        layoutParts()
    }

    func update(place: String, said: String, title: String, playing: Bool, canPause: Bool) {
        bar.update(place: place, said: said, title: title, playing: playing, canPause: canPause)
    }

    func applyAppearance(dark: Bool) {
        appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
        contentView?.layer?.backgroundColor = (dark ? NSColor(hex: 0x111211) : NSColor.white).cgColor
        bar.dark = dark
    }

    func restore(frame text: String, near window: NSWindow?) {
        let parts = text.split(separator: ",").compactMap { Double($0) }
        if parts.count == 4 {
            let f = NSRect(x: parts[0], y: parts[1], width: parts[2], height: parts[3])
            if NSScreen.screens.contains(where: { $0.visibleFrame.intersects(f) }) { setFrame(f, display: false); return }
        }
        // First time: the top-right corner of the screen the main window is on.
        let screen = (window?.screen ?? NSScreen.main)?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        setFrame(NSRect(x: screen.maxX - 360 - 24, y: screen.maxY - (202 + Self.barHeight) - 24, width: 360, height: 202 + Self.barHeight), display: false)
    }

    private func layoutParts() {
        guard let root = contentView else { return }
        let b = root.bounds
        bar.frame = NSRect(x: 0, y: 0, width: b.width, height: Self.barHeight)
        media.frame = NSRect(x: 0, y: Self.barHeight, width: b.width, height: max(0, b.height - Self.barHeight))
        media.subviews.first?.frame = media.bounds
        media.subviews.first?.autoresizingMask = [.width, .height]
    }

    func windowDidResize(_ notification: Notification) { layoutParts(); scheduleSettle() }
    func windowDidMove(_ notification: Notification) { scheduleSettle() }

    /// Once the person lets go, snap to a corner that is close, then remember the frame.
    private func scheduleSettle() {
        guard !snapping else { return }
        settleWork?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.settle() }
        settleWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25, execute: work)
    }

    private func settle() {
        if NSEvent.pressedMouseButtons != 0 { scheduleSettle(); return }
        if let snapped = Self.snap(frame, in: screen?.visibleFrame ?? .zero), snapped != frame {
            snapping = true
            NSAnimationContext.runAnimationGroup({ ctx in
                ctx.duration = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 0 : 0.24
                ctx.timingFunction = CAMediaTimingFunction(controlPoints: 0.2, 0, 0, 1)
                animator().setFrame(snapped, display: true)
            }, completionHandler: { [weak self] in
                guard let self else { return }
                self.snapping = false
                self.onFrameChange?(Self.text(self.frame))
            })
        } else {
            onFrameChange?(Self.text(frame))
        }
    }

    /// The frame moved into the nearest corner when it ends up within reach of one.
    static func snap(_ f: NSRect, in screen: NSRect, inset: CGFloat = 16, reach: CGFloat = 96) -> NSRect? {
        guard screen.width > 0 else { return nil }
        let left = screen.minX + inset, right = screen.maxX - inset - f.width
        let bottom = screen.minY + inset, top = screen.maxY - inset - f.height
        let corners = [NSPoint(x: left, y: bottom), NSPoint(x: right, y: bottom), NSPoint(x: left, y: top), NSPoint(x: right, y: top)]
        let best = corners.min { hypot($0.x - f.minX, $0.y - f.minY) < hypot($1.x - f.minX, $1.y - f.minY) }!
        guard hypot(best.x - f.minX, best.y - f.minY) <= reach else { return nil }
        return NSRect(origin: best, size: f.size)
    }

    static func text(_ f: NSRect) -> String { [f.minX, f.minY, f.width, f.height].map { String(Int($0.rounded())) }.joined(separator: ",") }
}

/// The floating Stage's bar: pause or play, the site and the title, dock and hide. It also moves the window.
final class FloatingBar: NSView {
    var onPlayPause: (() -> Void)?
    var onDock: (() -> Void)?
    var onHide: (() -> Void)?
    var dark = false { didSet { needsDisplay = true; label.textColor = textColor; buttons.forEach { $0.color = textColor; $0.idle = iconColor } } }
    private let label = NSTextField(labelWithString: "")
    private let play = GlyphButton(glyph: .pause, label: "Pause")
    private let dock = GlyphButton(glyph: .dock, label: "Dock the Stage beside the terminal")
    private let hide = GlyphButton(glyph: .close, label: "Hide the Stage")
    private var buttons: [GlyphButton] { [play, dock, hide] }
    private var textColor: NSColor { dark ? NSColor(hex: 0xF2F2EE) : NSColor(hex: 0x171817) }
    private var iconColor: NSColor { dark ? NSColor(hex: 0x878A85) : NSColor(hex: 0x696C6A) }

    override init(frame: NSRect) {
        super.init(frame: frame)
        label.font = NSFont(name: "Geist-Medium", size: 13) ?? .systemFont(ofSize: 13, weight: .medium)
        label.lineBreakMode = .byTruncatingTail
        label.textColor = textColor
        label.setAccessibilityLabel("Showing in the Stage")
        addSubview(label)
        for b in buttons { addSubview(b) }
        play.target = self; play.action = #selector(tapPlay)
        dock.target = self; dock.action = #selector(tapDock)
        hide.target = self; hide.action = #selector(tapHide)
        play.color = textColor
    }

    required init?(coder: NSCoder) { fatalError() }

    /// `place` is the site (and the profile), `said` a short word about the page where there
    /// is one, `title` the page's own. In that order, so what is cut when room is short is
    /// the page's words and never the site's name.
    func update(place: String, said: String, title: String, playing: Bool, canPause: Bool) {
        let text = [place, said, title].filter { !$0.isEmpty }.joined(separator: " · ")
        label.stringValue = text
        label.toolTip = text
        play.glyph = playing ? .pause : .play
        play.setAccessibilityLabel(playing ? "Pause" : "Play")
        play.isHidden = !canPause
        needsLayout = true
    }

    override func layout() {
        super.layout()
        let h = bounds.height, s: CGFloat = 32
        var x: CGFloat = 6
        if !play.isHidden { play.frame = NSRect(x: x, y: (h - s) / 2, width: s, height: s); x += s + 2 }
        hide.frame = NSRect(x: bounds.width - 6 - s, y: (h - s) / 2, width: s, height: s)
        dock.frame = NSRect(x: hide.frame.minX - 2 - s, y: (h - s) / 2, width: s, height: s)
        let lh: CGFloat = 18
        label.frame = NSRect(x: x + 6, y: (h - lh) / 2, width: max(0, dock.frame.minX - x - 12), height: lh)
    }

    override func mouseDown(with event: NSEvent) { window?.performDrag(with: event) }
    @objc private func tapPlay() { onPlayPause?() }
    @objc private func tapDock() { onDock?() }
    @objc private func tapHide() { onHide?() }
}

/// A 32 by 32 icon button drawing the design's 16 px glyphs at 1.5 px stroke.
final class GlyphButton: NSButton {
    enum Glyph { case play, pause, dock, close }
    var glyph: Glyph { didSet { needsDisplay = true } }
    var color = NSColor(hex: 0x171817) { didSet { needsDisplay = true } }
    var idle = NSColor(hex: 0x696C6A) { didSet { needsDisplay = true } }
    private var hovering = false
    private var tracking: NSTrackingArea?

    init(glyph: Glyph, label: String) {
        self.glyph = glyph
        super.init(frame: .zero)
        isBordered = false
        title = ""
        setAccessibilityLabel(label)
        toolTip = label
    }

    required init?(coder: NSCoder) { fatalError() }

    override var isFlipped: Bool { true }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let tracking { removeTrackingArea(tracking) }
        let t = NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self)
        addTrackingArea(t)
        tracking = t
    }

    override func mouseEntered(with event: NSEvent) { hovering = true; needsDisplay = true }
    override func mouseExited(with event: NSEvent) { hovering = false; needsDisplay = true }

    override func draw(_ dirtyRect: NSRect) {
        if hovering || isHighlighted {
            color.withAlphaComponent(isHighlighted ? 0.11 : 0.07).setFill()
            NSBezierPath(roundedRect: bounds, xRadius: 10, yRadius: 10).fill()
        }
        let ink = (glyph == .play || glyph == .pause) ? color : idle
        let t = AffineTransform(translationByX: (bounds.width - 16) / 2, byY: (bounds.height - 16) / 2)
        ink.setStroke(); ink.setFill()
        func rr(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ r: CGFloat) -> NSBezierPath {
            let p = NSBezierPath(roundedRect: NSRect(x: x, y: y, width: w, height: h), xRadius: r, yRadius: r); p.transform(using: t); return p
        }
        func line(_ pts: [(CGFloat, CGFloat)]) -> NSBezierPath {
            let p = NSBezierPath()
            p.move(to: NSPoint(x: pts[0].0, y: pts[0].1))
            for q in pts.dropFirst() { p.line(to: NSPoint(x: q.0, y: q.1)) }
            p.lineWidth = 1.5; p.lineCapStyle = .round; p.lineJoinStyle = .round
            p.transform(using: t)
            return p
        }
        switch glyph {
        case .pause:
            rr(4.2, 3.5, 2.6, 9, 0.9).fill(); rr(9.2, 3.5, 2.6, 9, 0.9).fill()
        case .play:
            let p = line([(5.4, 3.6), (5.4, 12.4), (12.4, 8)]); p.close(); p.fill(); p.lineWidth = 1; p.stroke()
        case .dock:
            let frame = rr(2, 3, 12, 10, 2.5); frame.lineWidth = 1.5; frame.stroke()
            line([(9.75, 3.4), (9.75, 12.6)]).stroke(); line([(5, 8), (7.5, 8)]).stroke(); line([(6.4, 6.6), (7.8, 8), (6.4, 9.4)]).stroke()
        case .close:
            line([(4.25, 4.25), (11.75, 11.75)]).stroke(); line([(11.75, 4.25), (4.25, 11.75)]).stroke()
        }
    }
}

extension NSColor {
    convenience init(hex: UInt32, alpha: CGFloat = 1) {
        self.init(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: alpha)
    }
}
