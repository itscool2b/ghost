import Foundation
import GhostTheme
import SwiftUI
import Testing

@Suite("RGBA")
struct RGBATests {
    @Test("parses the forms the tokens use")
    func parses() {
        #expect(RGBA(css: "#191817") == RGBA(hex: 0x191817))
        #expect(RGBA(css: "#fff") == RGBA(hex: 0xffffff))
        #expect(RGBA(css: "rgb(245 245 245 / 0.04)") == RGBA(hex: 0xf5f5f5, alpha: 0.04))
        #expect(RGBA(css: "rgb(0 0 0)") == RGBA(hex: 0))
        for bad in ["", "#12345", "#ggg", "rgb(1 2)", "rgb(256 0 0 / 1)", "rgb(1 2 3 / 2)", "red"] {
            #expect(RGBA(css: bad) == nil, "\(bad)")
        }
    }

    @Test("writes hex and keeps 8-bit values exact")
    func hex() {
        #expect(RGBA(hex: 0x0a0b0c).hex == "#0a0b0c")
        #expect(RGBA(hex: 0xf5f1e8, alpha: 0.5).description == "#f5f1e8 / 0.5")
        #expect(RGBA(r: 0.5, g: 0.5, b: 0.5).quantized == RGBA(hex: 0x808080))
    }

    @Test("mixes as CSS color-mix in sRGB and composites source over")
    func mixing() {
        // An ink mixed 16% into a pane, as CSS color-mix does it.
        let paper = RGBA(hex: 0xf5f1e8).mixed(0.16, into: RGBA(hex: 0x21201d)).quantized
        #expect(paper == RGBA(hex: 0x43413d))
        let half = RGBA(hex: 0xffffff, alpha: 0.5).over(RGBA(hex: 0x000000)).quantized
        #expect(half == RGBA(hex: 0x808080))
        #expect(RGBA(hex: 0x123456).over(RGBA(hex: 0xffffff)) == RGBA(hex: 0x123456))
    }

    @Test("measures WCAG contrast")
    func contrast() {
        #expect(abs(RGBA(hex: 0).contrast(with: RGBA(hex: 0xffffff)) - 21) < 1e-9)
        #expect(RGBA(hex: 0x777777).contrast(with: RGBA(hex: 0x777777)) == 1)
        #expect(abs(RGBA(hex: 0xffffff).luminance - 1) < 1e-12)
    }

    @Test("bridges to SwiftUI")
    func color() {
        let resolved = Color(RGBA(hex: 0xff8000, alpha: 0.25)).resolve(in: EnvironmentValues())
        #expect(abs(Double(resolved.opacity) - 0.25) < 1e-6)
    }
}

