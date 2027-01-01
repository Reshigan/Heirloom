import CoreImage.CIFilterBuiltins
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
    /// `body` is nil when it was spoken.
    let replies: [(name: String, body: String?)]

    /// Paper cannot play a voice, but it can say that there was one.
    static func line(_ r: (name: String, body: String?)) -> String { r.body.map { ": \($0)" } ?? " answered back out loud." }
}

enum Book {
    static func date(_ sqlUtc: String) -> Date? {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "yyyy-MM-dd HH:mm:ss"
        return f.date(from: sqlUtc)
    }

    static func day(_ sqlUtc: String) -> String {
        date(sqlUtc)?.formatted(date: .long, time: .omitted) ?? ""
    }

    /// A QR code made on the device; the link never leaves it.
    static func qrPNG(_ text: String) -> Data? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let out = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)),
              let cg = CIContext().createCGImage(out, from: out.extent) else { return nil }
        return UIImage(cgImage: cg).pngData()
    }

    /// The printed book. Built as attributed text, not markup, so nobody's
    /// words can be read as anything but words.
    static func text(_ pages: [BookPage]) -> NSAttributedString {
        let all = NSMutableAttributedString()
        for s in sheets(pages) { all.append(s) }
        return all
    }

    /// The page as the printer cuts it: 156 x 234 mm, the same as the web and Android.
    static let paper = CGRect(x: 0, y: 0, width: 442, height: 663)
    static let insets = UIEdgeInsets(top: 51, left: 48, bottom: 57, right: 48)
    /// Voice brown: the dot on a screen. In print everything is ink.
    static let brown = UIColor(red: 0x8A / 255, green: 0x4F / 255, blue: 0x1C / 255, alpha: 1)

    /// The same, a piece at a time: the cover, each answer, the last page.
    /// Each piece starts a new sheet of paper. All of it is solid ink.
    static func sheets(_ pages: [BookPage]) -> [NSAttributedString] {
        var out = NSMutableAttributedString()
        var done: [NSAttributedString] = []
        func font(_ size: CGFloat, italic: Bool = false) -> UIFont {
            UIFont(name: size >= 17 ? "Fraunces" : italic ? "SourceSerif4-It" : "SourceSerif4-Regular", size: size) ?? .systemFont(ofSize: size)
        }
        func add(_ s: String, _ size: CGFloat, on line: CGFloat, italic: Bool = false,
                 before: CGFloat = 0, indent: CGFloat = 0, centred: Bool = false) {
            let para = NSMutableParagraphStyle()
            para.alignment = centred ? .center : .natural
            para.paragraphSpacingBefore = before
            para.paragraphSpacing = 6
            para.minimumLineHeight = line
            para.maximumLineHeight = line
            para.firstLineHeadIndent = indent
            para.headIndent = indent
            out.append(NSAttributedString(string: s + "\n", attributes: [
                .font: font(size, italic: italic), .foregroundColor: VoiceShape.inkColour, .paragraphStyle: para,
            ]))
        }
        func picture(_ images: [UIImage], _ size: CGFloat, centred: Bool = false) {
            let line = NSMutableAttributedString()
            for (i, image) in images.enumerated() {
                let a = NSTextAttachment()
                a.image = image
                a.bounds = CGRect(x: 0, y: 0, width: size, height: size)
                if i > 0 { line.append(NSAttributedString(string: "    ")) }
                line.append(NSAttributedString(attachment: a))
            }
            line.append(NSAttributedString(string: "\n"))
            let para = NSMutableParagraphStyle()
            para.alignment = centred ? .center : .natural
            // A face on the whole line, or the spaces and the line end are set in the system's.
            line.addAttributes([.paragraphStyle: para, .font: font(12), .foregroundColor: VoiceShape.inkColour],
                               range: NSRange(location: 0, length: line.length))
            out.append(line)
        }
        /// What follows starts a new sheet.
        func turn() { done.append(out); out = NSMutableAttributedString() }
        // The cover: the first voice in the book, centred, and the names under it.
        // `BookRenderer` sets the mark and "Heirloom" at its foot. Nothing is under 12 points.
        let first = pages.first(where: { VoiceShape.has($0.levels) })
        add("", 1, on: 104) // room above: a first paragraph takes no space before it
        picture([VoiceShape.ink(first?.levels, size: 221, cover: true)], 221, centred: true)
        add(title(pages), 34, on: 38, before: 30, centred: true)
        // One answer to a page, the question at its top.
        for p in pages {
            turn()
            add(p.question, 18, on: 22)
            add("\(p.toName.fenced), \(day(p.answeredAt))", 12, on: 16, italic: true)
            if let t = p.answerText { add(t, 12, on: 17, before: 4) }
            if let t = p.transcript { add(t, 12, on: 17, before: 4) }
            if let link = p.listenLink, let png = qrPNG(link.absoluteString), let code = UIImage(data: png) {
                add("", 12, on: 16)
                // A recording that came with no levels is drawn as the dot alone.
                picture([VoiceShape.ink(p.levels, size: 99), code], 99)
                add(p.transcript == nil ? "\(p.toName.fenced) answered this out loud. Scan to listen." : "These are \(p.toName.fenced)’s spoken words. Scan to listen.", 12, on: 16)
            }
            for r in p.replies { add(r.name.fenced + BookPage.line(r), 12, on: 16, before: 6, indent: 14) }
        }
        // The last page says what the book is, at its foot.
        turn()
        if let first { add("The shape on the cover is \(first.toName.fenced)’s voice, answering the first question in this book.", 12, on: 16) }
        add("\(count(pages)), collected up to \(day(pages.last?.answeredAt ?? "")).", 12, on: 16)
        if pages.contains(where: { $0.listenLink != nil }) {
            add("Where an answer was spoken, a code beside it plays the recording. Point a phone camera at it. Anyone with this book can listen, so mind who you give it to.", 12, on: 16)
        }
        // The mark at 22 points, then the name.
        let imprint = NSMutableAttributedString()
        if let image = mark(dot: VoiceShape.inkColour) {
            let a = NSTextAttachment()
            a.image = image
            a.bounds = CGRect(x: 0, y: -5, width: 22, height: 22)
            imprint.append(NSAttributedString(attachment: a))
        }
        let para = NSMutableParagraphStyle()
        para.paragraphSpacingBefore = 18
        imprint.append(NSAttributedString(string: " Heirloom\n"))
        imprint.addAttributes([.font: font(18), .kern: -0.18, .foregroundColor: VoiceShape.inkColour, .paragraphStyle: para],
                              range: NSRange(location: 0, length: imprint.length))
        if imprint.length > 10 { imprint.addAttribute(.kern, value: 4, range: NSRange(location: 1, length: 1)) }
        out.append(imprint)
        // Pushed down to the foot of the sheet by however much room is left over.
        let room = CGSize(width: paper.width - insets.left - insets.right, height: paper.height - insets.top - insets.bottom)
        let tall = out.boundingRect(with: CGSize(width: room.width, height: .greatestFiniteMagnitude),
                                    options: [.usesLineFragmentOrigin, .usesFontLeading], context: nil).height
        let foot = out
        out = NSMutableAttributedString()
        add("", 1, on: max(1, room.height - tall - 16)) // 16 spare, or a rounding sends the name to a sheet of its own
        out.append(foot)
        return done + [out]
    }

    /// Who is in the book, as the web titles it: "Rose", "Rose, Daniel", "Rose, Daniel, Mei and others".
    static func title(_ pages: [BookPage]) -> String {
        var names: [String] = []
        for p in pages where !names.contains(p.toName.fenced) { names.append(p.toName.fenced) }
        return names.count <= 3 ? names.joined(separator: ", ") : names.prefix(3).joined(separator: ", ") + " and others"
    }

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
    static func pdf(_ pages: [BookPage]) -> Data {
        let renderer = BookRenderer(pages)
        // ponytail: the page size is set by key, as there is no public way to lay a renderer out off a printer.
        renderer.setValue(paper, forKey: "paperRect")
        renderer.setValue(paper, forKey: "printableRect")
        let pdf = NSMutableData()
        UIGraphicsBeginPDFContextToData(pdf, paper, nil)
        for i in 0..<renderer.numberOfPages {
            UIGraphicsBeginPDFPage()
            renderer.drawPage(at: i, in: UIGraphicsGetPDFContextBounds())
        }
        UIGraphicsEndPDFContext()
        return pdf as Data
    }
}

