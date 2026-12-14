import AppKit
import UniformTypeIdentifiers
import OkkutsuCore

/// Okkutsu Vision's host side (D-038 to D-040): pictures the person pastes, drops or chooses for
/// a session. Lives on the main thread.
///
/// Every picture is opened by `ImageWorker`, away from this process, and only what the host
/// then writes out from its pixels is kept. What happens next depends on who takes it:
///
/// - A conversation whose agent says it takes images: the picture waits here, in memory, and is
///   sent with the person's next message through the agent's own protocol.
/// - A terminal, or a conversation whose agent takes no images: the picture is saved to a private
///   file and only that file's path is put where the person types. The bytes of a picture never
///   go into a terminal.
///
/// One thing is not opened at all: a file dropped on a terminal, or pasted there after being
/// copied in the Finder, is typed as its own path, as Terminal does, whatever kind of file it is.
///
/// Nothing here watches the clipboard: it is read once, when the person pastes, and a picture on
/// it only once a session has said it takes it. Nothing leaves the Mac until the person sends.
/// The interface names pictures by ids made here and can never name a file: the files this can
/// be made to read are only the ones the person dropped, chose in the file panel, or had on the
/// clipboard at the paste.
final class ImageHost {
    /// Who a picture is for.
    enum Taker {
        case message
        /// A conversation whose agent takes no images, with the agent's name.
        case plain(String)
        case terminal
    }

    enum Source {
        case files([URL])
        /// A picture on a pasteboard, not read yet: its kind there, and the pasteboard's count
        /// of changes when it was seen.
        case clip(NSPasteboard, NSPasteboard.PasteboardType, Int)
    }

    private final class Item {
        let id: String
        let session: Int
        let name: String
        /// The picture as the host wrote it. Kept for as long as the item is, for looking at.
        let shape: ImageWorker.Prepared
        /// True while it waits to be sent with a message.
        let waits: Bool
        /// Where it was saved, for a picture that is given as a path.
        let file: URL?

        init(id: String, session: Int, name: String, shape: ImageWorker.Prepared, waits: Bool, file: URL?) {
            self.id = id; self.session = session; self.name = name; self.shape = shape; self.waits = waits; self.file = file
        }

        var brief: [String: Any] {
            var out: [String: Any] = ["id": id, "name": name, "thumb": shape.thumb]
            if file != nil { out["file"] = true }
            return out
        }
    }

    /// A picture still to be opened: its bytes at hand (pasted), or the file to read them from.
    private struct Raw {
        enum From {
            case data(Data, String)
            case file(URL)
        }
        let name: String
        let from: From
    }

    /// What one giving comes to, gathered as its pictures are opened one after another.
    private final class Outcome {
        var added: [[String: Any]] = []
        var texts: [String] = []
        var notes: [String] = []
        /// In a message, several paths go on lines of their own; in a terminal, side by side.
        var lines = false
        var answer: [String: Any] {
            var text = ""
            if !texts.isEmpty { text = lines && texts.count > 1 ? texts.joined(separator: "\n") + "\n" : texts.joined(separator: " ") + " " }
            return ["added": added, "text": text, "notes": notes]
        }
        /// A sentence about something left out, said once.
        func say(_ note: String) { if !notes.contains(note) { notes.append(note) } }
    }

    private var items: [Item] = []
    private let worker: ImageWorker
    private let base: URL
    private var folder: PictureFolder?
    private var serial = 0
    private var choosing = false
    /// How many pictures are being opened or wait their turn to be, and how many of those were
    /// pasted (their bytes are held while they wait).
    private var opening = 0
    private var pasted = 0

    /// Who a session is, as far as pictures go. Nil for a session that cannot be given any now.
    var taker: ((Int) -> Taker?)?
    /// The files the person last dropped on the window, given once.
    var takeDrop: (() -> [URL]?)?
    weak var window: NSWindow?

    init(script: URL, base: URL) {
        worker = ImageWorker(script: script)
        self.base = base
        // What an earlier run left behind (it was ended without warning) is removed now.
        DispatchQueue.global(qos: .utility).async { PictureFolder.sweep(base: base) }
    }

    // MARK: The pasteboard

    /// The kinds of picture looked for on the pasteboard, best first. TIFF is last: apps add it
    /// beside a better kind, and it is the heaviest.
    private static let kinds: [NSPasteboard.PasteboardType] = [
        .png, .init("public.jpeg"), .init("public.heic"), .init("org.webmproject.webp"), .init("com.compuserve.gif"), .tiff,
    ]