@Suite("Themes")
struct ThemeTests {
    @Test("lists the desktop's themes: Ghost, its colorways, the classics, then the agents'")
    func order() {
        #expect(ThemeID.allCases.map(\.rawValue) == [
            "aura", "void", "bone", "obsidian", "moss", "orchid", "gruvbox",
            "claude", "codex", "grok", "pi", "antigravity", "cursor", "opencode", "oh_my_pi", "hermes",
        ])
        #expect(ThemeID.aura.name == "Ghost")
        #expect(ThemeID.aura.agent == nil)
        // A colorway is Ghost's own: it has a name and no agent.
        #expect(ThemeID.obsidian.name == "Obsidian")
        #expect(ThemeID.obsidian.agent == nil)
        #expect(ThemeID.void.name == "Void")
        // A classic shows Ghost's wing too.
        #expect(ThemeID.gruvbox.name == "Gruvbox")
        #expect(ThemeID.gruvbox.agent == nil)
        #expect(ThemeID.ohMyPi.name == "oh-my-pi")
        #expect(ThemeID.ohMyPi.agent == "oh-my-pi")
        #expect(ThemeID.default == .aura)
    }

    @Test("reads any string, falling back to Ghost")
    func lenient() {
        #expect(ThemeID(lenient: "codex") == .codex)
        #expect(ThemeID(lenient: " Hermes ") == .hermes)
        #expect(ThemeID(lenient: "oh-my-pi") == .ohMyPi)
        #expect(ThemeID(lenient: "OH_MY_PI") == .ohMyPi)
        #expect(ThemeID(lenient: "Grok Build") == .grok)
        #expect(ThemeID(lenient: "Ghost") == .aura)
        #expect(ThemeID(lenient: "bone") == .bone)
        #expect(ThemeID(lenient: "Orchid") == .orchid)
        #expect(ThemeID(lenient: "Gruvbox") == .gruvbox)
        #expect(ThemeID(lenient: "solarized") == .aura)
        #expect(ThemeID(lenient: "") == .aura)
        #expect(Appearance(lenient: "Dark") == .dark)
        #expect(Appearance(lenient: "dim") == .system)
    }

    @Test("decodes a look leniently and encodes the desktop's ids")
    func codable() throws {
        struct Look: Codable, Equatable {
            let theme: ThemeID
            let appearance: Appearance
        }
        let decoded = try JSONDecoder().decode(
            [Look].self, from: Data(#"[{"theme":"oh_my_pi","appearance":"light"},{"theme":7,"appearance":"x"}]"#.utf8)
        )
        #expect(decoded == [Look(theme: .ohMyPi, appearance: .light), Look(theme: .aura, appearance: .system)])
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        let encoded = try encoder.encode(Look(theme: .ohMyPi, appearance: .dark))
        #expect(String(decoding: encoded, as: UTF8.self) == #"{"appearance":"dark","theme":"oh_my_pi"}"#)
    }

    @Test("holds every theme in both appearances")
    func lookup() {
        #expect(Palettes.all.count == ThemeID.allCases.count * 2)
        for id in ThemeID.allCases {
            for dark in [true, false] {
                let palette = Palettes.palette(id, dark: dark)
                #expect(palette.theme == id)
                #expect(palette.isDark == dark)
                #expect(palette.ansi.count == 16)
            }
        }
        #expect(Palettes.palette(.codex, appearance: .system, systemIsDark: false).isDark == false)
        #expect(Palettes.palette(.codex, appearance: .dark, systemIsDark: false).isDark)
    }

    @Test("keeps the base palette's own values as Ghost and lays each theme over it")
    func values() {
        let auraDark = Palettes.palette(.aura, dark: true)
        #expect(auraDark.page == RGBA(hex: 0x131211))
        #expect(auraDark.pane == RGBA(hex: 0x131211))
        #expect(auraDark.raised == RGBA(hex: 0x1c1b19))
        #expect(auraDark.window == RGBA(hex: 0x0e0d0c))
        // A colorway keeps the button that acts in its ink and wears its colour small.
        let obsidianDark = Palettes.palette(.obsidian, dark: true)
        #expect(obsidianDark.page == RGBA(hex: 0x0f1218))
        #expect(obsidianDark.window == RGBA(hex: 0x0a0c11))
        #expect(obsidianDark.primary == RGBA(hex: 0xeef1f7))
        #expect(obsidianDark.accentTint == RGBA(hex: 0x8fb4ff, alpha: 0.12))
        let claudeDark = Palettes.palette(.claude, dark: true)
        #expect(claudeDark.page == RGBA(hex: 0x191817))
        #expect(claudeDark.pane == RGBA(hex: 0x21201d))
        #expect(claudeDark.raised == RGBA(hex: 0x2a2825))
        #expect(claudeDark.primary == RGBA(hex: 0xd97757))
        #expect(claudeDark.accentTint == RGBA(hex: 0xe3896b, alpha: 0.12))
        #expect(claudeDark.codeText == RGBA(hex: 0xdfdacf))
        // Status colours are Graphite's in every theme but a classic, which wears its own (Gruvbox's faded green, red and yellow).
        let gruvboxDark = Palettes.palette(.gruvbox, dark: true)
        #expect(gruvboxDark.page == RGBA(hex: 0x282828))
        #expect(gruvboxDark.green == RGBA(hex: 0xb8bb26))
        #expect(gruvboxDark.amber == RGBA(hex: 0xfabd2f))
        let gruvboxLight = Palettes.palette(.gruvbox, dark: false)
        #expect(gruvboxLight.page == RGBA(hex: 0xfbf1c7))
        #expect(gruvboxLight.red == RGBA(hex: 0x9d0006))
        for palette in Palettes.all where palette.theme != .gruvbox {
            let base = Palettes.palette(.aura, dark: palette.isDark)
            #expect(palette.green == base.green)
            #expect(palette.red == base.red)
            #expect(palette.amber == base.amber)
            #expect(palette.redTint == base.redTint)
        }
        // The brand plate is set once, in dark; light keeps Graphite's.
        #expect(Palettes.palette(.codex, dark: true).brandPlate == RGBA(hex: 0x20252c))
        #expect(Palettes.palette(.codex, dark: false).brandPlate == RGBA(hex: 0x232220))
    }

    @Test("sets the paper as the desktop's sent message")
    func paper() {
        for palette in Palettes.all {
            // A soft step of the ink over the pane, fainter on a light one, with the ink for the words.
            let share = palette.isDark ? 0.1 : 0.07
            #expect(palette.paper == palette.fg1.mixed(share, into: palette.pane).quantized)
            #expect(palette.onPaper == palette.fg1)
        }
    }

    @Test("keeps the ink ladder's strengths from tokens.css, cut from each theme's own ink")
    func ink() {
        let dark = Palettes.palette(.claude, dark: true)
        #expect([dark.inkCard, dark.inkControl, dark.inkSelected, dark.inkHover, dark.inkActive, dark.rim, dark.rimStrong]
            .map(\.a) == [0.04, 0.06, 0.08, 0.1, 0.16, 0.08, 0.14])
        // A theme's fills and hairlines are its own ink, not one grey for every theme.
        #expect(dark.inkCard.opacity(1) == RGBA(hex: 0xf5f1e8))
        let light = Palettes.palette(.claude, dark: false)
        #expect([light.inkCard, light.inkControl, light.inkSelected, light.inkHover, light.inkActive, light.rim, light.rimStrong]
            .map(\.a) == [0.035, 0.05, 0.06, 0.08, 0.12, 0.08, 0.14])
        #expect(light.inkCard.opacity(1) == RGBA(hex: 0x1f1d1a))
        // A colorway with a colour cuts them from an ink of that colour, stronger than its text's.
        #expect(Palettes.palette(.obsidian, dark: true).inkCard == RGBA(hex: 0xbccdf5, alpha: 0.04))
        #expect(Palettes.palette(.obsidian, dark: true).fg1 == RGBA(hex: 0xeef1f7))
    }
}
