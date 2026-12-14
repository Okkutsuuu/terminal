import XCTest
@testable import OkkutsuCore

final class ReplayBufferTests: XCTestCase {
    private let esc = "\u{1b}"
    private func bytes(_ s: String) -> Data { Data(s.utf8) }
    private func text(_ d: Data) -> String { String(decoding: d, as: UTF8.self) }

    func testKeepsEverythingUntilFull() {
        var b = ReplayBuffer(capacity: 64)
        b.append(bytes("hello "))
        b.append(bytes("world"))
        XCTAssertEqual(text(b.snapshot()), "hello world")
        XCTAssertEqual(b.total, 11)
    }

    func testKeepsOnlyTheNewestBytes() {
        var b = ReplayBuffer(capacity: 16)
        for i in 0..<10 { b.append(bytes("line \(i)\n")) }
        let s = text(b.snapshot())
        XCTAssertEqual(s, "7\nline 8\nline 9\n")
        XCTAssertEqual(b.total, 70)
        XCTAssertEqual(b.count, 16)
    }

    func testAChunkLargerThanTheBufferKeepsItsEnd() {
        var b = ReplayBuffer(capacity: 16)
        b.append(bytes("old"))
        b.append(bytes(String(repeating: "x", count: 100) + "the end"))
        XCTAssertEqual(text(b.snapshot()), String(repeating: "x", count: 9) + "the end")
        XCTAssertEqual(b.total, 110)
    }

    func testWrapsManyTimesWithOddSizes() {
        var b = ReplayBuffer(capacity: 32)
        var all = ""
        for i in 0..<200 {
            let piece = String(repeating: Character(UnicodeScalar(UInt8(97 + i % 26))), count: 1 + i % 13)
            all += piece
            b.append(bytes(piece))
            XCTAssertEqual(text(b.snapshot()), String(all.suffix(32)))
        }
    }

    func testModesSetBeforeTheKeptOutputAreReplayedFirst() {
        var b = ReplayBuffer(capacity: 32)
        b.append(bytes("\(esc)[?1049h\(esc)[?2004h\(esc)[?1h\(esc)="))
        b.append(bytes(String(repeating: "a", count: 64)))
        let s = text(b.snapshot())
        XCTAssertTrue(s.hasPrefix("\(esc)[?1049h"))
        XCTAssertTrue(s.contains("\(esc)[?2004h"))
        XCTAssertTrue(s.contains("\(esc)[?1h"))
        XCTAssertTrue(s.contains("\(esc)="))
        XCTAssertTrue(s.hasSuffix(String(repeating: "a", count: 32)))
    }

    func testModesStillInTheKeptOutputAreNotSetTwice() {
        var b = ReplayBuffer(capacity: 64)
        b.append(bytes("\(esc)[?1049hscreen"))
        XCTAssertEqual(text(b.snapshot()), "\(esc)[?1049hscreen")
    }

    func testAModeTurnedOffAgainIsReplayedAsOff() {
        var b = ReplayBuffer(capacity: 16)
        b.append(bytes("\(esc)[?2004h\(esc)[?1049h.....\(esc)[?1049l\(esc)[?2004l"))
        b.append(bytes(String(repeating: "b", count: 40)))
        let s = text(b.snapshot())
        XCTAssertFalse(s.contains("\(esc)[?1049h"))
        XCTAssertTrue(s.contains("\(esc)[?2004l"))
        XCTAssertTrue(s.hasSuffix(String(repeating: "b", count: 16)))
    }

    func testTheReplayNeverStartsInsideASequence() {
        var b = ReplayBuffer(capacity: 16)
        // 28 bytes; the 16 kept begin in the middle of the colour sequence.
        b.append(bytes("0123456789\(esc)[38;5;196mred\(esc)[0m"))
        XCTAssertEqual(text(b.snapshot()), "red\(esc)[0m")
    }

    func testTheReplayNeverStartsInsideACharacter() {
        var b = ReplayBuffer(capacity: 16)
        // 32 bytes; the 16 kept begin with the second byte of "é".
        b.append(bytes(String(repeating: "x", count: 15) + "é" + "0123456789abcde"))
        XCTAssertEqual(text(b.snapshot()), "0123456789abcde")
    }

    func testTrackerIgnoresMomentaryAndUnknownModes() {
        var t = TerminalModeTracker()
        t.feed(bytes("\(esc)[?2026h\(esc)[?1048h\(esc)[?31337h\(esc)[?25l"))
        XCTAssertEqual(t.privateModes, [25: false])
    }

    func testTrackerReadsSeveralModesAndSequencesSplitAcrossReads() {
        var t = TerminalModeTracker()
        t.feed(bytes("plain text \(esc)[?1000;10"))
        XCTAssertFalse(t.isGround)
        t.feed(bytes("06h more text"))
        XCTAssertTrue(t.isGround)
        XCTAssertEqual(t.privateModes, [1000: true, 1006: true])
    }

    func testTrackerSkipsTextInsideTitlesAndOtherStrings() {
        var t = TerminalModeTracker()
        t.feed(bytes("\(esc)]0;[?1049h\u{07}\(esc)P[?2004h\(esc)\\"))
        XCTAssertTrue(t.isGround)
        XCTAssertEqual(t.privateModes, [:])
    }

    func testTrackerKeyboardCursorAndMargins() {
        var t = TerminalModeTracker()
        t.feed(bytes("\(esc)[>1u\(esc)[>3u\(esc)[<u\(esc)[4 q\(esc)[3;20r\(esc)[>4;2m\(esc)="))
        XCTAssertEqual(t.keyboardFlags, [1])
        XCTAssertEqual(t.cursorStyle, 4)
        XCTAssertEqual(t.scrollRegion, Array("3;20".utf8))
        XCTAssertEqual(t.modifyOtherKeys, 2)
        XCTAssertTrue(t.keypadApplication)
        let p = text(t.preamble)
        for part in ["\(esc)[3;20r", "\(esc)[4 q", "\(esc)=", "\(esc)[>1u", "\(esc)[>4;2m"] { XCTAssertTrue(p.contains(part), part) }
        // Leaving the alternate screen forgets its margins; a plain colour change is not a mode.
        t.feed(bytes("\(esc)[?1049l\(esc)[31m"))
        XCTAssertNil(t.scrollRegion)
    }

    func testAFullResetForgetsEverything() {
        var t = TerminalModeTracker()
        t.feed(bytes("\(esc)[?1049h\(esc)[?2004h\(esc)=\(esc)c"))
        XCTAssertEqual(t, TerminalModeTracker())
        XCTAssertEqual(t.preamble.count, 0)
    }

    func testFeedingByteByByteMatchesFeedingAtOnce() {
        let stream = "a\(esc)[?1h\(esc)]2;t\(esc)\\b\(esc)[?1049h\(esc)(0c\(esc)[?25l\(esc)[2 q"
        var whole = TerminalModeTracker(), single = TerminalModeTracker()
        whole.feed(bytes(stream))
        for b in stream.utf8 { single.feed(byte: b) }
        XCTAssertEqual(whole, single)
        XCTAssertEqual(whole.privateModes, [1: true, 1049: true, 25: false])
    }
}
