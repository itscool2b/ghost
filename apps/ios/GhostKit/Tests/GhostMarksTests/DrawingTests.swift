import CoreGraphics
@testable import GhostMarks
import SwiftUI
import Testing

@Suite("Drawings")
struct DrawingTests {
    @Test("every drawing's lines read as paths and stay in its box")
    func lines() throws {
        for drawing in GhostDrawing.allCases {
            let box = drawing.viewBox
            #expect(box.width > 0 && box.height > 0, "\(drawing)")
            #expect(!drawing.lines.isEmpty, "\(drawing)")
            for line in drawing.lines {
                let bounds = try SVGPathParser.path(line.path).boundingRect
                #expect(bounds.width > 0 || bounds.height > 0, "\(drawing)")
                // The wobble moves a line about a unit at most: it never leaves the frame by more.
                #expect(bounds.minX >= -2 && bounds.minY >= -2, "\(drawing): \(bounds)")
                #expect(bounds.maxX <= box.width + 2 && bounds.maxY <= box.height + 2, "\(drawing): \(bounds)")
            }
        }
    }

    @Test("colour in a drawing is one small spot")
    func spots() {
        for drawing in GhostDrawing.allCases {
            #expect(drawing.spots.count <= 1, "\(drawing)")
            for spot in drawing.spots {
                #expect(spot.radius > 0 && spot.radius <= 4, "\(drawing)")
                #expect(spot.x > 0 && spot.x < drawing.viewBox.width && spot.y > 0 && spot.y < drawing.viewBox.height)
            }
        }
        #expect(GhostDrawing.lineWidth == 1.5)
    }

    @Test("draws at a size without failing")
    @MainActor
    func renders() throws {
        for drawing in GhostDrawing.allCases {
            let renderer = ImageRenderer(content: HandDrawing(drawing).frame(width: 120, height: 72))
            renderer.scale = 2
            let image = try #require(renderer.cgImage, "\(drawing)")
            #expect(image.width == 240 && image.height == 144, "\(drawing)")
        }
    }
}
