//! Generated from `packages/ui/src/graphite/themes.ts` by
//! `node packages/ui/scripts/write-themes.mts`. Do not edit: change the theme there and write
//! it again (`packages/ui/src/graphite/themes.test.ts` fails when the two drift).
//!
//! What the native window takes from the profile's theme: the opaque ground behind the page
//! and, on Windows, the title bar and its text. A theme with no arm here does not compile.

use ghost_core::onboarding::ThemePreference;

/// A theme's `--g-window` and `--g-fg-2` in one appearance, as red, green and blue.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NativeColors {
    pub window: [u8; 3],
    pub text: [u8; 3],
}

/// The colours of `theme` in the dark or the light appearance.
pub const fn native_colors(theme: ThemePreference, dark: bool) -> NativeColors {
    match (theme, dark) {
        (ThemePreference::Aura, true) => NativeColors {
            window: [14, 13, 12],
            text: [173, 170, 166],
        },
        (ThemePreference::Aura, false) => NativeColors {
            window: [245, 244, 241],
            text: [81, 80, 76],
        },
        (ThemePreference::Void, true) => NativeColors {
            window: [0, 0, 0],
            text: [178, 178, 178],
        },
        (ThemePreference::Void, false) => NativeColors {
            window: [242, 242, 242],
            text: [74, 74, 74],
        },
        (ThemePreference::Bone, true) => NativeColors {
            window: [16, 14, 10],
            text: [179, 170, 154],
        },
        (ThemePreference::Bone, false) => NativeColors {
            window: [236, 229, 214],
            text: [86, 78, 65],
        },
        (ThemePreference::Obsidian, true) => NativeColors {
            window: [10, 12, 17],
            text: [166, 174, 189],
        },
        (ThemePreference::Obsidian, false) => NativeColors {
            window: [237, 240, 245],
            text: [71, 80, 99],
        },
        (ThemePreference::Moss, true) => NativeColors {
            window: [10, 13, 10],
            text: [167, 176, 162],
        },
        (ThemePreference::Moss, false) => NativeColors {
            window: [237, 240, 232],
            text: [70, 80, 67],
        },
        (ThemePreference::Orchid, true) => NativeColors {
            window: [13, 10, 16],
            text: [176, 167, 186],
        },
        (ThemePreference::Orchid, false) => NativeColors {
            window: [241, 237, 245],
            text: [81, 71, 92],
        },
        (ThemePreference::Gruvbox, true) => NativeColors {
            window: [29, 32, 33],
            text: [213, 196, 161],
        },
        (ThemePreference::Gruvbox, false) => NativeColors {
            window: [242, 229, 188],
            text: [80, 73, 69],
        },
        (ThemePreference::Claude, true) => NativeColors {
            window: [18, 17, 16],
            text: [201, 195, 182],
        },
        (ThemePreference::Claude, false) => NativeColors {
            window: [238, 235, 228],
            text: [87, 82, 74],
        },
        (ThemePreference::Codex, true) => NativeColors {
            window: [11, 13, 16],
            text: [180, 189, 200],
        },
        (ThemePreference::Codex, false) => NativeColors {
            window: [237, 240, 244],
            text: [75, 85, 99],
        },
        (ThemePreference::Grok, true) => NativeColors {
            window: [21, 21, 20],
            text: [189, 189, 189],
        },
        (ThemePreference::Grok, false) => NativeColors {
            window: [242, 242, 242],
            text: [77, 77, 77],
        },
        (ThemePreference::Pi, true) => NativeColors {
            window: [13, 14, 16],
            text: [196, 190, 179],
        },
        (ThemePreference::Pi, false) => NativeColors {
            window: [239, 236, 229],
            text: [87, 82, 74],
        },
        (ThemePreference::Antigravity, true) => NativeColors {
            window: [10, 9, 18],
            text: [195, 190, 224],
        },
        (ThemePreference::Antigravity, false) => NativeColors {
            window: [239, 237, 250],
            text: [81, 76, 112],
        },
        (ThemePreference::Cursor, true) => NativeColors {
            window: [8, 8, 12],
            text: [191, 189, 208],
        },
        (ThemePreference::Cursor, false) => NativeColors {
            window: [238, 238, 244],
            text: [80, 80, 95],
        },
        (ThemePreference::Opencode, true) => NativeColors {
            window: [5, 11, 8],
            text: [178, 205, 187],
        },
        (ThemePreference::Opencode, false) => NativeColors {
            window: [236, 244, 239],
            text: [71, 90, 79],
        },
        (ThemePreference::OhMyPi, true) => NativeColors {
            window: [13, 5, 11],
            text: [216, 183, 202],
        },
        (ThemePreference::OhMyPi, false) => NativeColors {
            window: [248, 238, 243],
            text: [94, 69, 84],
        },
        (ThemePreference::Hermes, true) => NativeColors {
            window: [14, 11, 7],
            text: [210, 198, 169],
        },
        (ThemePreference::Hermes, false) => NativeColors {
            window: [243, 238, 226],
            text: [91, 82, 64],
        },
    }
}
