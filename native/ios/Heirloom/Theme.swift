import SwiftUI
import UIKit

/// The Deep (ART_DIRECTION.md): one ground, one text colour, one accent.
enum Deep {
    static let ground = Color(red: 0x07 / 255, green: 0x0D / 255, blue: 0x14 / 255)
    static let bone = Color(red: 0xF2 / 255, green: 0xE6 / 255, blue: 0xD0 / 255)
    /// The one secondary text colour. Solid, so it reads the same over water (11.6:1 on ground).
    static let boneDim = Color(red: 0xCC / 255, green: 0xC3 / 255, blue: 0xB2 / 255)
    /// The book's paper. Ink on it is `ground`.
    static let paper = Color(red: 0xF4 / 255, green: 0xEC / 255, blue: 0xDC / 255)
    /// The line between rows: the same value on Android (Hairline).
    static let rule = bone.opacity(0.22)
    /// The ten natural dyes of cloudflare/frontend/src/loom/dye.ts, as they are on the dark ground.
    static let dyes: [UInt32] = [0xd94f38, 0x8a5578, 0xc46a7a, 0xd4a32f, 0xc9941f, 0x7d5635, 0x6d8a56, 0x4f8a8a, 0x46679c, 0x56707a]
    /// Which dye is a person's: the web's dyeForId over the name as the people list keys it,
    /// so one person is one colour on the web and on both phones.
    static func dyeIndex(_ name: String) -> Int {
        var h: Int32 = 0
        for u in Remembered.key(name).utf16 { h = h &* 31 &+ Int32(u) }
        return Int(h.magnitude % 10)
    }
    /// The 3-point thread beside a person. The only place a dye shows.
    static func dye(_ name: String) -> Color {
        let v = dyes[dyeIndex(name)]
        return Color(red: Double(v >> 16) / 255, green: Double(v >> 8 & 255) / 255, blue: Double(v & 255) / 255)
    }
    /// Amber: a voice (the dot, the rings already heard) and the one filled button. Never text.
    static let warm = Color(red: 0xE0 / 255, green: 0xA0 / 255, blue: 0x62 / 255)

    // The brand faces ship in the app (Heirloom/Fonts, SIL OFL). Sizes scale
    // with the reader's text-size setting.
    static func display(_ size: CGFloat) -> Font { .custom("Fraunces", size: size) }
    static func body(_ size: CGFloat = 18) -> Font { .custom("SourceSerif4-Regular", size: size) }
    static func italic(_ size: CGFloat = 18) -> Font { .custom("SourceSerif4-It", size: size) }
    /// Weight 600, for the label of a button.
    static func strong(_ size: CGFloat = 20) -> Font { .custom("SourceSerif4-Semibold", size: size) }
    /// Only for the recovery code, where every character must be told apart.
    static func code(_ size: CGFloat) -> Font { .custom("JetBrainsMono-Regular", size: size) }

    /// Says a message aloud for VoiceOver (errors and warnings that appear on their own).
    static func announce(_ message: String?) {
        guard let message else { return }
        // High, so a field taking focus at the same moment does not cut it off.
        var said = AttributedString(message)
        said.accessibilitySpeechAnnouncementPriority = .high
        AccessibilityNotification.Announcement(said).post()
    }

    /// rise: how content enters. The house curve, 360 ms.
    static let rise = Animation.timingCurve(0.16, 1, 0.3, 1, duration: 0.36)

    /// Text with links in it: the links are bone and underlined, like every other small step.
    static func linked(_ markdown: String) -> AttributedString {
        var s = (try? AttributedString(markdown: markdown)) ?? AttributedString(markdown)
        for run in s.runs where run.link != nil {
            s[run.range].underlineStyle = .single
            s[run.range].foregroundColor = bone
        }
        return s
    }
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

/// Content enters by fading in while moving up 12 points, all of it at once.
/// With Reduce Motion on, it only fades.
private struct Rise: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var shown = false
    func body(content: Content) -> some View {
        content
            .opacity(shown ? 1 : 0)
            .offset(y: shown || still ? 0 : 12)
            .onAppear { withAnimation(Deep.rise) { shown = true } }
    }
}

