import XCTest
@testable import OkkutsuCore

final class LineDiffTests: XCTestCase {
    func testANewFileIsAllAdded() {
        let s = LineDiff.summary(old: nil, new: "one\ntwo\n")
        XCTAssertEqual(s.added, 2)
        XCTAssertEqual(s.removed, 0)
        XCTAssertEqual(s.preview.map(\.sign), ["+", "+"])
    }

    func testAChangedLineIsOneRemovedAndOneAdded() {
        let s = LineDiff.summary(old: "a\nb\nc\nd\ne\nf\ng\n", new: "a\nb\nc\nD\ne\nf\ng\n")
        XCTAssertEqual(s.added, 1)
        XCTAssertEqual(s.removed, 1)
        XCTAssertEqual(s.preview.map(\.sign), [" ", " ", "-", "+", " ", " "], "two lines of what is around the change")
        XCTAssertEqual(s.preview.map(\.text), ["b", "c", "d", "D", "e", "f"])
    }

    func testChangesFarApartAreSeparated() {
        let old = (1...40).map(String.init).joined(separator: "\n")
        let new = old.replacingOccurrences(of: "\n5\n", with: "\nfive\n").replacingOccurrences(of: "\n35\n", with: "\nthirty-five\n")
        let s = LineDiff.summary(old: old, new: new)
        XCTAssertEqual(s.added, 2)
        XCTAssertEqual(s.removed, 2)
        XCTAssertEqual(s.preview.filter { $0.sign == "…" }.count, 1)
    }

    func testIdenticalTextsHaveNoChanges() {
        let s = LineDiff.summary(old: "same\n", new: "same\n")
        XCTAssertEqual(s.added + s.removed, 0)
        XCTAssertTrue(s.preview.isEmpty)
    }

    func testVeryLongTextsAreNotComparedLineByLine() {
        let old = String(repeating: "x\n", count: 4000), new = String(repeating: "x\n", count: 4500)
        let s = LineDiff.summary(old: old, new: new)
        XCTAssertFalse(s.exact)
        XCTAssertEqual(s.added, 500)
        XCTAssertTrue(s.preview.isEmpty)
    }

    func testThePreviewIsBounded() {
        let new = (1...500).map { "line \($0)" }.joined(separator: "\n")
        let s = LineDiff.summary(old: "", new: new, maxPreview: 30)
        XCTAssertEqual(s.added, 500)
        XCTAssertEqual(s.preview.count, 31)
        XCTAssertEqual(s.preview.last?.sign, "…")
    }
}
