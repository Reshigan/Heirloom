import AudioToolbox
import SwiftUI

/// The voice shape: what a voice does to still water. The numbers here are
/// `cloudflare/frontend/src/lib/voiceShape.ts`, so one answer draws the same
/// ripples on the web, on both phones and on paper. AskCryptoTests pins them.
///
/// A recording becomes 64 loudness levels that bend a set of rings, clockwise
/// from the top. It describes one recording. It does not identify a person.
enum VoiceShape {
    static let count = 64
    static let rings = 9
    /// Still water: someone who has not spoken yet.
    static let still = [Double](repeating: 0, count: count)

    /// Any number of loudness samples as 64 levels, 0 to 1. Nil when there was only silence.
    static func levels(_ samples: [Double]) -> [Double]? {
        guard let peak = samples.max(), peak >= 0.01 else { return nil }
        let means = (0..<count).map { i -> Double in
            let from = i * samples.count / count
            let to = max(from + 1, (i + 1) * samples.count / count)
            // The root lifts quiet speech: loudness is not heard in a straight line.
            return (samples[from..<to].reduce(0, +) / Double(to - from) / peak).squareRoot()
        }
        // A long recording averages flat. Stretching its own range keeps it a shape.
        let low = means.min()!, span = means.max()! - low
        return means.map { span < 0.05 ? $0 * 0.5 : ($0 - low) / span }
    }

    static func encode(_ levels: [Double]) -> String {
        levels.map { String(Int((min(1, max(0, $0)) * 15).rounded()), radix: 16) }.joined()
    }

    static func decode(_ s: String?) -> [Double]? {
        guard let s, s.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil else { return nil }
        return s.map { Double($0.hexDigitValue!) / 15 }
    }