/// A step to take: full width, at least 60 high. Filled is for the one thing a
/// screen is about, and it is always amber with the ink label: when something
/// is still missing, tapping it says what (see `Missing`).
struct BigButton: ButtonStyle {
    var filled = false
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        let solid = filled
        configuration.label
            .font(Deep.strong()).multilineTextAlignment(.center)
            .foregroundStyle(solid ? Deep.ground : enabled ? Deep.bone : Deep.boneDim)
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
    var height: CGFloat = 60
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Deep.body()).underline().multilineTextAlignment(.leading)
            .foregroundStyle(color.opacity(configuration.isPressed ? 0.5 : 1))
            .frame(minHeight: height)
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

/// What the main button found missing: the field to go to, and the words to say.
struct Missing: Equatable {
    let label, words: String
    /// A second tap says it again.
    let id = UUID()
}

/// A field with its label above and a plain box around it. When it is the one
/// `missing`, it takes focus and says so in words underneath, aloud too.
struct Field<Content: View>: View {
    let label: String
    var missing: Missing? = nil
    @ViewBuilder let content: Content
    @FocusState private var focused: Bool
    @State private var told: String?
    @Environment(\.page) private var page
    @Environment(\.dynamicTypeSize) private var type
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(label).font(Deep.body()).foregroundStyle(Deep.boneDim).accessibilityHidden(true)
            content
                .accessibilityLabel(label)
                .accessibilityHint(told ?? "")
                .font(Deep.body(19))
                .foregroundStyle(Deep.bone)
                .tint(Deep.bone)
                .focused($focused)
                .padding(.horizontal, 14).padding(.vertical, 12)
                .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
                .overlay(Rectangle().strokeBorder(focused ? Deep.bone : Deep.boneDim, lineWidth: 2))
                .contentShape(Rectangle())
                .onTapGesture { focused = true }
            // The button's cap: larger, and on the shortest iPhone the line being typed would leave the top with the keyboard up.
            if let told { Text(told).font(Deep.strong(18)).foregroundStyle(Deep.bone).dynamicTypeSize(...DynamicTypeSize.accessibility3) }
        }
        .id(label)
        .onChange(of: missing) { _, now in
            guard let now, now.label == label else { told = nil; return }
            told = now.words
            focused = true
            Deep.announce(now.words)
            // Once the keyboard is up: see `reveal`. It may be up already, so this does not wait to be told.
            Task {
                try? await Task.sleep(for: .milliseconds(450))
                reveal()
            }
        }
        // On a slow phone the keyboard arrives after that, and the page then follows the typing line alone.
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidShowNotification)) { _ in if told != nil { reveal() } }
        .onChange(of: focused) { _, on in if !on { told = nil } }
    }

    /// This field at the top, so the one after it is whole above the pinned button.
    /// At the accessibility sizes there is room for one: its foot, so the words under it are whole.
    private func reveal() {
        withAnimation(Deep.swap) { page?.scrollTo(label, anchor: type.isAccessibilitySize ? .bottom : .top) }
    }
}

/// The scroll view a screen is in, for the few things that must bring themselves into view.
extension EnvironmentValues { @Entry var page: ScrollViewProxy? = nil }

