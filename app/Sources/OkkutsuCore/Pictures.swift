import Foundation

/// The parts of Okkutsu Vision that need no window (D-038 to D-040): telling what kind of picture
/// some bytes are, how a path is written into a terminal, and the private folder for pictures an
/// agent reads from a path.
public enum Pictures {
    /// The longest side a picture is given to an agent with, the most bytes it may weigh, and
    /// the longest side of its preview. Okkutsu's own bounds, not any provider's.
    public static let edge = 3072
    public static let weight = 3_750_000
    public static let preview = 256
    /// The largest picture taken in at all, and the most at one time.
    public static let largest = 40_000_000
    public static let most = 8

    /// What kind of picture these bytes are, by how they begin. A name or a type someone
    /// declared is never asked. Nil for anything Okkutsu does not open as a picture, which
    /// includes SVG (a document that can ask for other files) and PDF.
    public static func kind(of data: Data) -> (mime: String, ext: String)? {
        let b = [UInt8](data.prefix(16))
        func has(_ bytes: [UInt8], at offset: Int = 0) -> Bool {
            b.count >= offset + bytes.count && Array(b[offset..<(offset + bytes.count)]) == bytes
        }
        if has([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) { return ("image/png", "png") }
        if has([0xFF, 0xD8, 0xFF]) { return ("image/jpeg", "jpg") }
        if has(Array("GIF87a".utf8)) || has(Array("GIF89a".utf8)) { return ("image/gif", "gif") }
        if has(Array("RIFF".utf8)), has(Array("WEBP".utf8), at: 8) { return ("image/webp", "webp") }
        if has([0x49, 0x49, 0x2A, 0x00]) || has([0x4D, 0x4D, 0x00, 0x2A]) { return ("image/tiff", "tiff") }
        if has(Array("BM".utf8)), has([0, 0, 0, 0], at: 6) { return ("image/bmp", "bmp") }
        if has(Array("ftyp".utf8), at: 4), b.count >= 12 {
            let brand = String(decoding: b[8..<12], as: UTF8.self)
            if ["avif", "avis"].contains(brand) { return ("image/avif", "avif") }
            if ["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"].contains(brand) { return ("image/heic", "heic") }
        }
        return nil
    }

    /// The bytes of a `data:` address of exactly this kind, or nil. Used on what the picture
    /// helper gives back, which is checked like a stranger's: anything but plain base64 after
    /// the expected beginning is refused, so such an address is safe to show as a picture.
    public static func dataURL(_ text: String, type: String) -> Data? {
        let head = "data:\(type);base64,"
        guard text.hasPrefix(head) else { return nil }
        return Data(base64Encoded: String(text.dropFirst(head.count)))
    }

    private static let plainMarks = Set("/._-+:@%,=".unicodeScalars)

    /// A path as it is typed into a terminal: every character a shell could read as something
    /// else has a backslash before it, the way Terminal writes a dropped file. Nil for what no
    /// terminal should be given: a path that is not absolute, or that holds a control character
    /// (a new line in a file's name would otherwise arrive as the Return key).
    public static func typed(_ path: String) -> String? {
        guard let plain = spoken(path) else { return nil }
        var out = ""
        for u in plain.unicodeScalars {
            let v = u.value
            var safe = v > 0x7F || (v >= 0x30 && v <= 0x39)
            if !safe { safe = (v >= 0x41 && v <= 0x5A) || (v >= 0x61 && v <= 0x7A) }
            if !safe { safe = plainMarks.contains(u) }
            if !safe { out += "\\" }
            out.unicodeScalars.append(u)
        }
        return out
    }

    /// A path as it is put into a message to an agent: as it is. Nil on the same grounds as `typed`.
    public static func spoken(_ path: String) -> String? {
        guard path.hasPrefix("/"), !path.unicodeScalars.contains(where: { $0.value < 0x20 || (0x7F...0x9F).contains($0.value) || $0.value == 0x2028 || $0.value == 0x2029 }) else { return nil }
        return path
    }

    /// A file's name as it is shown: one line, no control characters, not too long.
    public static func shown(_ name: String) -> String {
        let clean = String(String.UnicodeScalarView(name.unicodeScalars.filter { $0.value >= 0x20 && !(0x7F...0x9F).contains($0.value) && $0.value != 0x2028 && $0.value != 0x2029 }))
        let cut = String(clean.prefix(80))
        return cut.isEmpty ? "Image" : cut
    }
}

/// The private folder for pictures an agent reads from a path. One folder for each run of
/// Okkutsu, inside the person's own temporary folder, readable by them alone (0700, files 0600).
///
/// A run holds a lock on its folder for as long as it lives. That is how a later run tells a
/// folder nobody is using any more (Okkutsu quit without tidying: a crash, a forced quit) from
/// one another Okkutsu still has open, and removes only the first kind.
public final class PictureFolder {
    public let url: URL
    private var lock: Int32
    private var count = 0