    /// The level at a turn of the circle, a smooth curve through its neighbours, with no seam at the top.
    private static func level(_ levels: [Double], _ turn: Double) -> Double {
        let x = (turn - turn.rounded(.down)) * Double(count)
        // Catmull-Rom through four neighbours: no corner at each level.
        let i = Int(x), f = x - Double(i)
        let p0 = levels[(i + count - 1) % count], p1 = levels[i % count], p2 = levels[(i + 1) % count], p3 = levels[(i + 2) % count]
        return max(0, 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f))
    }

    /// The radius of one ring at one turn, where 1 is the edge of the drawing.
    /// Outer rings bend more and arrive a little later, as a ripple does.
    static func radius(_ levels: [Double], ring: Double, turn: Double) -> Double {
        let out = ring / Double(rings - 1)
        let late = turn - (1 - out) * 0.02
        // Three close readings, so the outline flows and does not spike.
        let l = (level(levels, late - 0.012) + 2 * level(levels, late) + level(levels, late + 0.012)) / 4
        return 0.2 + out * 0.36 + l * (0.06 + out * 0.38)
    }

    /// One ring, or the first part of it, around the middle of a square.
    /// A whole ring is a closed path, so it has no seam at the top. The points
    /// are joined by curves through the middle of each step, not by straight
    /// lines, so a crest is round at any size.
    static func path(_ levels: [Double], ring: Double, size: Double, steps: Int = 180, to: Double = 1, scale: Double = 1) -> Path {
        let whole = to >= 1
        func point(_ turn: Double) -> CGPoint {
            let a = turn * 2 * .pi - .pi / 2
            let r = radius(levels, ring: ring, turn: turn) * size / 2 * scale
            return CGPoint(x: size / 2 + cos(a) * r, y: size / 2 + sin(a) * r)
        }
        let points = (0...(whole ? steps - 1 : Int((to * Double(steps)).rounded(.up)))).map { point(min(to, Double($0) / Double(steps))) }
        func mid(_ i: Int) -> CGPoint {
            let a = points[i % points.count], b = points[(i + 1) % points.count]
            return CGPoint(x: (a.x + b.x) / 2, y: (a.y + b.y) / 2)
        }
        return Path { p in
            guard points.count > 2 else { return p.addLines(points) }
            if whole {
                p.move(to: mid(points.count - 1))
                for i in points.indices { p.addQuadCurve(to: mid(i), control: points[i]) }
                p.closeSubpath()
            } else {
                // From where the whole ring starts, so the part heard lies on it at the top.
                let q = point(Double(steps - 1) / Double(steps))
                p.move(to: CGPoint(x: (q.x + points[0].x) / 2, y: (q.y + points[0].y) / 2))
                for i in 0..<points.count - 1 { p.addQuadCurve(to: mid(i), control: points[i]) }
                p.addLine(to: points[points.count - 1])
            }
        }
    }

    /// Whether there is a voice to draw. A recording that came with no levels
    /// is a dot and a name: rings nobody's voice bent would be a made-up portrait.
    static func has(_ levels: [Double]?) -> Bool { levels?.contains { $0 > 0 } ?? false }

    static let inkColour = UIColor(red: 0x07 / 255, green: 0x0D / 255, blue: 0x14 / 255, alpha: 1)

    /// The same ripples for the printed book, in solid ink: a tinted hairline
    /// prints dotted. The cover's lines are a little finer than a page's, and
    /// none is under 0.45 points at the sizes the book uses. The dot is brown
    /// on a screen and ink on paper.
    static func ink(_ levels: [Double]?, size: CGFloat, cover: Bool = false, dot: UIColor = inkColour) -> UIImage {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 4
        return UIGraphicsImageRenderer(size: CGSize(width: size, height: size), format: format).image { _ in
            inked(levels, in: CGRect(x: 0, y: 0, width: size, height: size), cover: cover, dot: dot)
        }
    }

    /// The same, drawn as lines into whatever is being drawn on: the book's PDF keeps them as lines.
    static func inked(_ levels: [Double]?, in box: CGRect, cover: Bool = false, dot: UIColor = inkColour) {
        let size = box.width
        inkColour.setStroke()
        for k in 0..<(has(levels) ? rings : 0) {
            let line = UIBezierPath(cgPath: path(levels ?? still, ring: Double(k), size: size).cgPath)
            line.apply(CGAffineTransform(translationX: box.minX, y: box.minY))
            line.lineWidth = max(0.45, (cover ? 1.0 - Double(k) * 0.04 : 1.3 - Double(k) * 0.05) * size / 200)
            line.lineJoinStyle = .round
            line.stroke()
        }
        // The web's dot: 3 of a box of 200 on the cover, 4 on a page.
        let r = size * (cover ? 0.015 : 0.02)
        dot.setFill()
        UIBezierPath(ovalIn: CGRect(x: box.midX - r, y: box.midY - r, width: r * 2, height: r * 2)).fill()
    }

    /// Loudness of a recording that came with no shape, a short stretch at a
    /// time, measured in memory. Nil when it cannot be decoded here (WebM).
    static func samples(_ audio: Data) -> [Double]? {
        final class Source { let data: Data; init(_ d: Data) { data = d } }
        let source = Source(audio)
        var file: AudioFileID?
        guard AudioFileOpenWithCallbacks(
            Unmanaged.passUnretained(source).toOpaque(),
            { ctx, position, count, buffer, read in
                let data = Unmanaged<Source>.fromOpaque(ctx).takeUnretainedValue().data
                let from = Int(position), n = max(0, min(Int(count), data.count - from))
                if n > 0 { data.copyBytes(to: buffer.assumingMemoryBound(to: UInt8.self), from: from..<from + n) }
                read.pointee = UInt32(n)
                return noErr
            },
            nil,
            { ctx in Int64(Unmanaged<Source>.fromOpaque(ctx).takeUnretainedValue().data.count) },
            nil, 0, &file) == noErr, let file else { return nil }
        defer { withExtendedLifetime(source) { _ = AudioFileClose(file) } }
        var ext: ExtAudioFileRef?
        guard ExtAudioFileWrapAudioFileID(file, false, &ext) == noErr, let ext else { return nil }
        defer { ExtAudioFileDispose(ext) }

        var from = AudioStreamBasicDescription()
        var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
        guard ExtAudioFileGetProperty(ext, kExtAudioFileProperty_FileDataFormat, &size, &from) == noErr,
              from.mChannelsPerFrame > 0 else { return nil }
        let channels = from.mChannelsPerFrame
        var pcm = AudioStreamBasicDescription(
            mSampleRate: from.mSampleRate, mFormatID: kAudioFormatLinearPCM,
            mFormatFlags: kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked,
            mBytesPerPacket: 4 * channels, mFramesPerPacket: 1, mBytesPerFrame: 4 * channels,
            mChannelsPerFrame: channels, mBitsPerChannel: 32, mReserved: 0)
        guard ExtAudioFileSetProperty(ext, kExtAudioFileProperty_ClientDataFormat, size, &pcm) == noErr else { return nil }

        // The length is not always known up front (fragmented MP4), so read to the end.
        let chunk: UInt32 = 512
        var buffer = [Float](repeating: 0, count: Int(chunk * channels))
        var found: [Double] = []
        while true {
            var frames = chunk
            let status: OSStatus = buffer.withUnsafeMutableBytes { raw in
                var list = AudioBufferList(mNumberBuffers: 1, mBuffers: AudioBuffer(
                    mNumberChannels: channels, mDataByteSize: UInt32(raw.count), mData: raw.baseAddress))
                return ExtAudioFileRead(ext, &frames, &list)
            }
            guard status == noErr, frames > 0 else { break }
            let sum = buffer.prefix(Int(frames * channels)).reduce(0.0) { $0 + Double($1 * $1) }
            found.append((sum / Double(frames * channels)).squareRoot())
        }
        return found.isEmpty ? nil : found
    }
}

