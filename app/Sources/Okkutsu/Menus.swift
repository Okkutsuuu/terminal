import AppKit
import OkkutsuCore

/// The menu bar. Every Okkutsu command is a menu item, so shortcuts are handled by AppKit before
/// the terminal sees them, and every action is discoverable. Shortcuts come from the command
/// table, with the person's own bindings on top.
final class Menus: NSObject, NSMenuItemValidation {
    private let config: Config
    private let settings: SettingsStore
    var run: ((String) -> Void)?
    var edit: ((String) -> Void)?
    /// Commands whose title depends on state ("Show the Stage" or "Hide the Stage").
    var titleFor: ((String) -> String?)?
    var enabled: ((String) -> Bool)?
    private var items: [String: NSMenuItem] = [:]

    init(config: Config, settings: SettingsStore) {
        self.config = config
        self.settings = settings
    }

    func install() {
        let main = NSMenu()
        let app = config.appName
        main.addItem(submenu(app, [
            item("About \(app)", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), target: NSApp),
            .separator(),
            command("settings", "Settings…"),
            .separator(),
            servicesItem(),
            .separator(),
            item("Hide \(app)", #selector(NSApplication.hide(_:)), key: "h", target: NSApp),
            item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), key: "h", mods: [.command, .option], target: NSApp),
            item("Show All", #selector(NSApplication.unhideAllApplications(_:)), target: NSApp),
            .separator(),
            item("Quit \(app)", #selector(NSApplication.terminate(_:)), key: "q", target: NSApp),
        ]))
        main.addItem(submenu("Shell", [
            command("session.new"), command("switch.open", "Switch Agent or Model…"), command("continuity.open", "Project Context…"), command("agents.open", "Agents…"),
            .separator(), command("workspace.new"), command("workspace.open", "Open Folder…"),
            .separator(), command("session.rename", "Rename Session…"), command("session.close"), command("workspace.close"),
        ]))
        main.addItem(submenu("Edit", [
            editItem("Cut", "cut", "x"), editItem("Copy", "copy", "c"), pasteItem(),
            editItem("Select All", "selectAll", "a"),
            .separator(), command("session.attachImage", "Attach an Image…"),
            .separator(), command("terminal.find", "Find…"), command("terminal.clear"),
        ]))
        main.addItem(submenu("View", [
            command("palette", "Command Palette…"),
            .separator(), command("session.splitRight"), command("session.splitDown"),
            .separator(), command("terminal.bigger"), command("terminal.smaller"), command("terminal.actualSize"),
            .separator(), command("appearance.toggle"),
            .separator(),
            item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), key: "f", mods: [.command, .control]),
        ]))
        main.addItem(submenu("Stage", [
            command("stage.toggle"), command("stage.float"),
            .separator(), command("stage.playPause"), command("stage.mute"),
            .separator(), command("stage.openLink", "Open a Link in the Stage…"), command("stage.openInBrowser"),
        ]))
        let windowMenu = submenu("Window", [
            item("Minimize", #selector(NSWindow.performMiniaturize(_:)), key: "m"),
            item("Zoom", #selector(NSWindow.performZoom(_:))),
            .separator(),
            command("session.next"), command("session.prev"), command("session.needsYou"),
            .separator(),
            command("session.focusLeft"), command("session.focusRight"), command("session.focusUp"), command("session.focusDown"),
            .separator(),
        ] + (1...9).map { command("session.goto\($0)") } + [
            .separator(), command("workspace.launchpad"),
            .separator(),
            item("Bring All to Front", #selector(NSApplication.arrangeInFront(_:)), target: NSApp),
        ])
        main.addItem(windowMenu)
        NSApp.windowsMenu = windowMenu.submenu
        NSApp.mainMenu = main
        applyShortcuts()
    }

    /// Re-read the person's bindings and apply them to the menu.
    func applyShortcuts() {
        let custom = settings.shortcuts
        for cmd in config.commands {
            guard let id = cmd["id"] as? String, let mi = items[id] else { continue }
            let text = custom[id] ?? (cmd["key"] as? String ?? "")
            let (key, mods) = Self.equivalent(text)
            mi.keyEquivalent = key
            mi.keyEquivalentModifierMask = mods
        }
    }

    /// AppKit's form of a combo. A shifted symbol is written as the character it types, which is
    /// how AppKit matches it ("shift+cmd+]" becomes "}" with Command).
    static func equivalent(_ text: String) -> (String, NSEvent.ModifierFlags) {
        guard !text.isEmpty, let c = KeyCombo.parse(text) else { return ("", []) }
        var mods: NSEvent.ModifierFlags = [.command]
        if c.alt { mods.insert(.option) }
        if c.ctrl { mods.insert(.control) }
        let named: [String: Int] = ["left": NSLeftArrowFunctionKey, "right": NSRightArrowFunctionKey, "up": NSUpArrowFunctionKey,
                                    "down": NSDownArrowFunctionKey, "home": NSHomeFunctionKey, "end": NSEndFunctionKey,
                                    "pageup": NSPageUpFunctionKey, "pagedown": NSPageDownFunctionKey]
        var key = c.key
        if let code = named[key], let scalar = UnicodeScalar(code) { key = String(Character(scalar)) }
        else if key == "return" { key = "\r" } else if key == "tab" { key = "\t" } else if key == "space" { key = " " }
        else if key == "escape" { key = "\u{1b}" } else if key == "delete" { key = "\u{8}" }
        if c.shift {
            let shifted: [String: String] = ["]": "}", "[": "{", "\\": "|", "=": "+", "-": "_", ",": "<", ".": ">", "/": "?",
                                             ";": ":", "'": "\"", "`": "~", "1": "!", "2": "@", "3": "#", "4": "$", "5": "%",
                                             "6": "^", "7": "&", "8": "*", "9": "(", "0": ")"]
            if let s = shifted[key] { key = s } else { mods.insert(.shift) }
        }
        return (key, mods)
    }

    // MARK: Building

    private func submenu(_ title: String, _ children: [NSMenuItem]) -> NSMenuItem {
        let mi = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        let m = NSMenu(title: title)
        children.forEach { m.addItem($0) }
        mi.submenu = m
        return mi
    }

    private func item(_ title: String, _ action: Selector, key: String = "", mods: NSEvent.ModifierFlags = [.command], target: AnyObject? = nil) -> NSMenuItem {
        let mi = NSMenuItem(title: title, action: action, keyEquivalent: key)
        mi.keyEquivalentModifierMask = mods
        mi.target = target
        return mi
    }

    private func command(_ id: String, _ title: String? = nil) -> NSMenuItem {
        let cmd = config.commands.first { $0["id"] as? String == id }
        let mi = NSMenuItem(title: title ?? (cmd?["title"] as? String ?? id), action: #selector(runCommand(_:)), keyEquivalent: "")
        mi.target = self
        mi.representedObject = id
        items[id] = mi
        return mi
    }

    private func editItem(_ title: String, _ op: String, _ key: String) -> NSMenuItem {
        let mi = NSMenuItem(title: title, action: #selector(runEdit(_:)), keyEquivalent: key)
        mi.target = self
        mi.representedObject = op
        return mi
    }

    /// Paste carries the standard `paste:` action, so the system knows the reading of the
    /// pasteboard that follows was the person's own paste.
    private func pasteItem() -> NSMenuItem {
        let mi = NSMenuItem(title: "Paste", action: #selector(paste(_:)), keyEquivalent: "v")
        mi.target = self
        return mi
    }

    @objc func paste(_ sender: Any?) { edit?("paste") }

    private func servicesItem() -> NSMenuItem {
        let mi = NSMenuItem(title: "Services", action: nil, keyEquivalent: "")
        let m = NSMenu(title: "Services")
        mi.submenu = m
        NSApp.servicesMenu = m
        return mi
    }

    @objc private func runCommand(_ sender: NSMenuItem) {
        if let id = sender.representedObject as? String { run?(id) }
    }

    @objc private func runEdit(_ sender: NSMenuItem) {
        if let op = sender.representedObject as? String { edit?(op) }
    }

    func validateMenuItem(_ mi: NSMenuItem) -> Bool {
        guard let id = mi.representedObject as? String, mi.action == #selector(runCommand(_:)) else { return true }
        if let t = titleFor?(id) { mi.title = t }
        return enabled?(id) ?? true
    }
}
