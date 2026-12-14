import XCTest
@testable import OkkutsuCore

/// Okkutsu Vision's parts that need no window: what kind of picture some bytes are, how a path is
/// typed, and the private folder (D-038 to D-040).
final class PicturesTests: XCTestCase {
    private var base: URL!

    override func setUp() {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("okk-pictures-\(UUID().uuidString)", isDirectory: true)
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: base)
    }

    private func mode(_ url: URL) -> mode_t {
        var st = stat()
        return lstat(url.path, &st) == 0 ? st.st_mode & 0o777 : 0
    }

    private let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13])

    // MARK: Kinds

    func testAPictureIsToldFromItsFirstBytes() {
        func kind(_ bytes: [UInt8]) -> String? { Pictures.kind(of: Data(bytes))?.mime }
        XCTAssertEqual(kind([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0]), "image/png")
        XCTAssertEqual(kind([0xFF, 0xD8, 0xFF, 0xE0, 0, 16]), "image/jpeg")
        XCTAssertEqual(kind(Array("GIF89a".utf8) + [1, 0, 1, 0]), "image/gif")
        XCTAssertEqual(kind(Array("GIF87a".utf8)), "image/gif")
        XCTAssertEqual(kind(Array("RIFF".utf8) + [1, 2, 3, 4] + Array("WEBPVP8 ".utf8)), "image/webp")
        XCTAssertEqual(kind([0x49, 0x49, 0x2A, 0x00, 8, 0]), "image/tiff")
        XCTAssertEqual(kind([0x4D, 0x4D, 0x00, 0x2A, 0, 8]), "image/tiff")
        XCTAssertEqual(kind(Array("BM".utf8) + [70, 0, 0, 0, 0, 0, 0, 0, 54, 0]), "image/bmp")
        XCTAssertEqual(kind([0, 0, 0, 24] + Array("ftypheic".utf8) + [0, 0, 0, 0]), "image/heic")
        XCTAssertEqual(kind([0, 0, 0, 24] + Array("ftypmif1".utf8) + [0, 0, 0, 0]), "image/heic")
        XCTAssertEqual(kind([0, 0, 0, 28] + Array("ftypavif".utf8) + [0, 0, 0, 0]), "image/avif")
        XCTAssertEqual(Pictures.kind(of: Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))?.ext, "png")
        XCTAssertEqual(Pictures.kind(of: Data([0xFF, 0xD8, 0xFF]))?.ext, "jpg")
    }

    func testWhatIsNoPictureIsNotTakenForOne() {
        func kind(_ text: String) -> String? { Pictures.kind(of: Data(text.utf8))?.mime }
        XCTAssertNil(kind(""))
        XCTAssertNil(kind("just some words"))
        // A drawing that is really a document, and can ask for other files.
        XCTAssertNil(kind("<svg xmlns=\"http://www.w3.org/2000/svg\"><image href=\"file:///etc/passwd\"/></svg>"))
        XCTAssertNil(kind("<?xml version=\"1.0\"?><svg/>"))
        XCTAssertNil(kind("%PDF-1.7"))
        XCTAssertNil(kind("#!/bin/sh\nrm -rf ~\n"))
        // A film, a sound: the same container as HEIC, another brand.
        XCTAssertNil(Pictures.kind(of: Data([0, 0, 0, 24] + Array("ftypisom".utf8) + [0, 0, 0, 0])))
        XCTAssertNil(Pictures.kind(of: Data([0, 0, 0, 24] + Array("ftypM4A ".utf8) + [0, 0, 0, 0])))
        // Nearly, but not.
        XCTAssertNil(Pictures.kind(of: Data([0x89, 0x50, 0x4E, 0x47])))
        XCTAssertNil(Pictures.kind(of: Data([0xFF, 0xD8])))
        XCTAssertNil(Pictures.kind(of: Data(Array("BM".utf8) + [70, 0, 0, 0, 1, 0, 0, 0])))
        XCTAssertNil(Pictures.kind(of: Data(Array("RIFF".utf8) + [1, 2, 3, 4] + Array("WAVEfmt ".utf8))))
    }

    func testAPicturesOwnAccountOfItsSizeIsReadWithoutOpeningIt() {
        func png(_ w: UInt32, _ h: UInt32) -> Data {
            var d = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13]) + Data("IHDR".utf8)
            for v in [w, h] { d.append(contentsOf: [UInt8(v >> 24), UInt8(v >> 16 & 255), UInt8(v >> 8 & 255), UInt8(v & 255)]) }
            return d + Data([8, 6, 0, 0, 0])
        }
        XCTAssertEqual(Pictures.declared(png(640, 400))?.width, 640)
        XCTAssertEqual(Pictures.declared(png(640, 400))?.height, 400)
        XCTAssertTrue(Pictures.fits(png(10000, 10000)))
        XCTAssertFalse(Pictures.fits(png(20000, 20000)), "a small file that says it is enormous is not opened")
        XCTAssertFalse(Pictures.fits(png(4_000_000_000, 4_000_000_000)))
        XCTAssertFalse(Pictures.fits(png(0, 10)))

        let gif = Data("GIF89a".utf8) + Data([0x10, 0x27, 0x10, 0x27, 0, 0, 0])
        XCTAssertEqual(Pictures.declared(gif)?.width, 10000)
        XCTAssertEqual(Pictures.declared(gif)?.height, 10000)
        XCTAssertFalse(Pictures.fits(Data("GIF89a".utf8) + Data([0xFF, 0xFF, 0xFF, 0xFF, 0, 0, 0])))

        // A JPEG says its size in a later part, after others.
        func jpeg(_ w: Int, _ h: Int) -> Data {
            var d = Data([0xFF, 0xD8, 0xFF, 0xE0, 0, 16]) + Data(count: 14)
            d += Data([0xFF, 0xE1, 0, 8]) + Data(count: 6)
            d += Data([0xFF, 0xC2, 0, 17, 8, UInt8(h >> 8), UInt8(h & 255), UInt8(w >> 8), UInt8(w & 255), 3]) + Data(count: 9)
            return d
        }
        XCTAssertEqual(Pictures.declared(jpeg(4032, 3024))?.width, 4032)
        XCTAssertEqual(Pictures.declared(jpeg(4032, 3024))?.height, 3024)
        XCTAssertTrue(Pictures.fits(jpeg(4032, 3024)))
        XCTAssertFalse(Pictures.fits(jpeg(65535, 65535)))

        // One that does not say, or is of a kind not read here, is left to the helper.
        XCTAssertNil(Pictures.declared(Data([0xFF, 0xD8, 0xFF, 0xE0, 0, 16])))
        XCTAssertTrue(Pictures.fits(Data([0xFF, 0xD8, 0xFF, 0xE0, 0, 16])))
        XCTAssertNil(Pictures.declared(Data([0x49, 0x49, 0x2A, 0x00, 8, 0])))
        XCTAssertNil(Pictures.declared(Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])))
        XCTAssertTrue(Pictures.fits(Data("not a picture".utf8)))
    }

    func testAFileIsReadFromOneOpeningAndOnlyIfItIsAnOrdinaryFile() throws {
        try FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        let file = base.appendingPathComponent("a.png")
        try png.write(to: file)
        guard case .data(let got) = Pictures.read(file, limit: 100) else { return XCTFail("an ordinary file was not read") }
        XCTAssertEqual(got, png)
        guard case .tooLarge = Pictures.read(file, limit: 5) else { return XCTFail("a file over the limit was read") }
        guard case .unreadable = Pictures.read(base.appendingPathComponent("missing.png"), limit: 100) else { return XCTFail("a missing file was read") }
        guard case .unreadable = Pictures.read(base, limit: 100) else { return XCTFail("a folder was read") }
        let empty = base.appendingPathComponent("empty.png")
        try Data().write(to: empty)
        guard case .unreadable = Pictures.read(empty, limit: 100) else { return XCTFail("an empty file was read") }
        // A pipe where a file should be is not waited on.
        let pipe = base.appendingPathComponent("pipe.png")
        XCTAssertEqual(mkfifo(pipe.path, 0o600), 0)
        guard case .unreadable = Pictures.read(pipe, limit: 100) else { return XCTFail("a pipe was read") }
    }

    // MARK: Paths

    func testAPathIsTypedTheWayTerminalTypesADroppedFile() {
        XCTAssertEqual(Pictures.typed("/tmp/a.png"), "/tmp/a.png")
        XCTAssertEqual(Pictures.typed("/Users/someone/Desktop/Screenshot 2026-12-14 at 10.04.31.png"), "/Users/someone/Desktop/Screenshot\\ 2026-12-14\\ at\\ 10.04.31.png")
        XCTAssertEqual(Pictures.typed("/tmp/it's (1) & more; $HOME `id` \"q\" *?[x]!#~|<>{}\\.png"),
                       "/tmp/it\\'s\\ \\(1\\)\\ \\&\\ more\\;\\ \\$HOME\\ \\`id\\`\\ \\\"q\\\"\\ \\*\\?\\[x\\]\\!\\#\\~\\|\\<\\>\\{\\}\\\\.png")
        XCTAssertEqual(Pictures.typed("/tmp/-rf"), "/tmp/-rf")
        XCTAssertEqual(Pictures.typed("/tmp/größe-画像.png"), "/tmp/größe-画像.png")
        XCTAssertEqual(Pictures.typed("/var/folders/zz/zyxvpxvq6csfxvn_n0000000000000/T/okkutsu-images/run-1a2b3c/image-1.png"),
                       "/var/folders/zz/zyxvpxvq6csfxvn_n0000000000000/T/okkutsu-images/run-1a2b3c/image-1.png")
    }

    func testAPathThatCouldTypeAKeyIsNotTyped() {
        // A new line in a file's name would arrive as the Return key.
        XCTAssertNil(Pictures.typed("/tmp/a\nrm -rf ~\n.png"))
        XCTAssertNil(Pictures.typed("/tmp/a\r.png"))
        XCTAssertNil(Pictures.typed("/tmp/a\u{1B}[201~.png"))
        XCTAssertNil(Pictures.typed("/tmp/a\u{7F}.png"))
        XCTAssertNil(Pictures.typed("/tmp/a\u{9B}201~.png"))
        XCTAssertNil(Pictures.typed("/tmp/a\u{0}.png"))
        XCTAssertNil(Pictures.typed("/tmp/a\tb.png"))
        XCTAssertNil(Pictures.typed("/tmp/a\u{2028}b.png"))
        XCTAssertNil(Pictures.typed("relative/a.png"))
        XCTAssertNil(Pictures.typed(""))
        XCTAssertNil(Pictures.spoken("/tmp/a\nb.png"))
        XCTAssertNil(Pictures.spoken("a.png"))
        XCTAssertEqual(Pictures.spoken("/tmp/My Picture (1).png"), "/tmp/My Picture (1).png")
    }

    func testANameWithCharactersThatAreReadButNotSeenIsNotTyped() {
        // Hidden words (tag characters), a name turned around, joiners nobody sees.
        XCTAssertNil(Pictures.typed("/tmp/a\u{E0041}\u{E0042}.png"))
        XCTAssertNil(Pictures.spoken("/tmp/a\u{202E}gnp.exe"))
        XCTAssertNil(Pictures.typed("/tmp/a\u{200B}b.png"))
        XCTAssertNil(Pictures.spoken("/tmp/a\u{FEFF}b.png"))
        XCTAssertNil(Pictures.spoken("/tmp/a\u{2066}b.png"))
        XCTAssertEqual(Pictures.shown("a\u{202E}b\u{E0041}c\u{200B}.png"), "abc.png")
        // The narrow space macOS puts in a screenshot's name is an ordinary character.
        XCTAssertEqual(Pictures.typed("/tmp/Screenshot at 10.04.31\u{202F}AM.png"), "/tmp/Screenshot\\ at\\ 10.04.31\u{202F}AM.png")
    }

    func testAFileNameIsShownOnOneLine() {
        XCTAssertEqual(Pictures.shown("shot.png"), "shot.png")
        XCTAssertEqual(Pictures.shown("a\nb\u{1B}[31m.png"), "ab[31m.png")
        XCTAssertEqual(Pictures.shown(""), "Image")
        XCTAssertEqual(Pictures.shown("\n\r"), "Image")
        XCTAssertEqual(Pictures.shown(String(repeating: "x", count: 300)).count, 80)
    }

    // MARK: The private folder

    func testPicturesAreKeptWhereOnlyThePersonCanRead() throws {
        let folder = try XCTUnwrap(PictureFolder(base: base))
        XCTAssertEqual(mode(base), 0o700)
        XCTAssertEqual(mode(folder.url), 0o700)
        XCTAssertEqual(folder.url.deletingLastPathComponent().path, base.path)
        XCTAssertTrue(folder.url.lastPathComponent.hasPrefix("run-"))

        let one = try XCTUnwrap(folder.write(png, ext: "png"))
        let two = try XCTUnwrap(folder.write(Data([0xFF, 0xD8, 0xFF, 0xE0]), ext: "jpg"))
        XCTAssertEqual(one.lastPathComponent, "image-1.png")
        XCTAssertEqual(two.lastPathComponent, "image-2.jpg")
        XCTAssertEqual(mode(one), 0o600)
        XCTAssertEqual(mode(two), 0o600)
        XCTAssertEqual(try Data(contentsOf: one), png)
        // No other kind of file is ever written there.
        XCTAssertNil(folder.write(png, ext: "sh"))
        XCTAssertNil(folder.write(png, ext: "../x"))

        folder.remove(one)
        XCTAssertFalse(FileManager.default.fileExists(atPath: one.path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: two.path))

        folder.removeAll()
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder.url.path))
        XCTAssertNil(folder.write(png, ext: "png"), "nothing is written once the folder is let go")
    }

    func testOnlyItsOwnPicturesAreEverRemoved() throws {
        let folder = try XCTUnwrap(PictureFolder(base: base))
        let outside = base.appendingPathComponent("image-keep.png")
        try png.write(to: outside)
        let other = folder.url.appendingPathComponent("notes.txt")
        try Data("mine".utf8).write(to: other)
        folder.remove(outside)
        folder.remove(other)
        folder.remove(folder.url.appendingPathComponent("../image-keep.png"))
        folder.remove(URL(fileURLWithPath: "/etc/hosts"))
        XCTAssertTrue(FileManager.default.fileExists(atPath: outside.path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: other.path))
        folder.removeAll()
    }

    func testAFolderThatIsNotPrivateIsNotUsed() throws {
        // A link where the folder should be: someone else's choice of place. Nothing is kept there.
        let real = FileManager.default.temporaryDirectory.appendingPathComponent("okk-elsewhere-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: real, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: real) }
        try FileManager.default.createSymbolicLink(at: base, withDestinationURL: real)
        XCTAssertNil(PictureFolder(base: base))
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: real.path), [])
        try FileManager.default.removeItem(at: base)

        // A file where the folder should be.
        try Data().write(to: base)
        XCTAssertNil(PictureFolder(base: base))
        try FileManager.default.removeItem(at: base)

        // A folder others could read is closed to them before it is used.
        try FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        XCTAssertEqual(chmod(base.path, 0o755), 0)
        let folder = try XCTUnwrap(PictureFolder(base: base))
        XCTAssertEqual(mode(base), 0o700)
        folder.removeAll()
    }

    func testWhatAnEarlierRunLeftBehindIsRemovedAndWhatIsInUseIsNot() throws {
        // A run that is still going: it holds its folder.
        let live = try XCTUnwrap(PictureFolder(base: base))
        let kept = try XCTUnwrap(live.write(png, ext: "png"))

        // A run that ended without tidying: its folder and lock file are there, held by nobody.
        let dead = base.appendingPathComponent("run-dead", isDirectory: true)
        try FileManager.default.createDirectory(at: dead, withIntermediateDirectories: true)
        try Data().write(to: dead.appendingPathComponent(".lock"))
        try png.write(to: dead.appendingPathComponent("image-1.png"))

        // A folder with no lock at all, made just now: it may be another run's, a moment before it locks.
        let fresh = base.appendingPathComponent("run-fresh", isDirectory: true)
        try FileManager.default.createDirectory(at: fresh, withIntermediateDirectories: true)
        // The same, but old.
        let stale = base.appendingPathComponent("run-stale", isDirectory: true)
        try FileManager.default.createDirectory(at: stale, withIntermediateDirectories: true)
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSinceNow: -3600)], ofItemAtPath: stale.path)

        // Things that are not a run's folder are never touched.
        let bystander = base.appendingPathComponent("something-else", isDirectory: true)
        try FileManager.default.createDirectory(at: bystander, withIntermediateDirectories: true)
        let target = FileManager.default.temporaryDirectory.appendingPathComponent("okk-target-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: target, withIntermediateDirectories: true)
        try png.write(to: target.appendingPathComponent("precious.png"))
        defer { try? FileManager.default.removeItem(at: target) }
        try FileManager.default.createSymbolicLink(at: base.appendingPathComponent("run-link"), withDestinationURL: target)

        XCTAssertEqual(PictureFolder.sweep(base: base), 2)
        XCTAssertFalse(FileManager.default.fileExists(atPath: dead.path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: stale.path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: fresh.path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: kept.path), "a folder another run holds is left alone")
        XCTAssertTrue(FileManager.default.fileExists(atPath: bystander.path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: target.appendingPathComponent("precious.png").path), "a link is never followed")

        // Once the run lets go without tidying (as when it is ended), the next sweep takes its folder.
        XCTAssertEqual(PictureFolder.sweep(base: base), 0)
        live.abandon()
        XCTAssertEqual(PictureFolder.sweep(base: base), 1)
        XCTAssertFalse(FileManager.default.fileExists(atPath: kept.path))
    }

    func testTwoRunsKeepApart() throws {
        let a = try XCTUnwrap(PictureFolder(base: base))
        let b = try XCTUnwrap(PictureFolder(base: base))
        XCTAssertNotEqual(a.url.path, b.url.path)
        let fa = try XCTUnwrap(a.write(png, ext: "png"))
        let fb = try XCTUnwrap(b.write(png, ext: "png"))
        b.remove(fa)
        XCTAssertTrue(FileManager.default.fileExists(atPath: fa.path), "one run never removes another's picture")
        a.removeAll()
        XCTAssertTrue(FileManager.default.fileExists(atPath: fb.path))
        b.removeAll()
    }

    func testTheLockIsNotHandedToProgramsThatAreStarted() throws {
        // A shell or an agent started later must not keep the folder looking in use after
        // Okkutsu has gone: the lock is closed in every program that is started.
        let folder = try XCTUnwrap(PictureFolder(base: base))
        XCTAssertNotEqual(fcntl(folder.lockDescriptor, F_GETFD) & FD_CLOEXEC, 0)
        folder.removeAll()
    }
}