/// The book's sheets. The foot of the cover carries the mark and the name;
/// the foot of every other sheet, its number.
final class BookRenderer: UIPrintPageRenderer {
    init(_ pages: [BookPage]) {
        super.init()
        footerHeight = Book.insets.bottom
        for sheet in Book.sheets(pages) {
            let f = UISimpleTextPrintFormatter(attributedText: sheet)
            f.perPageContentInsets = UIEdgeInsets(top: Book.insets.top, left: Book.insets.left, bottom: 0, right: Book.insets.right)
            addPrintFormatter(f, startingAtPageAt: 0)
        }
    }

    /// Each piece begins where the one before it ended; how long each runs is known only once the paper is.
    override var numberOfPages: Int {
        var at = 0
        for f in printFormatters ?? [] { f.startPage = at; at += f.pageCount }
        return at
    }

    override func drawFooterForPage(at page: Int, in rect: CGRect) {
        func font(_ name: String, _ size: CGFloat) -> UIFont { UIFont(name: name, size: size) ?? .systemFont(ofSize: size) }
        guard page > 0 else {
            // The cover's foot: the mark at 22 points and the name, standing on the bottom margin.
            let name = NSAttributedString(string: "Heirloom", attributes: [.font: font("Fraunces", 18), .kern: -0.18, .foregroundColor: VoiceShape.inkColour])
            let mark: CGFloat = 22, gap: CGFloat = 8, size = name.size()
            let x = rect.midX - (mark + gap + size.width) / 2, y = rect.minY - size.height
            Book.mark(dot: VoiceShape.inkColour)?.draw(in: CGRect(x: x, y: y + (size.height - mark) / 2, width: mark, height: mark))
            name.draw(at: CGPoint(x: x + mark + gap, y: y))
            return
        }
        let number = NSAttributedString(string: "\(page + 1)", attributes: [.font: font("SourceSerif4-Regular", 9), .foregroundColor: VoiceShape.inkColour])
        number.draw(at: CGPoint(x: rect.midX - number.size().width / 2, y: rect.midY - number.size().height / 2))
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
                    Text("There are no answers to print yet. When someone answers a question you asked, it will appear here as a page of your book.")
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
                    Text("Where an answer was spoken, a code beside it plays the recording. Point a phone camera at it. Anyone with this book can listen, so mind who you give it to.")
                        .font(Deep.body()).foregroundStyle(Deep.boneDim)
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
                        Text(r.name.fenced + BookPage.line(r)).font(Deep.body()).foregroundStyle(Deep.bone).padding(.leading, 14)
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
                    replies: s.replies.map { ($0.name, $0.body) }))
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
