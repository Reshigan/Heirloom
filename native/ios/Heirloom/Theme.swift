import SwiftUI

/// The Deep (ART_DIRECTION.md): one ground, one text colour, one accent.
enum Deep {
    static let ground = Color(red: 0x07 / 255, green: 0x0D / 255, blue: 0x14 / 255)
    static let bone = Color(red: 0xF2 / 255, green: 0xE6 / 255, blue: 0xD0 / 255)
    static let boneDim = bone.opacity(0.72)
    static let rule = bone.opacity(0.11)
    static let warm = Color(red: 0xE0 / 255, green: 0xA0 / 255, blue: 0x62 / 255)

    // ponytail: system serif (New York). Bundle Fraunces and Source Serif 4
    // when the brand faces matter more than the download size.
    static func display(_ size: CGFloat) -> Font { .system(size: size, weight: .regular, design: .serif) }
    static func body(_ size: CGFloat = 18) -> Font { .system(size: size, design: .serif) }
    static let label = Font.system(size: 12, weight: .medium, design: .monospaced)
}

/// The main action: a warm hairline box, full width, at least 52 high.
struct PrimaryButton: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Deep.label)
            .tracking(2.4)
            .textCase(.uppercase)
            .foregroundStyle(Deep.warm)
            .frame(maxWidth: .infinity, minHeight: 52)
            .overlay(Rectangle().stroke(Deep.warm.opacity(0.7), lineWidth: 1))
            .background(configuration.isPressed ? Deep.warm.opacity(0.12) : .clear)
            .opacity(enabled ? 1 : 0.4)
            .contentShape(Rectangle())
    }
}

struct QuietButton: ButtonStyle {
    var color: Color = Deep.bone
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Deep.label)
            .tracking(2)
            .textCase(.uppercase)
            .foregroundStyle(color.opacity(configuration.isPressed ? 0.5 : 1))
            .frame(minHeight: 48)
            .contentShape(Rectangle())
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
            Rectangle().fill(Deep.bone.opacity(0.3)).frame(height: 1)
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

extension View {
    /// The page: ground behind, a reading column capped for tablets and unfolded phones.
    func deepPage() -> some View {
        frame(maxWidth: 600, alignment: .leading)
            .padding(.horizontal, 24)
            .frame(maxWidth: .infinity)
    }
}
