import AppKit
import UniformTypeIdentifiers
import OkkutsuCore

/// Okkutsu Vision's host side (D-038 to D-040): pictures the person pastes, drops or chooses for
/// a session. Lives on the main thread.
///
/// Every picture is opened by `ImageWorker`, away from this process, and only what it draws
/// afresh is kept. What happens next depends on who takes it:
///
/// - A conversation whose agent says it takes images: the picture waits here, in memory, and is
///   sent with the person's next message through the agent's own protocol.
/// - A terminal, or a conversation whose agent takes no images: the picture is saved to a private
///   file and only that file's path is put where the person types. The bytes of a picture never
///   go into a terminal.
///
/// Nothing here watches the clipboard: it is read once, when the person pastes. Nothing leaves
/// the Mac until the person sends. The interface names pictures by ids made here and never
/// holds a path; the files it can cause to be read are only the ones the person dropped, chose
/// in the open panel, or had on the clipboard at the paste.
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
        case picture(Data)
    }

    private final class Item {
        let id: String
        let session: Int
        let name: String
        let shape: ImageWorker.Prepared
        /// Held until it is sent or removed. Nil for a picture that was saved to a file instead.
        var data: Data?
        var file: URL?

        init(id: String, session: Int, name: String, shape: ImageWorker.Prepared, data: Data?, file: URL?) {
            self.id = id; self.session = session; self.name = name; self.shape = shape; self.data = data; self.file = file
        }

        var brief: [String: Any] {
            var out: [String: Any] = ["id": id, "name": name, "thumb": shape.thumb]
            if file != nil { out["file"] = true }
            return out
        }
    }

    private struct Raw {
        let name: String
        let data: Data
        let mime: String
    }

    /// What one giving comes to, gathered as its pictures are opened one after another.
    private final class Outcome {
        var added: [[String: Any]] = []
        var texts: [String] = []
        var notes: [String] = []
        var answer: [String: Any] {
            ["added": added, "text": texts.isEmpty ? "" : texts.joined(separator: " ") + " ", "notes": notes]
        }
    }

    private var items: [Item] = []
    private let worker: ImageWorker
    private let base: URL
    private var folder: PictureFolder?
    private var serial = 0
    private var choosing = false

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

    /// What the pasteboard holds for a session besides text: files, or a picture. Read once, at
    /// the person's paste. Text wins over a picture of the same thing (cells copied from a
    /// spreadsheet come with both); a picture copied in a browser comes with its address as
    /// text, and there the picture is what was meant.
    static func offer(_ pb: NSPasteboard, text: String) -> (kind: String, source: Source)? {
        let urls = (pb.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL]) ?? []
        if !urls.isEmpty { return (kind: "files", source: Source.files(urls)) }
        guard text.isEmpty || pb.availableType(from: [.URL]) != nil else { return nil }
        for kind in kinds {
            if let data = pb.data(forType: kind), !data.isEmpty { return (kind: "picture", source: Source.picture(data)) }
        }
        return nil
    }

    // MARK: Giving a session files or a picture

    /// `done` gets { added: previews of what is now held for the session, text: what to put where
    /// the person types, notes: sentences about anything left out }. Called once, on the main thread.
    func give(_ source: Source, to session: Int, done: @escaping ([String: Any]) -> Void) {
        guard let taker = taker?(session) else { done([:]); return }
        let out = Outcome()
        switch source {
        case .picture(let data):
            guard data.count <= Pictures.largest, let kind = Pictures.kind(of: data) else {
                out.notes.append(data.count > Pictures.largest ? "The copied image is too large to take." : "What was copied is not an image Okkutsu can open.")
                done(out.answer); return
            }
            open([Raw(name: "Pasted image", data: data, mime: kind.mime)], for: session, out, done)
        case .files(let urls):
            var pictures: [URL] = []
            var unwritable = false
            for u in urls {
                // A terminal is given every file as its own path, as Terminal does: nothing is opened.
                if case .message = taker, Self.looksLikePicture(u) { pictures.append(u); continue }
                let path: String?
                if case .terminal = taker { path = Pictures.typed(u.path) } else { path = Pictures.spoken(u.path) }
                if let path { out.texts.append(path) } else { unwritable = true }
            }
            if unwritable { out.notes.append("A file whose name holds characters that cannot be typed safely was left out.") }
            if case .plain(let agent) = taker, urls.contains(where: Self.looksLikePicture) {
                out.notes.append("\(agent) does not take images in a conversation. The file's path is in your message instead.")
            }
            let room = max(0, Pictures.most - items.filter { $0.session == session && $0.data != nil }.count)
            if pictures.count > room {
                pictures = Array(pictures.prefix(room))
                out.notes.append("Only \(Pictures.most) images can wait at a time. The rest were left out.")
            }
            guard !pictures.isEmpty else { done(out.answer); return }
            // Read away from the main thread: a file can be on a slow disk.
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                var raws: [Raw] = [], notes: [String] = []
                for u in pictures {
                    let file = u.resolvingSymlinksInPath()
                    let name = Pictures.shown(u.lastPathComponent)
                    let values = try? file.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
                    guard values?.isRegularFile == true, let size = values?.fileSize, size > 0 else { notes.append("“\(name)” could not be read."); continue }
                    guard size <= Pictures.largest else { notes.append("“\(name)” is too large to take."); continue }
                    guard let data = try? Data(contentsOf: file), let kind = Pictures.kind(of: data) else { notes.append("“\(name)” could not be opened as an image."); continue }
                    raws.append(Raw(name: name, data: data, mime: kind.mime))
                }
                DispatchQueue.main.async {
                    out.notes += notes
                    guard let self else { done(out.answer); return }
                    self.open(raws, for: session, out, done)
                }
            }
        }
    }

    /// Told from the name alone, to decide what to try to open. What a file is, is told from its
    /// bytes once it is read (`Pictures.kind`).
    private static func looksLikePicture(_ url: URL) -> Bool {
        guard let type = UTType(filenameExtension: url.pathExtension.lowercased()) else { return false }
        return type.conforms(to: .image) && !type.conforms(to: .svg)
    }

    /// Opens the pictures one after another, and files each where its taker wants it.
    private func open(_ raws: [Raw], at index: Int = 0, for session: Int, _ out: Outcome, _ done: @escaping ([String: Any]) -> Void) {
        guard index < raws.count else { done(out.answer); return }
        let raw = raws[index]
        worker.prepare(raw.data, mime: raw.mime) { [weak self] shape in
            guard let self else { done(out.answer); return }
            // The session may have ended while its picture was being opened.
            guard let taker = self.taker?(session) else { done([:]); return }
            if let shape {
                self.keep(shape, named: raw.name, for: session, taker, out)
            } else {
                out.notes.append(raw.name == "Pasted image" ? "The copied image could not be opened." : "“\(raw.name)” could not be opened as an image.")
            }
            self.open(raws, at: index + 1, for: session, out, done)
        }
    }

    private func keep(_ shape: ImageWorker.Prepared, named name: String, for session: Int, _ taker: Taker, _ out: Outcome) {
        serial += 1
        let id = "p\(serial)-" + String(UInt32.random(in: 0...UInt32.max), radix: 16)
        if case .message = taker {
            let item = Item(id: id, session: session, name: name, shape: shape, data: shape.data, file: nil)
            items.append(item)
            out.added.append(item.brief)
            return
        }
        if folder == nil { folder = PictureFolder(base: base) }
        guard let file = folder?.write(shape.data, ext: shape.mime == "image/png" ? "png" : "jpg") else {
            out.notes.append("The image could not be saved to a private file.")
            return
        }
        let path: String?
        if case .terminal = taker { path = Pictures.typed(file.path) } else { path = Pictures.spoken(file.path) }
        guard let path else { folder?.remove(file); out.notes.append("The image could not be saved to a private file."); return }
        let item = Item(id: id, session: session, name: name, shape: shape, data: nil, file: file)
        items.append(item)
        out.added.append(item.brief)
        out.texts.append(path)
        if case .plain(let agent) = taker {
            let note = "\(agent) does not take images in a conversation. The image was saved to a private file and its path is in your message."
            if !out.notes.contains(note) { out.notes.append(note) }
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
                self.give(.files(urls), to: id) { reply($0, nil) }
            }
        case "images.remove":
            if let a = b["attachment"] as? String { remove(a) }
            reply(["ok": true], nil)
        case "images.inspect":
            reply(inspect(b["attachment"] as? String ?? ""), nil)
        case "images.list":
            reply(["list": list(id)], nil)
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
        panel.prompt = "Attach"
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

    /// One picture at its full size, for the person to look at.
    private func inspect(_ id: String) -> [String: Any] {
        guard let item = items.first(where: { $0.id == id }) else { return [:] }
        var data = item.data
        if data == nil, let file = item.file, folder?.holds(file) == true { data = try? Data(contentsOf: file) }
        // A file is shown only if it is still the picture that was saved.
        guard let data, Pictures.kind(of: data)?.mime == item.shape.mime else { return [:] }
        let s = item.shape
        return ["url": "data:\(s.mime);base64," + data.base64EncodedString(), "name": item.name, "width": s.width, "height": s.height,
                "sourceWidth": s.sourceWidth, "sourceHeight": s.sourceHeight, "bytes": data.count,
                "kind": s.mime == "image/png" ? "PNG" : "JPEG", "file": item.file != nil]
    }

    /// What is held for a session, for an interface that started over: what waits to be sent in
    /// a conversation, what was saved for a terminal.
    private func list(_ session: Int) -> [[String: Any]] {
        guard let taker = taker?(session) else { return [] }
        if case .terminal = taker { return items.filter { $0.session == session && $0.file != nil }.map(\.brief) }
        return items.filter { $0.session == session && $0.data != nil }.map(\.brief)
    }

    // MARK: Sending and ending

    /// The pictures a message goes with, in the order asked for. Nil unless every one of them
    /// is waiting for this very session.
    func take(_ ids: [String], for session: Int) -> [UnifiedSession.Image]? {
        guard ids.count <= Pictures.most, Set(ids).count == ids.count else { return nil }
        var out: [UnifiedSession.Image] = []
        for id in ids {
            guard let item = items.first(where: { $0.id == id }), item.session == session, let data = item.data else { return nil }
            out.append(UnifiedSession.Image(name: item.name, mimeType: item.shape.mime, data: data, thumb: item.shape.thumb))
        }
        return out
    }

    /// They were handed to the agent: nothing of them is held any longer.
    func sent(_ ids: [String]) {
        items.removeAll { ids.contains($0.id) && $0.file == nil }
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
        return ["held": items.filter { $0.data != nil }.count, "files": files.map { $0.lastPathComponent },
                "present": files.filter { FileManager.default.fileExists(atPath: $0.path) }.count,
                "fileModes": files.map { mode($0.path) }, "folderMode": folder.map { mode($0.url.path) } ?? "",
                "inTemporary": folder.map { $0.url.path.hasPrefix(base.path) } ?? false]
    }
}
