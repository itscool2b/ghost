public import CoreGraphics
public import GhostTheme
public import SwiftUI

/// A line of a drawing: its path in the drawing's own units, and how it is inked.
public struct DrawingLine: Sendable, Equatable {
    public enum Tone: Sendable, Equatable {
        /// The drawing's line: the theme's ink a step back from the words beside it.
        case plain
        /// What the eye should land on: the ink of the words.
        case ink
        /// What only fills the picture in: the plain line at 40%.
        case faded
    }

    public let tone: Tone
    /// A line not yet made (a link that is off), drawn in dashes.
    public let dashed: Bool
    /// Path data that `SVGPathParser` reads.
    public let path: String

    public init(tone: Tone, dashed: Bool, path: String) {
        self.tone = tone
        self.dashed = dashed
        self.path = path
    }
}

/// A drawing's spot: a small solid circle, the drawing's one colour.
public struct DrawingSpot: Sendable, Equatable {
    public let x: CGFloat
    public let y: CGFloat
    public let radius: CGFloat
    /// Lit: it says something is connected, in green.
    public let live: Bool

    public init(x: CGFloat, y: CGFloat, radius: CGFloat, live: Bool) {
        self.x = x
        self.y = y
        self.radius = radius
        self.live = live
    }
}

/// One of the desktop's drawings in its hand-drawn line (Drawings.tsx, through
/// `write-drawings.mts`): the theme's ink a step back from the words, the part to look at in the
/// words' ink, and one spot in the theme's accent. It stands still, as the desktop's do at rest,
/// and is hidden from VoiceOver: the words beside it say what it shows.
public struct HandDrawing: View {
    @Environment(\.ghostPalette) private var palette
    private let drawing: GhostDrawing

    public init(_ drawing: GhostDrawing) {
        self.drawing = drawing
    }

    public var body: some View {
        let box = drawing.viewBox
        let lines = drawing.lines.compactMap { line in
            (try? SVGPathParser.path(line.path)).map { (line, $0) }
        }
        let spots = drawing.spots
        let ink = Color(palette.fg1)
        let plain = Color(palette.fg3)
        let accent = Color(palette.accent)
        let green = Color(palette.green)
        Canvas { context, size in
            let k = min(size.width / box.width, size.height / box.height)
            let place = CGAffineTransform(
                a: k, b: 0, c: 0, d: k,
                tx: (size.width - box.width * k) / 2, ty: (size.height - box.height * k) / 2)
            for (line, path) in lines {
                let color: Color =
                    switch line.tone {
                    case .plain: plain
                    case .ink: ink
                    case .faded: plain.opacity(0.4)
                    }
                let style = StrokeStyle(
                    lineWidth: GhostDrawing.lineWidth * k, lineCap: .round, lineJoin: .round,
                    dash: line.dashed ? [2 * k, 5 * k] : [])
                context.stroke(path.applying(place), with: .color(color), style: style)
            }
            for spot in spots {
                let rect = CGRect(
                    x: spot.x - spot.radius, y: spot.y - spot.radius,
                    width: spot.radius * 2, height: spot.radius * 2)
                context.fill(Path(ellipseIn: rect.applying(place)), with: .color(spot.live ? green : accent))
            }
        }
        .aspectRatio(box.width / box.height, contentMode: .fit)
        .accessibilityHidden(true)
    }
}
