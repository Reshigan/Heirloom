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

    /// The same, a piece at a time: the cover, each answer, the last page.
    /// Each piece starts a new sheet of paper.
    static func sheets(_ pages: [BookPage]) -> [NSAttributedString] {
        var out = NSMutableAttributedString()
        var done: [NSAttributedString] = []
        func add(_ s: String, _ size: CGFloat, italic: Bool = false, bold: Bool = false, grey: Bool = false,
                 before: CGFloat = 0, indent: CGFloat = 0, centred: Bool = false) {
            let para = NSMutableParagraphStyle()
            para.alignment = centred ? .center : .natural
            para.paragraphSpacingBefore = before
            para.paragraphSpacing = 6
            para.lineSpacing = 3
            para.firstLineHeadIndent = indent
            para.headIndent = indent
            let name = size >= 17 ? "Fraunces" : italic ? "SourceSerif4-It" : "SourceSerif4-Regular"
            out.append(NSAttributedString(string: s + "\n", attributes: [
                .font: UIFont(name: name, size: size) ?? .systemFont(ofSize: size),
                .foregroundColor: grey ? UIColor(white: 0.33, alpha: 1) : VoiceShape.inkColour,
                .paragraphStyle: para,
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
            line.addAttribute(.paragraphStyle, value: para, range: NSRange(location: 0, length: line.length))
            out.append(line)
        }
        /// What follows starts a new sheet.
        func turn() { done.append(out); out = NSMutableAttributedString() }
        // The cover: the first voice in the book, centred, and the name under it.
        // `BookRenderer` sets the mark and "Heirloom" at its foot. Nothing is under 12 points.
        add("", 12, before: 60)
        picture([VoiceShape.ink(pages.lazy.compactMap(\.levels).first(where: { VoiceShape.has($0) }), size: 300, cover: true)], 300, centred: true)
        add(title(pages), 30, before: 28, centred: true)
        if names(pages) != title(pages) { add(names(pages), 13, italic: true, grey: true, centred: true) }
        // One answer to a page, the question at its top.
        for p in pages {
            turn()
            add(p.question, 20)
            add("\(p.toName.fenced), \(day(p.answeredAt))", 13, italic: true, grey: true)
            if let t = p.answerText { add(t, 13, before: 10) }
            if let t = p.transcript { add(t, 13, before: 10) }
            if let link = p.listenLink, let png = qrPNG(link.absoluteString), let code = UIImage(data: png) {
                add("", 12, before: 6)
                // A recording that came with no levels is drawn as the dot alone.
                picture([VoiceShape.ink(p.levels, size: 110), code], 110)
                add(p.transcript == nil ? "\(p.toName.fenced) answered this out loud. Scan to listen." : "These are \(p.toName.fenced)’s spoken words. Scan to listen.", 12, grey: true)
            }
            for r in p.replies { add(r.name.fenced + BookPage.line(r), 12, before: 6, indent: 14) }
        }
        // The last page says what the book is.
        turn()
        add("\(count(pages)), collected up to \(day(pages.last?.answeredAt ?? "")).", 12, grey: true)
        if pages.contains(where: { $0.listenLink != nil }) {
            add("Where an answer was spoken, a code beside it plays the recording. Point a phone camera at it. Anyone with this book can listen, so mind who you give it to.", 12, grey: true, before: 6)
        }
        add("Heirloom", 24, before: 18)
        return done + [out]
    }

    private static func everyone(_ pages: [BookPage]) -> [String] {
        var names: [String] = []
        for p in pages where !names.contains(p.toName.fenced) { names.append(p.toName.fenced) }
        return names
    }
    /// One person's book is titled with their name and nothing else.
    static func title(_ pages: [BookPage]) -> String {
        let names = everyone(pages)
        return names.count == 1 ? names[0] : "In their own words"
    }
    /// Who is in the book: "Rose, Daniel, Mei and others".
    static func names(_ pages: [BookPage]) -> String {
        let names = everyone(pages)
        return names.count <= 3 ? names.joined(separator: ", ") : names.prefix(3).joined(separator: ", ") + " and others"
    }

    static func count(_ pages: [BookPage]) -> String { "\(pages.count) \(pages.count == 1 ? "answer" : "answers")" }


    /// The mark in one colour, for paper.
    /// Filled through its own outline here: a tinted image prints as a solid square.
    static let inkMark = UIImage(named: "MarkSmall").map { mark in
        UIGraphicsImageRenderer(size: mark.size).image { c in
            mark.draw(at: .zero)
            VoiceShape.inkColour.setFill()
            c.fill(CGRect(origin: .zero, size: mark.size), blendMode: .sourceIn)
        }
    }
}

/// The book's sheets. The foot of the cover carries the mark and the name;
/// the foot of every other sheet, its number.
final class BookRenderer: UIPrintPageRenderer {
    init(_ pages: [BookPage]) {
        super.init()
        footerHeight = 54
        for sheet in Book.sheets(pages) {
            let f = UISimpleTextPrintFormatter(attributedText: sheet)
            f.perPageContentInsets = UIEdgeInsets(top: 54, left: 54, bottom: 18, right: 54)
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
            let name = NSAttributedString(string: "Heirloom", attributes: [.font: font("Fraunces", 24), .kern: -0.24, .foregroundColor: VoiceShape.inkColour])
            let mark: CGFloat = 21, gap: CGFloat = 8, size = name.size()
            let x = rect.midX - (mark + gap + size.width) / 2, y = rect.minY + 8
            Book.inkMark?.draw(in: CGRect(x: x, y: y + (size.height - mark) / 2, width: mark, height: mark))
            name.draw(at: CGPoint(x: x + mark + gap, y: y))
            return
        }
        let number = NSAttributedString(string: "\(page + 1)", attributes: [.font: font("SourceSerif4-Regular", 9), .foregroundColor: VoiceShape.inkColour])
        number.draw(at: CGPoint(x: rect.midX - number.size().width / 2, y: rect.minY + 14))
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
                        Image(uiImage: VoiceShape.ink(pages.lazy.compactMap(\.levels).first(where: { VoiceShape.has($0) }), size: 200, cover: true))
                            .resizable().scaledToFit().accessibilityHidden(true)
                        Text(Book.title(pages)).font(Deep.display(30)).foregroundStyle(Deep.ground)
                            .multilineTextAlignment(.center).lineLimit(3).minimumScaleFactor(0.4).heading()
                        Spacer(minLength: 0)
                        HStack(spacing: 6) {
                            Image("MarkSmall").renderingMode(.template).resizable().interpolation(.high).frame(width: 21, height: 21)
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
                    if Book.names(pages) != Book.title(pages) {
                        Text(Book.names(pages)).font(Deep.italic(19)).foregroundStyle(Deep.bone)
                    }
                    Text("\(Book.count(pages)), collected up to \(Book.day(pages.last?.answeredAt ?? "")).").font(Deep.body()).foregroundStyle(Deep.boneDim)
                    Button("Print, or save as PDF") { printBook() }.buttonStyle(BigButton(filled: true))
                    Text("Where an answer was spoken, a code beside it plays the recording. Anyone with this book can listen, so mind who you give it to.")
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
        c.printPageRenderer = BookRenderer(pages)
        c.present(animated: true)
    }
}