/// A voice as ripples. Still when nobody is speaking. While a voice is live or
/// playing, rings leave the centre and open outwards, and the part already
/// heard is lit. The rings are bone; amber is only the dot and what has been
/// heard. With no levels and no microphone there are no rings, only the dot.
/// Hidden from VoiceOver: the words beside it say what is happening.
struct VoiceShapeView: View {
    var levels: [Double]? = nil
    /// 0 to 1 while playing, nil otherwise. Read each frame.
    var progress: (() -> Double?)? = nil
    /// Samples growing from a live microphone. Read each frame.
    var live: (() -> [Double])? = nil
    var small = false
    /// Being measured: the full box is held, so what is under it does not move when the rings arrive.
    var pending = false
    /// Whether anything is moving. Still water costs no frames.
    var running = false

    @Environment(\.accessibilityReduceMotion) private var still
    @State private var motion = Motion()

    /// Carried from frame to frame, outside the view's own state.
    private final class Motion { var flow = 0.0, swell = 0.0, before: Date? }

    /// A saved recording with no levels: the dot alone, in the room the small shape takes.
    private var bare: Bool { live == nil && !VoiceShape.has(levels) }

    var body: some View {
        Group {
            if running && still {
                // No movement, but what has been heard still lights up.
                TimelineView(.periodic(from: .now, by: 0.5)) { t in canvas(t.date) }
            } else if running {
                TimelineView(.animation) { t in canvas(t.date) }
            } else {
                canvas(nil)
            }
        }
        .aspectRatio(1, contentMode: .fit)
        .frame(maxWidth: small || bare && !pending ? 84 : 340)
        .frame(maxWidth: small || bare && !pending ? 84 : .infinity)
        .accessibilityHidden(true)
    }

    private func canvas(_ now: Date?) -> some View {
        Canvas { ctx, box in
            let at = progress?()
            var shown = levels ?? VoiceShape.still
            var loud = 0.0
            if let live {
                let s = live()
                shown = s.count > 5 ? VoiceShape.levels(s) ?? VoiceShape.still : VoiceShape.still
                loud = min(1, (s.last ?? 0) * 8)
            } else if let at {
                loud = shown[min(shown.count - 1, Int(at * Double(shown.count)))]
            }
            if let now, !still, live != nil || at != nil {
                let dt = min(0.064, now.timeIntervalSince(motion.before ?? now))
                motion.before = now
                motion.swell += (loud - motion.swell) * min(1, dt / 0.12)
                // Louder speech sends the ripples out faster, as a heavier drop would.
                motion.flow = (motion.flow + dt * (0.35 + motion.swell * 0.5)).truncatingRemainder(dividingBy: 1)
            } else {
                motion.flow = 0; motion.swell = 0; motion.before = nil
            }
            draw(ctx, min(box.width, box.height), shown, at: at)
        }
    }

    private func draw(_ ctx: GraphicsContext, _ size: Double, _ levels: [Double], at: Double?) {
        let last = Double(VoiceShape.rings - 1), flow = motion.flow, swell = motion.swell
        let small = small || bare
        // 180 points round at any size, as the web: fewer show as facets on a small shape.
        let rings = small ? 5 : VoiceShape.rings, steps = 180
        for k in 0..<(bare ? 0 : rings) {
            // Each ring travels one place outwards per turn of `flow`, born and gone faint.
            let ring = (Double(k) + flow) * last / Double(rings - (flow > 0 ? 0 : 1))
            let out = ring / last
            guard out <= 1 else { continue }
            let edge = flow > 0 ? min(1, out * 5) * min(1, (1 - out) * 4) : 1
            // The outermost still ring is 0.62, and nothing that moves goes under 0.46: 3 to 1 on the ground.
            let base = max(0.46, (0.92 - out * 0.30) * edge)
            let scale = 0.98 * (0.94 + swell * 0.06)
            let width = small ? 1.5 : 2.0 - out * 0.5
            func ripple(_ to: Double) -> Path {
                VoiceShape.path(levels, ring: ring, size: size, steps: steps, to: to, scale: scale)
            }
            // Round ends and corners: the part heard stops softly, and no ring shows a joint.
            let pen = StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round)
            ctx.stroke(ripple(1), with: .color(Deep.bone.opacity(at == nil ? base : 0.46)), style: pen)
            if let at, at > 0 { ctx.stroke(ripple(min(1, at)), with: .color(Deep.warm), style: pen) }
        }
        // With no levels the dot stands alone, 10 points across, as on the web and Android.
        let r = bare && !self.small ? 5 : size * (small ? 0.035 : 0.018 + swell * 0.012)
        ctx.fill(Path(ellipseIn: CGRect(x: size / 2 - r, y: size / 2 - r, width: r * 2, height: r * 2)), with: .color(Deep.warm))
    }
}
