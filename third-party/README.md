# Third-party notices

These files preserve third-party terms. They do not select, grant or change a license for Ghost,
whose own license is the [MIT License](../LICENSE) at the repository root.

`catalogue.json` contains the locked production dependency closure of the desktop and website,
source archive links and SHA-256 hashes. `texts.json` preserves the original license texts. The desktop set covers Windows
x64/ARM64 and macOS x64/ARM64. The website set contains only its frontend production dependencies.
The three bundled Fontsource packages retain their full OFL text and copyright notices. OGL's full
Unlicense section comes from its installed README. This is a conservative manifest-based inventory;
tree shaking and native linking can remove components from a particular binary.

Rust traversal follows normal dependency edges and excludes build-only dependencies, test
dependencies and procedural macro executables. Playwright, Biome, Sharp, Cargo build helpers and
the test-only Codex schema are not added to runtime notices. The schema instead has its own pinned
upstream `LICENSE` and `NOTICE` beside the fixture.

Dictation's speech engine, transcribe.cpp, vendors ggml, miniz and Silero VAD's segmentation code;
each gets its own record from the text in the locked `transcribe-cpp-sys` archive. The speech models
the desktop bundles as resources are listed in `models.json`, and
`apps/desktop/scripts/dictation-models.mjs` pins them. They are model weights, not code. Each
record keeps the model's license, its converter's NOTICE and an attribution, from texts preserved
in `upstream/`. The generator fails when the pinned models and that list disagree.

Reading aloud bundles Gradium's Phonon 31M voice model and the English voices of Gradium's
catalogue (Apache-2.0), pinned in the same script and listed in the same `models.json`. One record
answers for the model's weights, configuration, tokenizer and own voice, and one for every voice
file, since they share a license and a source. Its runtime, the `ptts` crate and its `xn` tensor
library (MIT OR Apache-2.0), is in the Rust dependency closure like any other crate.

The desktop also bundles one prebuilt program that is not built from this repository: the scrcpy
server (Genymobile, Apache-2.0), which Ghost puts on a person's Android device to show its screen
and take input in the Device pane. `scrcpy.json` pins its release and the SHA-256 the release
publishes, `crates/ghost-devices` refuses any other bytes, and its LICENSE is preserved in
`upstream/`. The generator fails when the bundled file and that pin disagree. Android's own tools
(adb, the emulator, a system image) are not bundled: Ghost fetches them from Google on the person's
own computer, after the person has read and accepted Google's SDK licence in the pane. AXe, which
drives iPhone simulators on a Mac, is not bundled either: Ghost fetches one pinned MIT release from
its own GitHub release page on an iPhone's first start, checked by size and SHA-256 (`axe.md`).
Godot, which runs the games of the Game pane, is not bundled either: Ghost fetches one pinned MIT
release from Godot's own GitHub release page when the person presses Get Godot, checked by size
and SHA-512 (`godot.md`).

The iPhone app (`apps/ios`) bundles three more things this repository does not build from its own
code, pinned in `ios.json`. The first is the Geist and Geist Mono variable fonts from vercel/geist-font's
v1.9.2 release (OFL-1.1). The record gives the release archive's address, size and SHA-256, then
each file taken from it with its size and SHA-256. The OFL text is preserved in `upstream/` and
ships beside the fonts as `Fonts/OFL.txt`. The second is Source Serif 4 (OFL-1.1), the face the
app's few statements are set in: the latin cut of the lockfile's `@fontsource-variable/source-serif-4`
5.3.2, the same file the desktop and the website load, decoded from WOFF2 to a TrueType file with
fontTools (no new timestamp, so the conversion gives the same bytes again). The record gives the
source file's SHA-256 and the result's; its OFL text, with the Source Serif 4 authors' copyright
line, is preserved in `upstream/` and ships as `Fonts/OFL-SourceSerif4.txt`. The third is highlight.js 11.12.0 (BSD-3-Clause),
the lockfile's copy that the desktop already lists, bundled for JavaScriptCore by
`apps/ios/scripts/write-highlighter.mjs`. Its `--check` fails when the bundle drifts, and the
bundle's header carries the license. The generator does not read `ios.json` yet. An `ios`
distribution that reads it, checking the font hashes as it checks the scrcpy server, is still to
come.

An npm package whose package.json names no license gets the license its own license file states,
reviewed into `NPM_LICENSES` (khroma, MIT); any other stops the refresh. `NPM_EXCLUDED` lists packages
a dependency names that Ghost does not ship, with why and what keeps them out: elkjs (EPL-2.0 or
GPL-3.0), which Mermaid imports only for its optional ELK layout, is replaced by a stub through the
desktop's Vite alias, and the generator fails if that alias goes.

Some published Rust archives omit their license files. `overrides.json` identifies the exact
`.cargo_vcs_info.json` revision and the authoritative upstream source used for each replacement.
`upstream/` preserves those texts with hashes. The standard MPL-2.0 text for selectors is identical
to the text in the locked cssparser archive; selectors' own source header names MPL-2.0. Source
archive links in the notices identify the corresponding unmodified MPL-covered source.

## Reproduce

Install dependencies from the lockfiles first. Refreshing reads installed npm packages and Cargo's
registry sources. Cargo metadata is offline and does not compile or run the application. No vendor
configuration or credentials are read, and the generator performs no network fetches.

```sh
node .github/scripts/third-party-notices.mjs --write
node .github/scripts/third-party-notices.mjs
node --test .github/scripts/third-party-notices.test.mjs
```

Review changed dependencies and original texts before committing a refresh. An absent license or
changed upstream revision fails closed. Both Vite builds verify the recorded lockfile/manifest
hashes and emit `third-party-notices.txt` alongside their frontend assets; the desktop's also emits
a script-free `third-party-notices/index.html` that follows the system's appearance. No dependency
resolution or download runs from the Vite hook.

The website footer links to `/third-party-notices`, a page in the site's own frame that is
prerendered with the text from `virtual:third-party-notices` (`apps/web/app/pages/notices.tsx`).
The desktop app shows the same text from Settings, About, Third-party notices. It loads
`virtual:third-party-notices` as a lazy script chunk because the desktop CSP allows no same-origin
fetches.

## Remaining release qualification

- The frontend builds emit and link the notices, but the final desktop installers and deployed
  website outputs have not yet been inspected with this checkpoint.
- Verify WebView2Loader's Microsoft SDK redistribution terms and exact bundled loader version.
  The Rust `webview2-com` wrapper's MIT text does not substitute for those terms. The independently
  downloaded WebView2 runtime/bootstrapper also needs its installer review.
- Inspect actual Windows and macOS release artifacts for other bundled native SDK files, linked
  libraries, installer components and system-vs-bundled crypto. This inventory is not a completed
  binary-level compliance certification. In particular, a custom OpenSSL override on any platform
  needs its own matched notice: no OpenSSL is vendored into the product.
- Keep unmodified third-party source archives available at the listed source locations when
  distributing MPL-covered binaries. Modified dependencies would require a new source review.

These gaps do not authorize signing or an unreviewed release.
