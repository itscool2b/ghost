import GhostTheme
import GhostWire
import SwiftUI

/// The app's one screen tree: the welcome until a computer is paired, then the tabs; the pairing
/// sheet over either whenever a link arrives.
struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.colorScheme) private var systemScheme
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        @Bindable var model = model
        let style = GhostStyle.of(model.look, systemDark: systemScheme == .dark)
        Group {
            if model.computers.isEmpty {
                WelcomeView()
            } else {
                RootTabs()
            }
        }
        .modifier(LockGate())
        .ghostLook(style)
        // What acts is ink, as on the desktop (the button that acts, a switch that is on, the tab
        // in view); a colorway's colour stays small: a needs-you dot, a link, a choice made.
        .tint(style.primary)
        .preferredColorScheme(model.settings.appearance == nil && model.look.appearance == "system" ? nil : style.scheme)
        .animation(.smooth(duration: 0.35), value: style)
        .fullScreenCover(isPresented: $model.scanning) {
            ScannerView().ghostLook(style)
        }
        .sheet(item: $model.proposed, onDismiss: { model.cancelPairing() }) { link in
            PairSheet(link: link)
                .ghostLook(style)
                // At the accessibility sizes half a screen holds little more than the question's
                // title, so the sheet opens whole.
                .presentationDetents(typeSize.isAccessibilitySize ? [.large] : [.medium, .large])
                .presentationBackground(style.raised)
                .interactiveDismissDisabled(model.pairing != nil && model.pairing?.isPaired == false)
        }
        .alert(
            "Not a Ghost code",
            isPresented: Binding(get: { model.notice != nil }, set: { if !$0 { model.notice = nil } })
        ) {
            Button("OK", role: .cancel) { model.notice = nil }
        } message: {
            Text(model.notice ?? "")
        }
    }
}
