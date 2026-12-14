import XCTest
import CoreGraphics
import ImageIO
@testable import OkkutsuCore

/// The host writes every picture file itself, from plain pixels (D-038). These tests open what
/// it wrote with the system's own reader, which is fine here: the files are this test's own.
final class PictureEncoderTests: XCTestCase {
    private typealias Pixel = (UInt8, UInt8, UInt8, UInt8)

    private func pixels(_ w: Int, _ h: Int, _ at: (Int, Int) -> Pixel) -> Data {
        var d = Data(capacity: w * h * 4)
        for y in 0..<h {
            for x in 0..<w {
                let p = at(x, y)
                d.append(contentsOf: [p.0, p.1, p.2, p.3])
            }
        }
        return d
    }

    /// Pixels nothing can compress, as a photograph's nearly are.
    private func noise(_ w: Int, _ h: Int, seeThroughFrom: Int? = nil) -> Data {
        var x: UInt32 = 12345
        return pixels(w, h) { px, _ in
            if let from = seeThroughFrom, px >= from { return (0, 0, 0, 0) }
            var c: [UInt8] = []
            for _ in 0..<3 {
                x = x &* 1_103_515_245 &+ 12345
                c.append(UInt8(truncatingIfNeeded: x >> 16))
            }
            return (c[0], c[1], c[2], 255)
        }
    }

    private struct Opened {
        let type: String
        let width: Int
        let height: Int
        let alpha: Bool
        let bytes: [UInt8]
        let rowBytes: Int
        func at(_ x: Int, _ y: Int) -> [Int] { (0..<4).map { Int(bytes[y * rowBytes + x * 4 + $0]) } }
    }