    /// Nil when a folder nobody else can read cannot be made. Nothing is saved then.
    public init?(base: URL) {
        guard Self.makePrivate(base) else { return nil }
        var made: URL?
        for _ in 0..<8 {
            let name = String(UInt32.random(in: 0...UInt32.max), radix: 16)
            let candidate = base.appendingPathComponent("run-" + name, isDirectory: true)
            if mkdir(candidate.path, 0o700) == 0 { made = candidate; break }
        }
        guard let made else { return nil }
        // Made and locked in one step, so there is no moment when the folder looks abandoned.
        let fd = open(made.appendingPathComponent(".lock").path, O_CREAT | O_EXCL | O_RDWR | O_EXLOCK | O_NONBLOCK | O_NOFOLLOW | O_CLOEXEC, 0o600)
        guard fd >= 0 else { rmdir(made.path); return nil }
        url = made
        lock = fd
    }

    deinit { if lock >= 0 { close(lock) } }

    /// The base folder exists, is a real folder (not a link to one), is the person's own, and
    /// lets nobody else in.
    private static func makePrivate(_ base: URL) -> Bool {
        if mkdir(base.path, 0o700) != 0 && errno != EEXIST { return false }
        var st = stat()
        guard lstat(base.path, &st) == 0, (st.st_mode & S_IFMT) == S_IFDIR, st.st_uid == getuid() else { return false }
        if st.st_mode & 0o077 != 0 && chmod(base.path, 0o700) != 0 { return false }
        return true
    }

    /// Writes a picture and gives its place. Only ever a new file: nothing is written through a
    /// link or over a file that is there. `ext` is "png" or "jpg".
    public func write(_ data: Data, ext: String) -> URL? {
        guard lock >= 0, ext == "png" || ext == "jpg" else { return nil }
        count += 1
        let file = url.appendingPathComponent("image-\(count).\(ext)")
        let fd = open(file.path, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0o600)
        guard fd >= 0 else { return nil }
        let whole = data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) -> Bool in
            var done = 0
            while done < raw.count {
                let n = Darwin.write(fd, raw.baseAddress! + done, raw.count - done)
                if n > 0 { done += n } else if n < 0 && errno == EINTR { continue } else { return false }
            }
            return true
        }
        close(fd)
        if !whole { unlink(file.path); return nil }
        return file
    }

    /// Whether a file is one of this folder's own pictures, still there.
    public func holds(_ file: URL) -> Bool {
        file.deletingLastPathComponent().path == url.path && file.lastPathComponent.hasPrefix("image-") && FileManager.default.fileExists(atPath: file.path)
    }

    /// Removes one picture. Only a file directly in this folder is ever removed.
    public func remove(_ file: URL) {
        guard file.deletingLastPathComponent().path == url.path, file.lastPathComponent.hasPrefix("image-") else { return }
        unlink(file.path)
    }

    /// Removes the folder and everything in it, and lets go of it. For when Okkutsu quits.
    public func removeAll() {
        guard lock >= 0 else { return }
        try? FileManager.default.removeItem(at: url)
        close(lock)
        lock = -1
    }

    /// For the tests: lets go of the folder without tidying, as a run that is ended without
    /// warning does, and the descriptor the lock is held on.
    func abandon() {
        if lock >= 0 { close(lock) }
        lock = -1
    }

    var lockDescriptor: Int32 { lock }

    /// Removes the folders earlier runs left behind. A folder another Okkutsu still holds is
    /// left alone, and so is one made in the last minute. Returns how many were removed.
    @discardableResult
    public static func sweep(base: URL) -> Int {
        var st = stat()
        guard lstat(base.path, &st) == 0, (st.st_mode & S_IFMT) == S_IFDIR, st.st_uid == getuid(),
              let names = try? FileManager.default.contentsOfDirectory(atPath: base.path) else { return 0 }
        var removed = 0
        for name in names where name.hasPrefix("run-") {
            let dir = base.appendingPathComponent(name, isDirectory: true)
            var ds = stat()
            guard lstat(dir.path, &ds) == 0, (ds.st_mode & S_IFMT) == S_IFDIR else { continue }
            let fd = open(dir.appendingPathComponent(".lock").path, O_RDWR | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK)
            if fd < 0 {
                // No lock at all: only a folder that has been lying there for a while is taken.
                if time(nil) - ds.st_mtimespec.tv_sec > 60, (try? FileManager.default.removeItem(at: dir)) != nil { removed += 1 }
                continue
            }
            if flock(fd, LOCK_EX | LOCK_NB) == 0 {
                if (try? FileManager.default.removeItem(at: dir)) != nil { removed += 1 }
            }
            close(fd)
        }
        return removed
    }
}
