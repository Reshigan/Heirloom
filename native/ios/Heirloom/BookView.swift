import CoreImage.CIFilterBuiltins
import CoreText
import SwiftUI
import UIKit

/// One answered question, opened on this device.
struct BookPage: Identifiable {
    let id: String
    let question, toName, answeredAt: String
    let answerText: String?
    /// A spoken answer written down on the member's phone.
    var transcript: String? = nil
    let listenLink: URL?
    var levels: [Double]? = nil
    /// The typed ones only: a spoken reply has no words for paper, as on the web and Android.
    let replies: [(name: String, body: String)]
}

enum Book {
    static func date(_ sqlUtc: String) -> Date? {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "yyyy-MM-dd HH:mm:ss"
        return f.date(from: sqlUtc)
    }

    /// Day, month in full, year, in the order this phone's region writes them: the web's own call.
    static func day(_ sqlUtc: String) -> String {
        date(sqlUtc)?.formatted(.dateTime.day().month(.wide).year()) ?? ""
    }

    /// A QR code made on the device; the link never leaves it. Eight pixels to a
    /// module, with the one module of white the system puts round it.
    static func qr(_ text: String) -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let out = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)),
              let cg = CIContext().createCGImage(out, from: out.extent) else { return nil }
        return UIImage(cgImage: cg)
    }

    /// Every word the book prints, in order. Words only: nobody's answer can be read as anything else.
    static func text(_ pages: [BookPage]) -> String { sheets(pages).words.joined(separator: "\n") }

    /// The page as the printer cuts it: 156 x 234 mm, the same as the web and Android.
    static let paper = CGRect(x: 0, y: 0, width: 442, height: 663)
    /// Where the words go. The web's margins (18 mm head, 17 mm sides, 20 mm foot)
    /// on the whole CSS pixels Chrome prints them at, so the three books lie on each other.
    static let box = CGRect(x: 48, y: 51, width: 345.75, height: 555)
    /// Where "Heirloom" stands on the cover and on the last page: 195 mm under the head.
    static let foot = box.minY + 552.75
    /// Voice brown: the dot on a screen. In print everything is ink.
    static let brown = UIColor(red: 0x8A / 255, green: 0x4F / 255, blue: 0x1C / 255, alpha: 1)

    /// Words for paper, in ink. `strong` letters at the start are set in the 600 weight.
    static func set(_ s: String, _ size: CGFloat, italic: Bool = false, strong: Int = 0) -> NSAttributedString {
        func font(_ name: String) -> UIFont { UIFont(name: name, size: size) ?? .systemFont(ofSize: size) }
        let out = NSMutableAttributedString(string: s, attributes: [
            .font: font(size >= 17 ? "Fraunces" : italic ? "SourceSerif4-It" : "SourceSerif4-Regular"),
            NSAttributedString.Key(kCTForegroundColorAttributeName as String): VoiceShape.inkColour.cgColor,
        ])
        if strong > 0 { out.addAttribute(.font, value: font("SourceSerif4-Semibold"), range: NSRange(location: 0, length: strong)) }
        return out
    }

    /// Words broken into lines. `balance` is the web's `text-wrap: balance`:
    /// the narrowest measure that takes no more lines than the full one.
    static func lines(_ s: NSAttributedString, width: CGFloat, balance: Bool = false) -> [CTLine] {
        let setter = CTTypesetterCreateWithAttributedString(s)
        func broken(_ width: CGFloat) -> [CTLine] {
            var out: [CTLine] = [], at = 0
            while at < s.length {
                let n = max(1, CTTypesetterSuggestLineBreak(setter, at, Double(width)))
                out.append(CTTypesetterCreateLine(setter, CFRange(location: at, length: n)))
                at += n
            }
            return out
        }
        var best = broken(width)
        guard balance, best.count > 1 else { return best }
        var low = width / CGFloat(best.count), high = width
        while high - low > 1 {
            let mid = (low + high) / 2, tried = broken(mid)
            if tried.count == best.count { best = tried; high = mid } else { low = mid }
        }
        return best
    }

    static func width(_ line: CTLine) -> CGFloat {
        CTLineGetTypographicBounds(line, nil, nil, nil) - CTLineGetTrailingWhitespaceWidth(line)
    }

    /// How far under the top of its line a baseline sits, as CSS places it.
    /// Chrome rounds a face's ascent and descent to whole pixels first.
    static func rise(_ s: NSAttributedString, _ line: CGFloat) -> CGFloat {
        guard s.length > 0, let f = s.attribute(.font, at: s.length - 1, effectiveRange: nil) as? UIFont else { return line }
        let up = (f.ascender / 0.75).rounded() * 0.75, down = (-f.descender / 0.75).rounded() * 0.75
        return (line - up - down) / 2 + up
    }

    typealias Ink = (CGContext) -> Void

    /// Draws one line with its baseline at a point measured from the top of the paper.
    /// The paper is turned the PDF's own way up for it. Drawn top-down, as UIKit draws,
    /// every run of glyphs is wrapped in a saved state; a glyph that is not the plain
    /// one for its letter (Fraunces' leaning h, n, m, an fi, an apostrophe) then has
    /// its letter recorded inside that wrapping, and PDF readers such as poppler lose
    /// its place: "Heirloo", and an "m" in the corner.
    static func write(_ line: CTLine, at: CGPoint, on c: CGContext) {
        let upright = CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: paper.height)
        c.concatenate(upright)
        c.textMatrix = .identity
        c.textPosition = CGPoint(x: at.x, y: paper.height - at.y)
        CTLineDraw(line, c)
        c.concatenate(upright) // and back: it is its own undoing
    }

    /// The book laid out: what to draw on each sheet, and every word said, in order.
    /// The cover, then a spread to an answer (the question alone on the left sheet,
    /// the words on the right), then the last page. A sheet left empty keeps the next
    /// question on a left sheet. The measures are the web's print sheet (AskBook.tsx), in points.
    static func sheets(_ pages: [BookPage]) -> (sheets: [[Ink]], words: [String]) {
        var sheets: [[Ink]] = [[]], words: [String] = []
        var y = box.minY
        func ink(_ draw: @escaping Ink) { sheets[sheets.count - 1].append(draw) }
        func turn() { sheets.append([]); y = box.minY }
        /// One line, its baseline on a whole pixel as Chrome puts it.
        func put(_ line: CTLine, x: CGFloat, baseline: CGFloat) {
            let at = CGPoint(x: x, y: (baseline / 0.75 + 0.01).rounded(.down) * 0.75)
            ink { c in write(line, at: at, on: c) }
        }
        /// Words down the sheet, and over to the next. A turn inside them leaves
        /// `keep` lines or more on each side, or the words move over whole.
        func flow(_ s: NSAttributedString, line: CGFloat, before: CGFloat = 0, keep: Int = 2, indent: CGFloat = 0, balance: Bool = false) {
            let all = lines(s, width: box.width - indent, balance: balance)
            guard !all.isEmpty else { return }
            words.append(s.string)
            let up = rise(s, line)
            if y > box.minY { y += before }
            var at = 0
            while at < all.count {
                let left = all.count - at
                var fit = Int((box.maxY - y + 0.01) / line)
                if fit < left {
                    fit = min(fit, left - keep)
                    if fit < keep, y > box.minY { turn(); continue }
                    fit = max(1, fit)
                }
                let n = min(fit, left), top = y
                for i in 0..<n { put(all[at + i], x: box.minX + indent, baseline: y + up); y += line }
                // A reply stands behind a rule, as on the web.
                if indent > 0 { ink { c in c.setFillColor(VoiceShape.inkColour.cgColor); c.fill(CGRect(x: box.minX, y: top, width: 1.5, height: CGFloat(n) * line)) } }
                at += n
                if at < all.count { turn() }
            }
        }
        /// The mark at 16.5 points (22 CSS pixels) and the name, standing on `foot`.
        func imprint(centred: Bool) {
            let s = NSMutableAttributedString(attributedString: set("Heirloom", 18))
            s.addAttribute(.kern, value: -0.18, range: NSRange(location: 0, length: s.length))
            let name = CTLineCreateWithAttributedString(s)
            let x = centred ? box.midX - (22.5 + width(name)) / 2 : box.minX
            ink { _ in mark(dot: VoiceShape.inkColour)?.draw(in: CGRect(x: x, y: foot - 17.25, width: 16.5, height: 16.5)) }
            put(name, x: x + 22.5, baseline: foot - 18 + rise(s, 18))
            words.append("Heirloom")
        }

        // The cover: the first voice in the book and the names under it, centred
        // in the room above the imprint. The shape is 78 mm, the gap 12 mm.
        let first = pages.first(where: { VoiceShape.has($0.levels) })
        // The web tracks the names in by 0.015 em.
        let head = NSMutableAttributedString(attributedString: set(title(pages), 34))
        head.addAttribute(.kern, value: -0.51, range: NSRange(location: 0, length: head.length))
        let names = lines(head, width: box.width, balance: true)
        let side: CGFloat = 221.1, space: CGFloat = 34
        let top = box.minY + (foot - 18 - box.minY - side - space - CGFloat(names.count) * 38) / 2
        ink { _ in VoiceShape.inked(first?.levels, in: CGRect(x: box.midX - side / 2, y: top, width: side, height: side), cover: true) }
        y = top + side + space
        for l in names { put(l, x: box.midX - width(l) / 2, baseline: y + rise(head, 38)); y += 38 }
        words.append(head.string)
        imprint(centred: true)

        for p in pages {
            // The cover is sheet 1, a right one: after an even count the next sheet is a right one too, so it stays empty.
            if sheets.count % 2 == 0 { turn() }
            turn()
            let name = p.toName.fenced
            // The question has the left sheet to itself, a third of the way down: 11 lines of the 17 point grid.
            y = box.minY + 187
            flow(set(p.question, 18), line: 22, balance: true)
            turn()
            flow(set("\(name), \(day(p.answeredAt))", 12, italic: true), line: 16)
            // The room above what comes next, as the web's margins leave it.
            var gap: CGFloat = 10
            // An answer turns the page with four lines or more on each side.
            if let t = p.answerText { flow(set(t, 12), line: 17, before: gap, keep: 4); gap = 0 }
            if let t = p.transcript { flow(set(t, 12), line: 17, before: gap, keep: 4); gap = 15 }
            if let link = p.listenLink {
                // The shape and the code side by side, and two lines under them, never parted by a turn.
                // A recording that came with no levels is drawn as the dot alone.
                let caption = set((p.transcript == nil ? "\(name) answered this out loud." : "These are \(name)’s spoken words.") + "\nScan to listen.", 12)
                let under = lines(caption, width: box.width)
                if y > box.minY { y += gap }
                if y + 108 + CGFloat(under.count) * 16 > box.maxY + 0.01, y > box.minY { turn() }
                // ref=book, as the web's codes carry: a scan of a printed code is counted, as a total and nothing more.
                let at = y, code = qr(link.absoluteString.replacingOccurrences(of: "#", with: "?ref=book#"))
                ink { c in
                    VoiceShape.inked(p.levels, in: CGRect(x: box.minX, y: at, width: 99, height: 99))
                    guard let code else { return }
                    // Two modules of white round the code, as the web draws it.
                    let unit = 99 / (code.size.width / 8 + 2)
                    c.interpolationQuality = .none
                    code.draw(in: CGRect(x: box.minX + 114, y: at, width: 99, height: 99).insetBy(dx: unit, dy: unit))
                }
                y += 108
                for l in under { put(l, x: box.minX, baseline: y + rise(caption, 16)); y += 16 }
                words.append(caption.string)
                gap = 0
            }
            for r in p.replies {
                let who = r.name.fenced
                flow(set("\(who): \(r.body)", 12, strong: who.utf16.count + 1), line: 16, before: max(gap, 9), indent: 13.5)
                gap = 0
            }
        }

        // The last page says what the book is, at its foot, over the mark and the name.
        turn()
        var notes: [String] = []
        if let first { notes.append("The shape on the cover is \(first.toName.fenced)’s voice, answering the first question \(first.id == pages.first?.id ? "" : "answered aloud ")in this book.") }
        notes.append("\(count(pages)), collected up to \(day(pages.last?.answeredAt ?? "")).")
        if pages.contains(where: { $0.listenLink != nil }) {
            notes.append("Where an answer was spoken, a code beside it plays the recording. Point a phone camera at it. Anyone with this book can\u{00A0}listen, so mind who you give it to.")
        }
        let laid = notes.map { (words: set($0, 12), lines: lines(set($0, 12), width: box.width)) }
        y = foot - 18 - 24 - laid.reduce(0) { $0 + CGFloat($1.lines.count) * 16 + 9 }
        for note in laid {
            for l in note.lines { put(l, x: box.minX, baseline: y + rise(note.words, 16)); y += 16 }
            y += 9
        }
        words += notes
        imprint(centred: false)
        return (sheets, words)
    }

    /// Who is in the book, as the web titles it: "Rose", "Rose, Daniel", "Rose, Daniel, Mei and others".
    static func title(_ pages: [BookPage]) -> String {
        var names: [String] = []
        for p in pages where !names.contains(p.toName.fenced) { names.append(p.toName.fenced) }
        return names.count <= 3 ? names.joined(separator: ", ") : names.prefix(3).joined(separator: ", ") + " and others"
    }

    /// Answers a bound book needs: ANSWERS_FOR_A_BOOK on the web (lib/bookOffer.ts).
    static let enough = 10

    static func count(_ pages: [BookPage]) -> String { "\(pages.count) \(pages.count == 1 ? "answer" : "answers")" }

    /// The small cut of the mark in ink, for paper, with its dot in the colour given.
    /// Filled through its own outline here: a tinted image prints as a solid square.
    static func mark(dot: UIColor) -> UIImage? {
        UIImage(named: "MarkSmall").map { mark in
            UIGraphicsImageRenderer(size: mark.size).image { c in
                mark.draw(at: .zero)
                VoiceShape.inkColour.setFill()
                c.fill(CGRect(origin: .zero, size: mark.size), blendMode: .sourceIn)
                // The dot, where brand/identity/mark-small.svg has it in its box of 48.
                let u = mark.size.width / 48
                dot.setFill()
                UIBezierPath(ovalIn: CGRect(x: (21.53 - 4.56) * u, y: (21.51 - 4.56) * u, width: 9.12 * u, height: 9.12 * u)).fill()
            }
        }
    }

    /// The whole book as a PDF at the book's own page size, whatever paper the printer holds.
    /// Every sheet after the cover carries its number at the foot; an empty one carries nothing.
    static func pdf(_ pages: [BookPage]) -> Data {
        let sheets = sheets(pages).sheets
        return mapped(UIGraphicsPDFRenderer(bounds: paper).pdfData { c in
            for (i, sheet) in sheets.enumerated() {
                c.beginPage()
                for draw in sheet { draw(c.cgContext) }
                guard i > 0, !sheet.isEmpty else { continue }
                let number = CTLineCreateWithAttributedString(set("\(i + 1)", 9))
                write(number, at: CGPoint(x: paper.midX - width(number) / 2, y: 638.25), on: c.cgContext)
            }
        })
    }

    /// Says in the file itself which letter each glyph is, for every face. The system
    /// writes that map only for glyphs outside Mac Roman and leaves the rest to the
    /// encoding's name, which not every reader of a PDF follows. Added the way the
    /// format allows: new copies of the font entries after the end, the file before
    /// them untouched. Anything unexpected, and the file is returned as it came.
    static func mapped(_ pdf: Data) -> Data {
        guard let file = String(data: pdf, encoding: .isoLatin1) else { return pdf }
        func all(_ pattern: String) -> [[String]] {
            let re = try! NSRegularExpression(pattern: pattern, options: .dotMatchesLineSeparators)
            return re.matches(in: file, range: NSRange(location: 0, length: file.utf16.count)).map { m in
                (0..<m.numberOfRanges).map { (file as NSString).substring(with: m.range(at: $0)) }
            }
        }
        let fonts = all(#"(\d+) 0 obj\s*<<( /Type /Font /Subtype /TrueType [^<>]*?/Encoding /MacRomanEncoding[^<>]*?)>>\s*endobj"#)
        guard let end = all(#"trailer\s*<< /Size (\d+)(.*?)>>\s*startxref\s*(\d+)\s*%%EOF\s*$"#).first,
              let size = Int(end[1]), !fonts.isEmpty else { return pdf }
        let letters = (0x20...0xFF).compactMap { code in
            String(bytes: [UInt8(code)], encoding: .macOSRoman)?.unicodeScalars.first.map { String(format: "<%02X> <%04X>", code, $0.value) }
        }
        let map = "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <00> <FF> endcodespacerange\n"
            + stride(from: 0, to: letters.count, by: 100).map { "\(min(100, letters.count - $0)) beginbfchar\n\(letters[$0..<min($0 + 100, letters.count)].joined(separator: "\n"))\nendbfchar\n" }.joined()
            + "endcmap CMapName currentdict /CMap defineresource pop end end"
        var out = file + "\n", places: [(Int, Int)] = []
        func add(_ number: Int, _ body: String) {
            places.append((number, out.utf16.count))
            out += "\(number) 0 obj\n\(body)\nendobj\n"
        }
        add(size, "<< /Length \(map.utf16.count) >>\nstream\n\(map)\nendstream")
        for f in fonts { add(Int(f[1])!, "<<\(f[2]) /ToUnicode \(size) 0 R >>") }
        let table = out.utf16.count
        out += "xref\n" + places.map { "\($0.0) 1\n" + String(format: "%010d 00000 n \n", $0.1) }.joined()
        out += "trailer\n<< /Size \(size + 1)\(end[2])/Prev \(end[3]) >>\nstartxref\n\(table)\n%%EOF\n"
        return out.data(using: .isoLatin1) ?? pdf
    }
}

/// The answers as a book: read here, print, or save as a PDF. Built on this device.
struct BookView: View {
    @EnvironmentObject private var model: AppModel
    @State private var pages: [BookPage] = []
    /// Left out because the person asked to keep them between the two of them. A book is handed round.
    @State private var between = 0
    @State private var loading = true
    @State private var failed = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                BackButton()
                if loading { ProgressHair() }
                if failed {
                    Text("The answers could not be loaded. Please check your connection and try again.")
                        .font(Deep.body()).foregroundStyle(Deep.bone)
                } else if !loading, pages.isEmpty {
                    Text("There are no answers yet. When someone answers a question you asked, it will appear here as a page of your book. A bound book needs ten answers.")
                        .font(Deep.body()).foregroundStyle(Deep.bone)
                }
                if !pages.isEmpty {
                    // The cover, before the pages: what the family will hold.
                    // Paper, two wide to three tall: the first voice in ink, centred, the
                    // name under it, and at the foot the mark in one colour and "Heirloom".
                    VStack(spacing: 20) {
                        Spacer(minLength: 0)
                        Image(uiImage: VoiceShape.ink(pages.lazy.compactMap(\.levels).first(where: { VoiceShape.has($0) }), size: 200, cover: true, dot: Book.brown))
                            .resizable().scaledToFit().accessibilityHidden(true)
                        Text(Book.title(pages)).font(Deep.display(30)).foregroundStyle(Deep.ground)
                            .multilineTextAlignment(.center).lineLimit(3).minimumScaleFactor(0.4).heading()
                        Spacer(minLength: 0)
                        HStack(spacing: 8) {
                            if let mark = Book.mark(dot: Book.brown) { Image(uiImage: mark).resizable().interpolation(.high).frame(width: 22, height: 22) }
                            Text("Heirloom").font(.custom("Fraunces", fixedSize: 24)).tracking(-0.24)
                        }
                        .foregroundStyle(Deep.ground).accessibilityHidden(true)
                    }
                    .padding(28)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .aspectRatio(2 / 3, contentMode: .fit)
                    .background(Deep.paper)
                    .frame(maxWidth: 300)
                    .frame(maxWidth: .infinity)
                    .rise()
                    Text("\(Book.count(pages)), collected up to \(Book.day(pages.last?.answeredAt ?? "")).").font(Deep.body()).foregroundStyle(Deep.boneDim)
                    Button("Print, or save as PDF") { printBook() }.buttonStyle(BigButton(filled: true))
                    // For the member only, never printed, in the web's words (AskBook.tsx): how many answers there are, and what printing means.
                    (Text(pages.count < Book.enough ? "\(pages.count) of \(Book.enough) answers. " : "\(pages.count) answers. ").font(Deep.strong(18))
                        + Text(Deep.linked(pages.count < Book.enough
                            ? "A bound book needs ten. You can print these pages at home whenever you like, and that is free."
                            : "That is enough for a bound book. [Ask for the printed book](https://heirloom.blue/book-of-answers)")))
                        .font(Deep.body()).foregroundStyle(Deep.bone)
                    if pages.contains(where: { $0.listenLink != nil }) {
                        Text("Before you print this, or send the file to anyone to print: each code carries the key to its recording. Whoever prints the book, and anyone who holds it afterwards, can play the recordings as well as read the pages. To switch a code off, remove that question. Its recording is then deleted for everyone, and the code plays nothing.")
                            .font(Deep.body()).foregroundStyle(Deep.bone)
                    }
                }
                if between > 0 {
                    Text("\(between) \(between == 1 ? "answer was" : "answers were") left out, because the person asked to keep \(between == 1 ? "it" : "them") between you.")
                        .font(Deep.body()).foregroundStyle(Deep.boneDim)
                }
                if !loading, !failed, model.locked > 0 {
                    Text("Anything you asked from another phone or browser is not included until you bring it here with your recovery code.")
                        .font(Deep.body()).foregroundStyle(Deep.boneDim)
                }
                ForEach(pages) { p in
                    Divide()
                    Text(p.question).font(Deep.display(26)).foregroundStyle(Deep.bone).heading()
                    Text("\(p.toName.fenced), \(Book.day(p.answeredAt))").font(Deep.italic(18)).foregroundStyle(Deep.boneDim)
                    if let t = p.answerText ?? p.transcript { Text(t).font(Deep.body(19)).foregroundStyle(Deep.bone).lineSpacing(6) }
                    if p.listenLink != nil {
                        HStack(spacing: 18) {
                            VoiceShapeView(levels: p.levels, small: true)
                            Text("\(p.toName.fenced) answered this out loud.").font(Deep.body()).foregroundStyle(Deep.boneDim)
                        }
                    }
                    ForEach(Array(p.replies.enumerated()), id: \.offset) { _, r in
                        Text("\(r.name.fenced): \(r.body)").font(Deep.body()).foregroundStyle(Deep.bone).padding(.leading, 14)
                    }
                }
            }
            .deepPage()
            .padding(.bottom, 48)
        }
        .deepScreen()
        .task { await load() }
    }

    private func load() async {
        var found: [BookPage] = [], kept = 0
        defer { loading = false }
        // Oldest first, as a book reads. ponytail: one request per answer, in
        // turn; fetch together if a family ever has hundreds.
        for ask in model.asks.reversed() where ask.answeredAt != nil {
            if ask.justUs { kept += 1; continue }
            do {
                let s = try OpenAsk(try await API.shared.publicAsk(ask.token), key: ask.key)
                // Asked again at the last moment: the list on this phone may be old.
                if s.justUs { kept += 1; continue }
                guard let when = s.answeredAt else { continue }
                found.append(BookPage(
                    id: ask.id, question: ask.question, toName: ask.toName, answeredAt: when, answerText: s.answerText,
                    transcript: s.transcript, listenLink: s.hasAudio ? ask.link : nil, levels: s.levels,
                    replies: s.replies.compactMap { r in r.body.map { (r.name, $0) } }))
            } catch let e as APIError where e.status == 404 {
                continue // removed since the list was loaded
            } catch is AskCrypto.Failure {
                continue // sealed with another key: leave it out
            } catch {
                // No partial book: a short one would print as if it were whole.
                failed = true
                return
            }
        }
        pages = found
        between = kept
    }

    private func printBook() {
        let c = UIPrintInteractionController.shared
        c.printInfo = UIPrintInfo(dictionary: nil)
        c.printInfo?.jobName = Book.title(pages)
        // The finished pages, so that what is printed or saved is 156 x 234 mm on any printer.
        c.printingItem = Book.pdf(pages)
        c.present(animated: true)
    }
}
