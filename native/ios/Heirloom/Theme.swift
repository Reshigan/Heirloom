import SwiftUI
import UIKit

/// The Deep (ART_DIRECTION.md): one ground, one text colour, one accent.
enum Deep {
    static let ground = Color(red: 0x07 / 255, green: 0x0D / 255, blue: 0x14 / 255)
    static let bone = Color(red: 0xF2 / 255, green: 0xE6 / 255, blue: 0xD0 / 255)
    static let boneDim = bone.opacity(0.72)
    static let rule = bone.opacity(0.11)
    static let warm = Color(red: 0xE0 / 255, green: 0xA0 / 255, blue: 0x62 / 255)

    // The brand faces ship in the app (Heirloom/Fonts, SIL OFL). Sizes scale
    // with the reader's text-size setting.
    static func display(_ size: CGFloat) -> Font { .custom("Fraunces", size: size) }
    static func body(_ size: CGFloat = 18) -> Font { .custom("SourceSerif4-Regular", size: size) }
    static func italic(_ size: CGFloat = 18) -> Font { .custom("SourceSerif4-It", size: size) }
    static let label = Font.custom("JetBrainsMono-Regular", size: 12)
    /// Button words: larger than a caption, because they are what gets read and tapped.
    static let action = Font.custom("JetBrainsMono-Regular", size: 15)

    /// Says a message aloud for VoiceOver (errors and warnings that appear on their own).
    static func announce(_ message: String?) {
        if let message { AccessibilityNotification.Announcement(message).post() }
    }

    /// rise: how content enters. Ease-out, 420 ms.
    static let rise = Animation.timingCurve(0.16, 1, 0.3, 1, duration: 0.42)
    /// swap: one state replacing another in place.
    static let swap = Animation.easeInOut(duration: 0.24)

    /// "this phone" is wrong on an iPad.
    static let device = UIDevice.current.userInterfaceIdiom == .pad ? "this device" : "this phone"
    static let Device = UIDevice.current.userInterfaceIdiom == .pad ? "This device" : "This phone"

    // Debug builds run by the UI tests (they set HEIRLOOM_API). Never true in release.
    #if DEBUG
    static let underTest = ProcessInfo.processInfo.environment["HEIRLOOM_API"] != nil
    #else
    static let underTest = false
    #endif

    static func haptic(_ style: UIImpactFeedbackGenerator.FeedbackStyle) {
        UIImpactFeedbackGenerator(style: style).impactOccurred()
    }
}

/// Content enters by fading in while moving up 12 points; items in a group
/// follow each other 70 ms apart. With Reduce Motion on, it only fades.
private struct Rise: ViewModifier {
    let order: Int
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var shown = false
    func body(content: Content) -> some View {
        content
            .opacity(shown ? 1 : 0)
            .offset(y: shown || still ? 0 : 12)
            .onAppear { withAnimation(Deep.rise.delay(still ? 0 : 0.07 * Double(order))) { shown = true } }
    }
}

/// The three steps, numbered in mono. Shown where there is nothing yet.
struct HowItWorks: View {
    private let lines = ["Ask one question.", "They tap the link and talk.", "Their voice is kept for your family, encrypted."]
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(Array(lines.enumerated()), id: \.offset) { i, line in
                HStack(alignment: .firstTextBaseline, spacing: 14) {
                    Text("\(i + 1)").font(Deep.label).foregroundStyle(Deep.warm).accessibilityHidden(true)
                    Text(line).font(Deep.body(18)).foregroundStyle(Deep.boneDim)
                }
                .rise(i + 1)
            }
        }
    }
}

/// The main action: a warm hairline box, full width, at least 52 high.
/// Filled is for the one moment that matters most: hearing a voice.
struct PrimaryButton: ButtonStyle {
    var filled = false
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        let solid = filled && enabled
        configuration.label
            .font(Deep.action)
            .tracking(1.6)
            .textCase(.uppercase)
            // Disabled stays readable: dim bone on a dim outline, never a faded label.
            .foregroundStyle(solid ? Deep.ground : enabled ? Deep.warm : Deep.bone.opacity(0.62))
            .frame(maxWidth: .infinity, minHeight: filled ? 60 : 52)
            .overlay(Rectangle().stroke(enabled ? Deep.warm.opacity(0.7) : Deep.bone.opacity(0.25), lineWidth: 1))
            .background(solid ? Deep.warm.opacity(configuration.isPressed ? 0.8 : 1)
                : configuration.isPressed ? Deep.warm.opacity(0.12) : .clear)
            .contentShape(Rectangle())
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

struct QuietButton: ButtonStyle {
    var color: Color = Deep.bone
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Deep.action)
            .tracking(1.4)
            .textCase(.uppercase)
            .foregroundStyle(color.opacity(configuration.isPressed ? 0.5 : 1))
            .frame(minHeight: 48)
            .contentShape(Rectangle())
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

/// The way back, in the page's own type: the system bar and its glass are hidden.
struct BackButton: View {
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        Button("Back") { dismiss() }.buttonStyle(QuietButton(color: Deep.boneDim))
            .frame(minWidth: 48, alignment: .leading)
    }
}

// With the bar hidden the system drops swipe-back; this keeps it.
extension UINavigationController: @retroactive UIGestureRecognizerDelegate {
    override open func viewDidLoad() {
        super.viewDidLoad()
        interactivePopGestureRecognizer?.delegate = self
    }
    public func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        viewControllers.count > 1
    }
}

/// A field with its label above and a hairline beneath.
struct Field<Content: View>: View {
    let label: String
    @ViewBuilder let content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label).font(Deep.body(16)).foregroundStyle(Deep.boneDim)
            content
                .accessibilityLabel(label)
                .font(Deep.body(19))
                .foregroundStyle(Deep.bone)
                .tint(Deep.warm)
                .frame(minHeight: 44)
            Rectangle().fill(Deep.bone.opacity(0.4)).frame(height: 1)
        }
    }
}

/// Loading is a hairline, never a spinner.
struct ProgressHair: View {
    var body: some View {
        ProgressView().progressViewStyle(.linear).tint(Deep.warm).frame(height: 1)
            .accessibilityLabel("Loading")
    }
}

extension String {
    /// The server allows four sealed bytes per character of its limit, which a
    /// UTF-16 unit always fits; a grapheme (an emoji, a Tamil syllable) may not.
    func capped(_ units: Int) -> String {
        var s = self
        while s.utf16.count > units { s.removeLast() }
        return s
    }
}

extension View {
    /// A title VoiceOver can jump to.
    func heading() -> some View { accessibilityAddTraits(.isHeader) }

    func rise(_ order: Int = 0) -> some View { modifier(Rise(order: order)) }

    /// A pushed screen: no system bar, ground behind.
    func deepScreen() -> some View {
        background(Deep.ground.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
            // Solid ground behind the clock, so scrolled text is cut clean and never blurred.
            .overlay(alignment: .top) {
                Color.clear.frame(maxWidth: .infinity).frame(height: 0).background(Deep.ground, ignoresSafeAreaEdges: .top)
            }
            .scrollDismissesKeyboard(.interactively)
    }

    /// The page: ground behind, a reading column capped for tablets and unfolded phones.
    func deepPage() -> some View {
        frame(maxWidth: 600, alignment: .leading)
            .padding(.horizontal, 24)
            .frame(maxWidth: .infinity)
    }
}
