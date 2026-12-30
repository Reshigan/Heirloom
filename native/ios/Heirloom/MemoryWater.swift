import Foundation

/// The water made of someone's answers: cloudflare/frontend/src/lib/memoryWater.ts,
/// with the same numbers. Each answer is one current. Its place and turn come
/// from its link, its colour from the person who spoke, its light from the
/// loudness of the recording. Worked out on this device and never sent.
struct MemoryWater: Equatable {
    struct Current: Equatable {
        let x, y, swirl: Double
        let colour: SIMD3<Double>
        let levels: [Double]?
        let start: Double
        /// The answer's link, which names the current.
        var token = ""
        /// Not heard yet: it flows in slowly, so its arrival can be watched.
        var fresh = false
    }
    var seed = SIMD2<Double>(0, 0)
    var full = 0.0
    var currents: [Current] = []

    static let limit = 8
    static let colours: [SIMD3<Double>] = [
        [0.20, 0.66, 0.68], [0.50, 0.40, 0.80], [0.26, 0.68, 0.46],
        [0.78, 0.30, 0.62], [0.90, 0.38, 0.36], [0.30, 0.52, 0.90],
    ]

    /// FNV-1a, 32 bits.
    static func hash(_ s: String) -> UInt32 { s.utf16.reduce(0x811c9dc5) { ($0 ^ UInt32($1)) &* 0x01000193 } }
    private static func part(_ h: UInt32, _ i: UInt32) -> Double { Double((h >> (i * 8)) & 255) / 255 }

    /// A person's colour, from their oldest link.
    static func colour(link: String) -> SIMD3<Double> { colours[Int(hash(link) % UInt32(colours.count))] }

    init() {}
    /// `asks` newest first.
    init(_ asks: [Ask], fresh: (Ask) -> Bool = { _ in false }) {
        let answered = asks.filter { $0.answeredAt != nil }
        guard let oldest = asks.last, !answered.isEmpty else { return }
        var first: [String: String] = [:] // a person's oldest link, which gives them their colour
        for a in asks { first[Remembered.key(a.toName)] = a.token }
        let s = Self.hash(oldest.token)
        seed = [Self.part(s, 0) * 24 + Self.part(s, 1), Self.part(s, 2) * 24 + Self.part(s, 3)]
        full = 1 - exp(-Double(answered.count) / 6)
        currents = answered.prefix(Self.limit).map { a in
            let h = Self.hash(a.token), turn = Self.part(h, 2)
            return Current(x: 0.1 + Self.part(h, 0) * 0.8, y: 0.12 + Self.part(h, 1) * 0.76,
                           swirl: (turn < 0.5 ? -1 : 1) * (0.9 + turn * 1.3),
                           colour: Self.colour(link: first[Remembered.key(a.toName)]!),
                           levels: a.levels, start: Self.part(h, 3) * 64, token: a.token, fresh: fresh(a))
        }
    }

    /// How bright a current is now, 0 to 1. Eased, so it breathes and never flickers.
    static func breath(_ c: Current, _ seconds: Double) -> Double {
        guard let levels = c.levels, levels.count == 64 else { return 0.45 + 0.2 * sin(seconds * 0.5 + c.start) }
        let x = c.start + seconds * 1.6
        var sum = 0.0
        for i in -2...2 {
            let y = x + Double(i), n = y.rounded(.down), f = y - n, k = ((Int(n) % 64) + 64) % 64
            sum += Double(3 - abs(i)) * (levels[k] * (1 - f) + levels[(k + 1) % 64] * f)
        }
        return sum / 9
    }
}
