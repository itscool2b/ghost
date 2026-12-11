import GhostMarks
import SwiftUI
import UIKit

/// The first screen, before any computer is paired: what the app is for, and the two ways to pair.
struct WelcomeView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.style) private var style
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var arrived = false

    var body: some View {
        VStack(spacing: 0) {
            Spacer()
            // The wing flies in once: this is setup, the one place it moves.
            GhostLogo()
                .fill(style.fg1)
                .aspectRatio(1044 / 440, contentMode: .fit)
                .frame(width: 148)
                .offset(x: arrived || reduceMotion ? 0 : -60, y: arrived || reduceMotion ? 0 : 24)
                .opacity(arrived ? 1 : 0)
                .accessibilityLabel("Ghost")
                .padding(.bottom, 36)
            Text("Ghost on your iPhone")
                .ghostFont(.statement)
                .foregroundStyle(style.fg1)
                .multilineTextAlignment(.center)
            Text("Follow and steer the agents on your computer.")
                .ghostFont(.prose)
                .foregroundStyle(style.fg2)
                .multilineTextAlignment(.center)
                .padding(.top, 8)
            Spacer()
            VStack(spacing: 12) {
                ProminentButton(title: "Scan pairing code", systemImage: "qrcode.viewfinder") {
                    model.scanning = true
                }
                HStack(spacing: 10) {
                    Text("Copied the link instead?")
                        .ghostFont(.meta)
                        .foregroundStyle(style.fg3)
                    PasteLinkButton()
                }
                .padding(.vertical, 4)
                if model.backend.mock != nil {
                    QuietButton(title: "Use the demo computer", systemImage: "desktopcomputer") {
                        Task { await model.pairDemo() }
                    }
                }
            }
            Text("On your computer: Ghost Settings, Remote access, Pair a device.")
                .ghostFont(.meta)
                .foregroundStyle(style.fg3)
                .multilineTextAlignment(.center)
                .padding(.top, 18)
        }
        .padding(.horizontal, 24)
        .padding(.bottom, 20)
        .frame(maxWidth: 520)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(style.window.ignoresSafeArea())
        .onAppear {
            withAnimation(.spring(response: 0.9, dampingFraction: 0.82).delay(0.1)) { arrived = true }
        }
    }
}

/// Pastes a pairing link from the clipboard without the system asking first: the person taps the
/// system's own paste control. It is quiet, ink on the raised layer, so the one filled button on
/// the screen stays the only one, and its label reads in every theme.
struct PasteLinkButton: View {
    @Environment(AppModel.self) private var model
    @Environment(\.style) private var style

    var body: some View {
        PasteControl(foreground: UIColor(style.fg1), background: UIColor(style.raised)) { text in
            model.propose(text, pasted: true)
        }
        // The control takes its colours as it is made, so a new look makes a new one.
        .id("\(style.theme) \(style.dark)")
        .fixedSize()
        .accessibilityHint("Pastes a pairing link you copied from Ghost on your computer")
    }
}

/// The system's paste control (`UIPasteControl`) in colours of Ghost's choosing. SwiftUI's
/// `PasteButton` takes only a tint, fills itself with it and picks its own label colour over it,
/// so a quiet tint could leave its label unread.
private struct PasteControl: UIViewRepresentable {
    let foreground: UIColor
    let background: UIColor
    let onPaste: (String) -> Void

    func makeCoordinator() -> Target { Target(onPaste: onPaste) }

    func makeUIView(context: Context) -> UIPasteControl {
        let configuration = UIPasteControl.Configuration()
        configuration.displayMode = .iconAndLabel
        configuration.cornerStyle = .capsule
        configuration.baseForegroundColor = foreground
        configuration.baseBackgroundColor = background
        let control = UIPasteControl(configuration: configuration)
        control.target = context.coordinator
        return control
    }

    func updateUIView(_ control: UIPasteControl, context: Context) {
        context.coordinator.onPaste = onPaste
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UIPasteControl, context: Context) -> CGSize? {
        let size = uiView.intrinsicContentSize
        return size.width > 0 && size.height > 0 ? size : nil
    }

    /// Takes what the control pastes: the first piece of text, a pairing link or not.
    final class Target: NSObject, UIPasteConfigurationSupporting {
        var pasteConfiguration: UIPasteConfiguration? = UIPasteConfiguration(
            typeIdentifiersForAcceptingClass: NSString.self)
        var onPaste: (String) -> Void

        init(onPaste: @escaping (String) -> Void) {
            self.onPaste = onPaste
            super.init()
        }

        func paste(itemProviders: [NSItemProvider]) {
            guard let provider = itemProviders.first(where: { $0.canLoadObject(ofClass: NSString.self) }) else { return }
            // The text arrives off the main thread, so the handler is held to no actor; the
            // person's paste then goes on on the main one.
            _ = provider.loadObject(ofClass: NSString.self) { @Sendable [weak self] object, _ in
                guard let text = object as? NSString else { return }
                let string = text as String
                Task { @MainActor in self?.onPaste(string) }
            }
        }
    }
}