    private func opened(_ data: Data) throws -> Opened {
        let source = try XCTUnwrap(CGImageSourceCreateWithData(data as CFData, nil))
        let image = try XCTUnwrap(CGImageSourceCreateImageAtIndex(source, 0, nil))
        let space = try XCTUnwrap(CGColorSpace(name: CGColorSpace.sRGB))
        let context = try XCTUnwrap(CGContext(data: nil, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        let raw = try XCTUnwrap(context.data).assumingMemoryBound(to: UInt8.self)
        let bytes = Array(UnsafeBufferPointer(start: raw, count: context.bytesPerRow * image.height))
        let none: [CGImageAlphaInfo] = [.none, .noneSkipLast, .noneSkipFirst]
        return Opened(type: (CGImageSourceGetType(source) as String?) ?? "", width: image.width, height: image.height,
                      alpha: !none.contains(image.alphaInfo), bytes: bytes, rowBytes: context.bytesPerRow)
    }

    private func near(_ a: [Int], _ b: [Int], _ by: Int = 3) -> Bool {
        a.count == b.count && zip(a, b).allSatisfy { abs($0 - $1) <= by }
    }

    func testAScreenshotComesOutAsAPNGWithEveryPixelAsItWas() throws {
        let shot = pixels(64, 40) { x, y in (16...47).contains(x) && (10...29).contains(y) ? (240, 192, 64, 255) : (32, 64, 128, 255) }
        let made = try XCTUnwrap(PictureEncoder.encode(pixels: shot, width: 64, height: 40))
        XCTAssertEqual(made.mime, "image/png")
        XCTAssertEqual(made.width, 64)
        XCTAssertEqual(made.height, 40)
        XCTAssertEqual(Pictures.kind(of: made.data)?.mime, "image/png")
        let file = try opened(made.data)
        XCTAssertEqual(file.type, "public.png")
        XCTAssertEqual(file.width, 64)
        XCTAssertEqual(file.height, 40)
        XCTAssertFalse(file.alpha, "a picture with nothing see-through is written without that channel")
        XCTAssertTrue(near(file.at(2, 2), [32, 64, 128, 255]), "\(file.at(2, 2))")
        XCTAssertTrue(near(file.at(32, 20), [240, 192, 64, 255]), "\(file.at(32, 20))")
        // The top stays the top.
        let tall = pixels(8, 8) { _, y in y < 2 ? (255, 0, 0, 255) : (0, 0, 255, 255) }
        let upright = try opened(try XCTUnwrap(PictureEncoder.encode(pixels: tall, width: 8, height: 8)).data)
        XCTAssertTrue(near(upright.at(4, 0), [255, 0, 0, 255]), "\(upright.at(4, 0))")
        XCTAssertTrue(near(upright.at(4, 7), [0, 0, 255, 255]), "\(upright.at(4, 7))")
    }

    func testWhatWasSeeThroughStaysSeeThroughInAPNG() throws {
        let half = pixels(40, 40) { x, _ in x < 20 ? (255, 0, 0, 255) : (0, 0, 0, 0) }
        let made = try XCTUnwrap(PictureEncoder.encode(pixels: half, width: 40, height: 40))
        XCTAssertEqual(made.mime, "image/png")
        let file = try opened(made.data)
        XCTAssertTrue(file.alpha)
        XCTAssertTrue(near(file.at(5, 5), [255, 0, 0, 255]), "\(file.at(5, 5))")
        XCTAssertEqual(file.at(35, 5)[3], 0)
    }

    func testAPreviewIsASmallJPEGOfTheSameShape() throws {
        let wide = pixels(1024, 512) { x, y in (UInt8(x % 256), UInt8(y % 256), 90, 255) }
        let made = try XCTUnwrap(PictureEncoder.encode(pixels: wide, width: 1024, height: 512))
        let preview = try opened(made.preview)
        XCTAssertEqual(preview.type, "public.jpeg")
        XCTAssertEqual(preview.width, 256)
        XCTAssertEqual(preview.height, 128)
        XCTAssertEqual(Pictures.kind(of: made.preview)?.mime, "image/jpeg")
        // A small picture's preview is not made larger than the picture.
        let small = try XCTUnwrap(PictureEncoder.encode(pixels: pixels(20, 10) { _, _ in (1, 2, 3, 255) }, width: 20, height: 10))
        XCTAssertEqual(try opened(small.preview).width, 20)
    }

    func testAPictureTooHeavyAsAPNGBecomesAJPEG() throws {
        // 400 by 300 of noise is 360,000 bytes that no PNG can make fewer. A JPEG can.
        let photo = noise(400, 300)
        let made = try XCTUnwrap(PictureEncoder.encode(pixels: photo, width: 400, height: 300, weight: 340_000))
        XCTAssertEqual(made.mime, "image/jpeg")
        XCTAssertLessThanOrEqual(made.data.count, 340_000)
        XCTAssertEqual(made.width, 400)
        XCTAssertEqual(made.height, 300)
        let file = try opened(made.data)
        XCTAssertEqual(file.type, "public.jpeg")
        XCTAssertEqual(file.width, 400)
        XCTAssertFalse(file.alpha)
        // With room enough it stays a PNG.
        let roomy = try XCTUnwrap(PictureEncoder.encode(pixels: photo, width: 400, height: 300))
        XCTAssertEqual(roomy.mime, "image/png")
        XCTAssertEqual(roomy.width, 400)
    }

    func testAPictureTooHeavyEvenSoIsMadeSmallerAndKeepsItsShape() throws {
        let made = try XCTUnwrap(PictureEncoder.encode(pixels: noise(400, 300), width: 400, height: 300, weight: 30_000))
        XCTAssertLessThanOrEqual(made.data.count, 30_000)
        XCTAssertLessThan(made.width, 400)
        XCTAssertEqual(Double(made.width) / Double(made.height), 4.0 / 3.0, accuracy: 0.05)
        let file = try opened(made.data)
        XCTAssertEqual(file.type, made.mime == "image/png" ? "public.png" : "public.jpeg")
        XCTAssertEqual(Pictures.kind(of: made.data)?.mime, made.mime)
        XCTAssertEqual(file.width, made.width)
        XCTAssertEqual(file.height, made.height)
    }

    func testWhatIsSeeThroughGoesOnWhiteInAJPEG() throws {
        // The left half is noise (60,000 bytes no PNG can make fewer), the right half see-through.
        let made = try XCTUnwrap(PictureEncoder.encode(pixels: noise(200, 200, seeThroughFrom: 100), width: 200, height: 200, weight: 55_000))
        XCTAssertEqual(made.mime, "image/jpeg")
        XCTAssertEqual(made.width, 200)
        let file = try opened(made.data)
        let p = file.at(175, 100)
        XCTAssertTrue(p[0] > 230 && p[1] > 230 && p[2] > 230, "\(p)")
    }

    func testWhereNothingFitsNothingIsMadeUp() {
        XCTAssertNil(PictureEncoder.encode(pixels: noise(400, 300), width: 400, height: 300, weight: 200))
    }

    func testABufferThatIsNotWhatItClaimsToBeIsRefused() {
        let good = pixels(10, 10) { _, _ in (1, 2, 3, 255) }
        XCTAssertNotNil(PictureEncoder.encode(pixels: good, width: 10, height: 10))
        XCTAssertNil(PictureEncoder.encode(pixels: good, width: 10, height: 11), "fewer pixels than the size says")
        XCTAssertNil(PictureEncoder.encode(pixels: good, width: 5, height: 10), "more pixels than the size says")
        XCTAssertNil(PictureEncoder.encode(pixels: good + Data([0]), width: 10, height: 10))
        XCTAssertNil(PictureEncoder.encode(pixels: Data(), width: 0, height: 0))
        XCTAssertNil(PictureEncoder.encode(pixels: good, width: -10, height: -10))
        XCTAssertNil(PictureEncoder.encode(pixels: Data(count: (Pictures.edge + 1) * 4), width: Pictures.edge + 1, height: 1), "wider than any picture Okkutsu keeps")
    }

    func testTheSizeThatKeepsAPicturesShape() {
        XCTAssertTrue(PictureEncoder.fit(640, 400, 256) == (256, 160))
        XCTAssertTrue(PictureEncoder.fit(100, 50, 256) == (100, 50))
        XCTAssertTrue(PictureEncoder.fit(3, 3000, 256) == (1, 256))
        XCTAssertTrue(PictureEncoder.fit(4000, 3000, 3072) == (3072, 2304))
    }
}
