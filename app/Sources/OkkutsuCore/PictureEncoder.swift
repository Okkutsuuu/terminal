import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

/// Writes a picture out from plain pixels (D-038).
///
/// The picture helper gives back pixels and nothing else. Every PNG and JPEG that Okkutsu shows,
/// saves or sends is written here, by the system's own encoder, from a buffer whose size was
/// checked first. So nothing the helper's process could make up is ever read as a picture file
/// by the interface, by an agent or by anything else: the most it can choose is the colour of
/// each pixel. Nothing here opens a picture.
public enum PictureEncoder {
    public struct Encoded {
        public let data: Data
        /// "image/png" or "image/jpeg".
        public let mime: String
        public let width: Int
        public let height: Int
        /// A small JPEG for showing, at most `Pictures.preview` on its longer side.
        public let preview: Data
    }

    /// `pixels` is `width * height * 4` bytes: red, green, blue, alpha (not multiplied in), row
    /// after row from the top. Gives a PNG, which keeps every pixel as it is and is what a
    /// screenshot of text wants; a JPEG on white where the PNG would weigh more than `weight`
    /// (a photograph); and a smaller picture where even that is too much. Nil when the buffer
    /// is not what it claims to be, or nothing fits.
    public static func encode(pixels: Data, width: Int, height: Int, weight: Int = Pictures.weight) -> Encoded? {
        guard width > 0, height > 0, width <= Pictures.edge, height <= Pictures.edge, pixels.count == width * height * 4 else { return nil }
        let opaque = isOpaque(pixels)
        guard let whole = image(pixels, width, height, opaque: opaque) else { return nil }

        let small = fit(width, height, Pictures.preview)
        guard let shown = drawn(whole, small.width, small.height, flat: true),
              let preview = write(shown, as: .jpeg, quality: 0.8), !preview.isEmpty else { return nil }

        var w = width, h = height
        var current = whole
        for _ in 0..<6 {
            if let png = write(current, as: .png), !png.isEmpty, png.count <= weight {
                return Encoded(data: png, mime: "image/png", width: w, height: h, preview: preview)
            }
            if let flat = drawn(current, w, h, flat: true), let jpeg = write(flat, as: .jpeg, quality: 0.85), !jpeg.isEmpty, jpeg.count <= weight {
                return Encoded(data: jpeg, mime: "image/jpeg", width: w, height: h, preview: preview)
            }
            let next = fit(w, h, Int(Double(max(w, h)) * 0.7))
            guard next.width < w || next.height < h, let smaller = drawn(whole, next.width, next.height, flat: opaque) else { return nil }
            (w, h) = (next.width, next.height)
            current = smaller
        }
        return nil
    }

    /// The size that keeps a picture's shape with its longer side at most `edge`.
    public static func fit(_ width: Int, _ height: Int, _ edge: Int) -> (width: Int, height: Int) {
        let longest = max(width, height)
        guard longest > edge, edge > 0 else { return (width, height) }
        let k = Double(edge) / Double(longest)
        return (max(1, Int((Double(width) * k).rounded())), max(1, Int((Double(height) * k).rounded())))
    }

    private static func isOpaque(_ pixels: Data) -> Bool {
        pixels.withUnsafeBytes { (raw: UnsafeRawBufferPointer) -> Bool in
            var i = 3
            while i < raw.count {
                if raw[i] != 255 { return false }
                i += 4
            }
            return true
        }
    }

    private static var colours: CGColorSpace? { CGColorSpace(name: CGColorSpace.sRGB) }

    /// The buffer as a picture in memory. Nothing is decoded: the bytes are the pixels.
    private static func image(_ pixels: Data, _ width: Int, _ height: Int, opaque: Bool) -> CGImage? {
        guard let space = colours, let provider = CGDataProvider(data: pixels as CFData) else { return nil }
        let alpha: CGImageAlphaInfo = opaque ? .noneSkipLast : .last
        return CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4, space: space,
                       bitmapInfo: CGBitmapInfo(rawValue: alpha.rawValue), provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
    }

    /// The picture drawn at a size. `flat` puts it on white with nothing see-through left, as
    /// JPEG needs.
    private static func drawn(_ image: CGImage, _ width: Int, _ height: Int, flat: Bool) -> CGImage? {
        let alpha: CGImageAlphaInfo = flat ? .noneSkipLast : .premultipliedLast
        guard let space = colours,
              let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: alpha.rawValue) else { return nil }
        let all = CGRect(x: 0, y: 0, width: width, height: height)
        context.interpolationQuality = .high
        if flat {
            context.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
            context.fill(all)
        }
        context.draw(image, in: all)
        return context.makeImage()
    }

    private static func write(_ image: CGImage, as type: UTType, quality: Double? = nil) -> Data? {
        let out = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(out as CFMutableData, type.identifier as CFString, 1, nil) else { return nil }
        var options: [CFString: Any] = [:]
        if let quality { options[kCGImageDestinationLossyCompressionQuality] = quality }
        CGImageDestinationAddImage(destination, image, options as CFDictionary)
        return CGImageDestinationFinalize(destination) ? out as Data : nil
    }
}
