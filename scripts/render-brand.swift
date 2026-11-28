// Run from the repository root on macOS: swift scripts/render-brand.swift
import AppKit

func color(_ hex: UInt32) -> NSColor {
    NSColor(srgbRed: CGFloat((hex >> 16) & 255) / 255,
            green: CGFloat((hex >> 8) & 255) / 255,
            blue: CGFloat(hex & 255) / 255,
            alpha: 1)
}

let forest = color(0x20372E)
let markGreen = color(0x34634B)
let ivory = color(0xFFF7EA)
let clay = color(0xAE704D)
let dot = color(0xE8B286)
let ink = color(0x242B23)

func mark(_ x: CGFloat, _ y: CGFloat, _ size: CGFloat, rounded: Bool = true) {
    NSGraphicsContext.saveGraphicsState()
    (AffineTransform(translationByX: x, byY: y) as NSAffineTransform).concat()
    (AffineTransform(scale: size / 64) as NSAffineTransform).concat()

    markGreen.setFill()
    NSBezierPath(roundedRect: NSRect(x: 0, y: 0, width: 64, height: 64),
                 xRadius: rounded ? 15 : 0, yRadius: rounded ? 15 : 0).fill()
    ivory.setStroke()
    let path = NSBezierPath()
    path.lineWidth = 3.5
    path.lineCapStyle = .round
    path.lineJoinStyle = .round
    path.move(to: NSPoint(x: 14, y: 46))
    path.curve(to: NSPoint(x: 32, y: 32), controlPoint1: NSPoint(x: 24, y: 46), controlPoint2: NSPoint(x: 25, y: 36))
    path.move(to: NSPoint(x: 14, y: 32))
    path.line(to: NSPoint(x: 43, y: 32))
    path.move(to: NSPoint(x: 14, y: 18))
    path.curve(to: NSPoint(x: 32, y: 32), controlPoint1: NSPoint(x: 24, y: 18), controlPoint2: NSPoint(x: 25, y: 28))
    path.stroke()

    dot.setFill()
    NSBezierPath(ovalIn: NSRect(x: 40.5, y: 26.5, width: 11, height: 11)).fill()
    NSGraphicsContext.restoreGraphicsState()
}

func label(_ value: String, rect: NSRect, size: CGFloat, bold: Bool, color: NSColor) {
    let paragraph = NSMutableParagraphStyle()
    paragraph.alignment = .right
    paragraph.baseWritingDirection = .rightToLeft
    let font = NSFont(name: bold ? "Arial-BoldMT" : "ArialMT", size: size) ?? NSFont.systemFont(ofSize: size)
    (value as NSString).draw(in: rect, withAttributes: [
        .font: font, .foregroundColor: color, .paragraphStyle: paragraph,
    ])
}

func renderPNG(width: Int, height: Int, draw: () -> Void) -> Data {
    let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: height,
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
        bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
    draw()
    NSGraphicsContext.restoreGraphicsState()
    return bitmap.representation(using: .png, properties: [:])!
}

func write(_ data: Data, to name: String) throws {
    try data.write(to: URL(fileURLWithPath: "public/brand/" + name), options: .atomic)
}

func appendLittleEndian<T: FixedWidthInteger>(_ value: T, to data: inout Data) {
    var encoded = value.littleEndian
    withUnsafeBytes(of: &encoded) { data.append(contentsOf: $0) }
}

let iconSizes = [16, 32]
let icons = iconSizes.map { size in
    renderPNG(width: size, height: size) { mark(0, 0, CGFloat(size)) }
}
var favicon = Data()
appendLittleEndian(UInt16(0), to: &favicon)
appendLittleEndian(UInt16(1), to: &favicon)
appendLittleEndian(UInt16(icons.count), to: &favicon)
var offset = 6 + 16 * icons.count
for (size, png) in zip(iconSizes, icons) {
    favicon.append(contentsOf: [UInt8(size), UInt8(size), 0, 0])
    appendLittleEndian(UInt16(1), to: &favicon)
    appendLittleEndian(UInt16(32), to: &favicon)
    appendLittleEndian(UInt32(png.count), to: &favicon)
    appendLittleEndian(UInt32(offset), to: &favicon)
    offset += png.count
}
for png in icons { favicon.append(png) }
try write(favicon, to: "favicon.ico")

try write(renderPNG(width: 180, height: 180) {
    mark(0, 0, 180, rounded: false)
}, to: "apple-touch-icon.png")

try write(renderPNG(width: 420, height: 100) {
    mark(328, 12, 76)
    label("יעדים קהילתיים", rect: NSRect(x: 4, y: 22, width: 306, height: 62), size: 40, bold: true, color: ink)
}, to: "wordmark.png")

try write(renderPNG(width: 1200, height: 630) {
    forest.setFill()
    NSBezierPath(rect: NSRect(x: 0, y: 0, width: 1200, height: 630)).fill()

    // Three contour lines echo the converging paths in the mark.
    color(0x476352).setStroke()
    for index in 0..<3 {
        let inset = CGFloat(index * 32)
        let ring = NSBezierPath(ovalIn: NSRect(x: -244 + inset, y: -168 + inset,
                                              width: 704 - inset * 2, height: 650 - inset * 2))
        ring.lineWidth = 2
        ring.stroke()
    }
    clay.setFill()
    NSBezierPath(rect: NSRect(x: 0, y: 0, width: 1200, height: 12)).fill()
    NSBezierPath(ovalIn: NSRect(x: 326, y: 126, width: 17, height: 17)).fill()

    mark(964, 389, 132)
    label("יעדים קהילתיים", rect: NSRect(x: 445, y: 210, width: 651, height: 119), size: 86, bold: true, color: ivory)
    label("מנסחים יחד. בוחרים יחד.", rect: NSRect(x: 445, y: 132, width: 651, height: 65), size: 40, bold: false, color: color(0xECD4BA))
}, to: "share.png")
