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
    /// Only for the recovery code, where every character must be told apart.
    static func code(_ size: CGFloat) -> Font { .custom("JetBrainsMono-Regular", size: size) }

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

    static func dropKeyboard() {
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    }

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

/// The three steps, numbered. Shown where there is nothing yet.
struct HowItWorks: View {
    private let lines = ["Ask one question.", "They tap the link and talk.", "Their voice is kept for your family, encrypted."]
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(Array(lines.enumerated()), id: \.offset) { i, line in
                HStack(alignment: .firstTextBaseline, spacing: 14) {
                    Text("\(i + 1)").font(Deep.body()).foregroundStyle(Deep.warm).accessibilityHidden(true)
                    Text(line).font(Deep.body(18)).foregroundStyle(Deep.boneDim)
                }
                .rise(i + 1)
            }
        }
    }
}

/// A step to take: full width, at least 60 high. Filled is for the one thing a
/// screen is about.
struct BigButton: ButtonStyle {
    var filled = false
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        let solid = filled && enabled
        configuration.label
            .font(Deep.body(20)).multilineTextAlignment(.center)
            // Disabled stays readable: dim bone on a dim outline, never a faded label.
            .foregroundStyle(solid ? Deep.ground : Deep.bone.opacity(enabled ? 1 : 0.62))
            .padding(.horizontal, 20).padding(.vertical, 12)
            .frame(maxWidth: .infinity, minHeight: 60)
            .background(solid ? Deep.warm.opacity(configuration.isPressed ? 0.8 : 1) : configuration.isPressed ? Deep.bone.opacity(0.1) : .clear)
            .overlay(Rectangle().strokeBorder(solid ? .clear : Deep.bone.opacity(enabled ? 1 : 0.3), lineWidth: 2))
            .contentShape(Rectangle())
            .scaleEffect(configuration.isPressed ? 0.98 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

/// A smaller step, as underlined words with the same room for a thumb.
struct QuietButton: ButtonStyle {
    var color: Color = Deep.bone
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Deep.body()).underline().multilineTextAlignment(.leading)
            .foregroundStyle(color.opacity(configuration.isPressed ? 0.5 : 1))
            .frame(minHeight: 60)
            .contentShape(Rectangle())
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

/// A field with its label above and a plain box around it.
struct Field<Content: View>: View {
    let label: String
    @ViewBuilder let content: Content
    @FocusState private var focused: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(label).font(Deep.body()).foregroundStyle(Deep.boneDim).accessibilityHidden(true)
            content
                .accessibilityLabel(label)
                .font(Deep.body(19))
                .foregroundStyle(Deep.bone)
                .tint(Deep.warm)
                .focused($focused)
                .padding(.horizontal, 14).padding(.vertical, 12)
                .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
                .overlay(Rectangle().strokeBorder(focused ? Deep.warm : Deep.boneDim, lineWidth: 2))
                .contentShape(Rectangle())
                .onTapGesture { focused = true }
        }
    }
}

/// A hairline between one matter and the next.
struct Divide: View {
    var body: some View { Rectangle().fill(Deep.rule).frame(height: 1).padding(.vertical, 12) }
}

/// Loading is a hairline, never a spinner.
struct ProgressHair: View {
    var body: some View {
        ProgressView().progressViewStyle(.linear).tint(Deep.warm).frame(height: 1)
            .accessibilityLabel("Loading")
    }
}

extension String {
    /// A name in a right-to-left script, fenced off so that the English around
    /// it (a comma, "answered") keeps its place. Other names are left as they are.
    var fenced: String {
        let rtl = unicodeScalars.contains { (0x0590...0x08FF).contains($0.value) || (0xFB1D...0xFEFC).contains($0.value) }
        return rtl ? "\u{2068}\(self)\u{2069}" : self
    }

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