/// The name: Fraunces 400, capital H, tracked in a hundredth, always bone. The mark beside it is 1.25
/// cap heights across and half a cap height away.
struct Wordmark: View {
    @ScaledMetric(relativeTo: .title2) private var scaled: CGFloat = 24
    var body: some View {
        // It grows to what the largest ordinary text size gives it and stops there: the room above that is for the form.
        let size = min(scaled, 31)
        let cap = (UIFont(name: "Fraunces", size: size) ?? .systemFont(ofSize: size)).capHeight
        HStack(alignment: .firstTextBaseline, spacing: cap * 0.5) {
            // The cut for small sizes; its foot sits just under the baseline, centred on the capitals.
            Image("MarkSmall").resizable().interpolation(.high).frame(width: cap * 1.25, height: cap * 1.25)
                .alignmentGuide(.firstTextBaseline) { $0.height - cap * 0.125 }
            Text("Heirloom").font(.custom("Fraunces", fixedSize: size)).tracking(-0.01 * size).foregroundStyle(Deep.bone)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Heirloom")
    }
}

/// The top of the first screen, the same words wherever a question is begun.
struct AskHead: View {
    @Environment(\.dynamicTypeSize) private var type
    var body: some View {
        // Held together: "you love" and "one question." never break apart.
        Text("Ask someone you\u{00A0}love one\u{00A0}question.")
            .font(Deep.display(34)).dynamicTypeSize(...DynamicTypeSize.accessibility1).lineLimit(3).minimumScaleFactor(0.75).foregroundStyle(Deep.bone).heading().rise()
        // At the accessibility sizes it would push the first field under the button: there the form says it after the question field.
        if !type.isAccessibilitySize { Self.help }
    }

    static var help: some View {
        Text("They tap a link and talk. They need no app and no account.").font(Deep.body()).foregroundStyle(Deep.boneDim)
    }
}

/// The one thing a form is for, held at the foot of the screen on solid ground
/// so that it is there at any text size, with the keyboard up or down.
struct PinnedButton: View {
    let title: String
    var busy = false
    /// What went wrong, said where the button is.
    var note: String? = nil
    let action: () -> Void
    @Environment(\.dynamicTypeSize) private var type
    var body: some View {
        VStack(spacing: 0) {
            if busy { ProgressHair() }
            if let note { Text(note).font(Deep.body()).foregroundStyle(Deep.bone).frame(maxWidth: .infinity, alignment: .leading).deepPage().padding(.top, 12) }
            Button(title, action: action).buttonStyle(BigButton(filled: true)).disabled(busy)
                // One line at the accessibility sizes: a second would take a line of the form above.
                .lineLimit(type.isAccessibilitySize ? 1 : nil).minimumScaleFactor(type.isAccessibilitySize ? 0.8 : 1)
                // Larger than this and the button alone would fill a small screen.
                .dynamicTypeSize(...DynamicTypeSize.accessibility3)
                .deepPage().padding(.vertical, 16)
        }
        .background(Deep.ground, ignoresSafeAreaEdges: .bottom)
    }
}

/// A tick box: square, 28 points, a 2-point bone line; bone with an ink tick when on.
struct TickBox: View {
    let on: Bool
    var body: some View {
        Rectangle().fill(on ? Deep.bone : .clear).frame(width: 28, height: 28)
            .overlay(Rectangle().strokeBorder(Deep.bone, lineWidth: 2))
            .overlay {
                if on {
                    Path { p in p.move(to: CGPoint(x: 7, y: 14.5)); p.addLine(to: CGPoint(x: 12, y: 19.5)); p.addLine(to: CGPoint(x: 21, y: 8.5)) }
                        .stroke(Deep.ground, style: StrokeStyle(lineWidth: 2.5, lineCap: .square, lineJoin: .miter))
                }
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
        ProgressView().progressViewStyle(.linear).tint(Deep.bone).frame(height: 1)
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
    /// On a ScrollView: lets what is inside it scroll itself into view (`\.page`).
    func pageProxy() -> some View { ScrollViewReader { proxy in environment(\.page, proxy) } }

    /// A title VoiceOver can jump to.
    func heading() -> some View { accessibilityAddTraits(.isHeader) }

    func rise() -> some View { modifier(Rise()) }

    /// A pushed screen: no system bar, ground behind.
    func deepScreen() -> some View {
        background(Water().ignoresSafeArea())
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