    /// What the pasteboard holds for a session besides text: files, or a picture. Asked once, at
    /// the person's paste; a picture's bytes are not read here, only that one is there.
    ///
    /// Files are files copied in the Finder (the pasteboard says so itself), not a link to a
    /// file that a web page offered. Text wins over a picture of the same thing (cells copied
    /// from a spreadsheet come with both). A picture copied in a browser comes with its address
    /// as text, and there the picture is what was meant: it is taken when there is no text, or
    /// when the text is that address and nothing else.
    static func offer(_ pb: NSPasteboard, text: String) -> (kind: String, source: Source)? {
        if pb.availableType(from: [.fileURL]) != nil {
            let urls = (pb.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL]) ?? []
            if !urls.isEmpty { return (kind: "files", source: Source.files(urls)) }
        }
        // Only a kind the pasteboard itself lists: nothing is asked to be converted.
        guard let type = pb.availableType(from: kinds) else { return nil }
        if !text.isEmpty {
            guard let link = pb.string(forType: .URL), link == text.trimmingCharacters(in: .whitespacesAndNewlines) else { return nil }
        }
        return (kind: "picture", source: Source.clip(pb, type, pb.changeCount))
    }

    // MARK: Giving a session files or a picture

    private static let busy = "Earlier images are still being opened. Try again in a moment."
    private static let waitingFull = "\(Pictures.most) images are already waiting, which is the most. Send or remove some to add more."
    private static let keptFull = "\(Pictures.kept) images are already saved for this session, which is the most. Remove some to save more."

    /// `done` gets { added: previews of what is now held for the session, text: what to put where
    /// the person types, notes: sentences about anything left out }. Called once, on the main
    /// thread. `redraw` is for pictures the person chose to attach: they are opened and written
    /// afresh for a terminal too, where a dropped file would be typed as its own path.
    func give(_ source: Source, to session: Int, redraw: Bool = false, done: @escaping ([String: Any]) -> Void) {
        guard let taker = taker?(session) else { done([:]); return }
        let out = Outcome()
        if case .terminal = taker {} else { out.lines = true }
        switch source {
        case .clip(let pb, let type, let count):
            // A held-down paste key must not pile pictures up in memory: room is made before the
            // picture is read, and only if the pasteboard still holds what was offered.
            guard pasted < 2, reserve(1) else { out.say(Self.busy); done(out.answer); return }
            pasted += 1
            let finish: ([String: Any]) -> Void = { [weak self] answer in
                self?.pasted -= 1
                self?.release(1)
                done(answer)
            }
            guard pb.changeCount == count, let data = pb.data(forType: type), !data.isEmpty else { finish(out.answer); return }
            guard data.count <= Pictures.largest, Pictures.fits(data) else { out.say("The copied image is too large to take."); finish(out.answer); return }
            guard let kind = Pictures.kind(of: data) else { out.say("What was copied is not an image Okkutsu can open."); finish(out.answer); return }
            open([Raw(name: "Pasted image", from: .data(data, kind.mime))], for: session, out, finish)
        case .files(let urls):
            var pictures: [Raw] = []
            var unwritable = false, itself = false
            for u in urls {
                let picture = Self.looksLikePicture(u)
                var opened = picture
                if case .terminal = taker, !redraw { opened = false }
                if opened { pictures.append(Raw(name: Pictures.shown(u.lastPathComponent), from: .file(u))); continue }
                let path: String?
                if case .terminal = taker { path = Pictures.typed(u.path) } else { path = Pictures.spoken(u.path) }
                if let path { out.texts.append(path) } else { unwritable = true }
                if case .terminal = taker, picture, path != nil { itself = true }
            }
            if unwritable { out.say("A file whose name holds characters that cannot be typed safely was left out.") }
            if itself { out.say("The path is the file's own: the file was not copied or redrawn. To give a private redrawn copy, use Attach an Image.") }
            // No more are taken on than can be kept.
            if let sentence = full(session, taker, adding: pictures.count) {
                pictures = Array(pictures.prefix(room(session, taker)))
                out.say(sentence)
            }
            guard !pictures.isEmpty else { done(out.answer); return }
            let count = pictures.count
            guard reserve(count) else { out.say(Self.busy); done(out.answer); return }
            open(pictures, for: session, out) { [weak self] answer in
                self?.release(count)
                done(answer)
            }
        }
    }

    /// Told from the name alone, to decide what to try to open. What a file is, is told from its
    /// bytes once it is read (`Pictures.kind`).
    private static func looksLikePicture(_ url: URL) -> Bool {
        guard let type = UTType(filenameExtension: url.pathExtension.lowercased()) else { return false }
        return type.conforms(to: .image) && !type.conforms(to: .svg)
    }

    /// How many more pictures can be kept for a session.
    private func room(_ session: Int, _ taker: Taker) -> Int {
        if case .message = taker { return max(0, Pictures.most - items.filter { $0.session == session && $0.waits }.count) }
        return max(0, Pictures.kept - items.filter { $0.session == session && $0.file != nil }.count)
    }

    /// A sentence when a session cannot keep that many more, or nil.
    private func full(_ session: Int, _ taker: Taker, adding: Int = 1) -> String? {
        guard room(session, taker) < adding else { return nil }
        if case .message = taker { return Self.waitingFull }
        return Self.keptFull
    }

    private func reserve(_ n: Int) -> Bool {
        guard opening + n <= Pictures.most * 2 else { return false }
        opening += n
        return true
    }

    private func release(_ n: Int) {
        opening = max(0, opening - n)
        // Nothing more to open: the helper is let go, so the next giving gets a fresh one.
        if opening == 0 { worker.rest() }
    }

    /// Opens the pictures one after another, and files each where its taker wants it.
    private func open(_ raws: [Raw], at index: Int = 0, for session: Int, _ out: Outcome, _ done: @escaping ([String: Any]) -> Void) {
        guard index < raws.count else { done(out.answer); return }
        // The session may have stopped taking pictures in the meantime, or have all it can keep.
        // What was kept for it so far is still told.
        guard let now = taker?(session) else { done(out.answer); return }
        if let sentence = full(session, now) { out.say(sentence); done(out.answer); return }
        let raw = raws[index]
        load(raw, out) { [weak self] loaded in
            guard let self else { done(out.answer); return }
            guard let loaded else { self.open(raws, at: index + 1, for: session, out, done); return }
            self.worker.prepare(loaded.data, mime: loaded.mime) { [weak self] shape in
                guard let self else { done(out.answer); return }
                if let shape {
                    if let taker = self.taker?(session) { self.keep(shape, named: raw.name, for: session, taker, out) }
                } else {
                    out.notes.append(raw.name == "Pasted image" ? "The copied image could not be opened." : "“\(raw.name)” could not be opened as an image.")
                }
                self.open(raws, at: index + 1, for: session, out, done)
            }
        }
    }

    /// A picture's bytes and what kind they are: at hand for a pasted one, read now for a file,
    /// away from the main thread (a file can be on a slow disk). Nil, with a sentence in `out`,
    /// for a file that cannot be taken.
    private func load(_ raw: Raw, _ out: Outcome, _ done: @escaping ((data: Data, mime: String)?) -> Void) {
        switch raw.from {
        case .data(let data, let mime):
            done((data: data, mime: mime))
        case .file(let url):
            DispatchQueue.global(qos: .userInitiated).async {
                var found: (data: Data, mime: String)?
                var note: String?
                switch Pictures.read(url.resolvingSymlinksInPath(), limit: Pictures.largest) {
                case .data(let data):
                    if !Pictures.fits(data) { note = "“\(raw.name)” is too large to take." }
                    else if let kind = Pictures.kind(of: data) { found = (data: data, mime: kind.mime) }
                    else { note = "“\(raw.name)” could not be opened as an image." }
                case .tooLarge: note = "“\(raw.name)” is too large to take."
                case .unreadable: note = "“\(raw.name)” could not be read."
                }
                DispatchQueue.main.async {
                    if let note { out.notes.append(note) }
                    done(found)
                }
            }
        }
    }

    private func keep(_ shape: ImageWorker.Prepared, named name: String, for session: Int, _ taker: Taker, _ out: Outcome) {
        // Asked again here: two givings to one session can run side by side.
        if let sentence = full(session, taker) { out.say(sentence); return }
        serial += 1
        let id = "p\(serial)-" + String(UInt32.random(in: 0...UInt32.max), radix: 16)
        if case .message = taker {
            let item = Item(id: id, session: session, name: name, shape: shape, waits: true, file: nil)
            items.append(item)
            out.added.append(item.brief)
            return
        }
        if folder == nil { folder = PictureFolder(base: base) }
        guard let file = folder?.write(shape.data, ext: shape.mime == "image/png" ? "png" : "jpg") else {
            out.say("The image could not be saved to a private file.")
            return
        }
        let path: String?
        if case .terminal = taker { path = Pictures.typed(file.path) } else { path = Pictures.spoken(file.path) }
        guard let path else { folder?.remove(file); out.say("The image could not be saved to a private file."); return }
        let item = Item(id: id, session: session, name: name, shape: shape, waits: false, file: file)
        items.append(item)
        out.added.append(item.brief)
        out.texts.append(path)
        if case .plain(let agent) = taker {
            out.say("\(agent) does not take images in a conversation. The image was saved to a private file and its path is in your message.")
        }
    }

    // MARK: Messages from the interface

    func message(_ type: String, _ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        let id = b["id"] as? Int ?? -1
        switch type {
        case "images.drop":
            guard let urls = takeDrop?(), !urls.isEmpty else { reply([String: Any](), nil); return }
            give(.files(urls), to: id) { reply($0, nil) }
        case "images.choose":
            choose { [weak self] urls in
                guard let self, !urls.isEmpty else { reply([String: Any](), nil); return }
                self.give(.files(urls), to: id, redraw: true) { reply($0, nil) }
            }
        case "images.remove":
            if let a = b["attachment"] as? String { remove(a) }
            reply(["ok": true], nil)
        case "images.inspect":
            reply(inspect(b["attachment"] as? String ?? ""), nil)
        case "images.list":
            reply(["list": items.filter { $0.session == id }.map(\.brief)], nil)
        default:
            reply(nil, "unknown")
        }
    }

    private func choose(_ done: @escaping ([URL]) -> Void) {
        guard let window, !choosing else { done([]); return }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.image]
        panel.allowsMultipleSelection = true
        panel.canChooseDirectories = false
        panel.canChooseFiles = true
        panel.prompt = "Choose"
        panel.message = "Choose images for this session."
        choosing = true
        panel.beginSheetModal(for: window) { [weak self] response in
            self?.choosing = false
            done(response == .OK ? panel.urls : [])
        }
    }

    private func remove(_ id: String) {
        guard let i = items.firstIndex(where: { $0.id == id }) else { return }
        if let file = items[i].file { folder?.remove(file) }
        items.remove(at: i)
    }

    /// One picture at its full size, for the person to look at: the bytes the host wrote and
    /// still holds. A saved file is not read back, since anything may have been put in its place.
    private func inspect(_ id: String) -> [String: Any] {
        guard let item = items.first(where: { $0.id == id }) else { return [:] }
        let s = item.shape
        return ["url": "data:\(s.mime);base64," + s.data.base64EncodedString(), "name": item.name, "width": s.width, "height": s.height,
                "sourceWidth": s.sourceWidth, "sourceHeight": s.sourceHeight, "bytes": s.data.count,
                "kind": s.mime == "image/png" ? "PNG" : "JPEG", "file": item.file != nil]
    }

    // MARK: Sending and ending

    /// The pictures a message goes with, in the order asked for. Nil unless every one of them
    /// is waiting for this very session.
    func take(_ ids: [String], for session: Int) -> [UnifiedSession.Image]? {
        guard ids.count <= Pictures.most, Set(ids).count == ids.count else { return nil }
        var out: [UnifiedSession.Image] = []
        for id in ids {
            guard let item = items.first(where: { $0.id == id }), item.session == session, item.waits else { return nil }
            out.append(UnifiedSession.Image(name: item.name, mimeType: item.shape.mime, data: item.shape.data, thumb: item.shape.thumb))
        }
        return out
    }

    /// They were handed to the agent: nothing of them is held here any longer.
    func sent(_ ids: [String]) {
        items.removeAll { ids.contains($0.id) && $0.waits }
    }

    /// A session ended: what was held or saved for it is removed.
    func sessionEnded(_ session: Int) {
        for item in items where item.session == session { if let file = item.file { folder?.remove(file) } }
        items.removeAll { $0.session == session }
    }

    /// Okkutsu is quitting: the private folder goes, with everything in it.
    func quit() {
        items.removeAll()
        folder?.removeAll()
        folder = nil
    }

    /// For the self-test: where pictures are saved and how those places are protected.
    func report() -> [String: Any] {
        func mode(_ path: String) -> String {
            var st = stat()
            return lstat(path, &st) == 0 ? String(st.st_mode & 0o777, radix: 8) : ""
        }
        let files = items.compactMap { $0.file }
        return ["held": items.filter { $0.waits }.count, "files": files.map { $0.lastPathComponent },
                "present": files.filter { FileManager.default.fileExists(atPath: $0.path) }.count,
                "fileModes": files.map { mode($0.path) }, "folderMode": folder.map { mode($0.url.path) } ?? "",
                "inTemporary": folder.map { $0.url.path.hasPrefix(base.path) } ?? false, "opening": opening]
    }
}
