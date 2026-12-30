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
    /// `water`: the member's water today, as the plate the book opens with.
    static func text(_ pages: [BookPage], water: UIImage? = nil) -> NSAttributedString {
        let out = NSMutableAttributedString()
        func add(_ s: String, _ size: CGFloat, italic: Bool = false, bold: Bool = false, grey: Bool = false,
                 before: CGFloat = 0, indent: CGFloat = 0) {
            let para = NSMutableParagraphStyle()
            para.paragraphSpacingBefore = before
            para.paragraphSpacing = 6
            para.lineSpacing = 3
            para.firstLineHeadIndent = indent
            para.headIndent = indent
            let name = size >= 17 ? "Fraunces" : italic ? "SourceSerif4-It" : "SourceSerif4-Regular"
            out.append(NSAttributedString(string: s + "\n", attributes: [
                .font: UIFont(name: name, size: size) ?? .systemFont(ofSize: size),
                .foregroundColor: grey ? UIColor(white: 0.33, alpha: 1) : UIColor(white: 0.07, alpha: 1),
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
        if let water {
            let a = NSTextAttachment()
            a.image = water
            a.bounds = CGRect(x: 0, y: 0, width: 420, height: 280)
            out.append(NSAttributedString(attachment: a))
            out.append(NSAttributedString(string: "\n"))
            add("Your water on \(Date().formatted(date: .long, time: .omitted)). It is made from these answers, and no other book has it.", 11, italic: true, grey: true)
        } else {
            // Without it, the cover wears the first voice in the book.
            picture([VoiceShape.ink(pages.lazy.compactMap(\.levels).first, size: 300)], 300, centred: true)
        }
        add(title(pages), 26, before: 32)
        add(names(pages), 13, italic: true, grey: true)
        add("\(count(pages)), collected up to \(day(pages.last?.answeredAt ?? "")).", 11, grey: true)
        if pages.contains(where: { $0.listenLink != nil }) {
            add("Where an answer was spoken, a code beside it plays the recording. Point a phone camera at it. Anyone with this book can listen, so mind who you give it to.", 11, grey: true)
        }
        for p in pages {
            add(p.question, 17, before: 28)
            add("\(p.toName.fenced), \(day(p.answeredAt))", 13, italic: true, grey: true)
            if let t = p.answerText { add(t, 13) }
            if let t = p.transcript { add(t, 13) }
            if let link = p.listenLink, let png = qrPNG(link.absoluteString), let code = UIImage(data: png) {
                picture([VoiceShape.ink(p.levels, size: 110), code], 110)
                add(p.transcript == nil ? "\(p.toName.fenced) answered this out loud. Scan to listen." : "These are \(p.toName.fenced)’s spoken words. Scan to listen.", 11, grey: true)
            }
            for r in p.replies { add(r.name.fenced + BookPage.line(r), 12, indent: 14) }
        }
        return out
    }

    private static func everyone(_ pages: [BookPage]) -> [String] {
        var names: [String] = []
        for p in pages where !names.contains(p.toName.fenced) { names.append(p.toName.fenced) }
        return names
    }
    static func title(_ pages: [BookPage]) -> String {
        let names = everyone(pages)
        return names.count == 1 ? "\(names[0]), in their own words" : "In their own words"
    }
    /// Who is in the book: "Rose, Daniel, Mei and others".
    static func names(_ pages: [BookPage]) -> String {
        let names = everyone(pages)
        return names.count <= 3 ? names.joined(separator: ", ") : names.prefix(3).joined(separator: ", ") + " and others"
    }

    static func count(_ pages: [BookPage]) -> String { "\(pages.count) \(pages.count == 1 ? "answer" : "answers")" }

    static func formatter(_ pages: [BookPage], water: UIImage? = nil) -> UIPrintFormatter {
        let f = UISimpleTextPrintFormatter(attributedText: text(pages, water: water))
        f.perPageContentInsets = UIEdgeInsets(top: 54, left: 54, bottom: 54, right: 54)
        return f
    }
}

/// The answers as a book: read here, print, or save as a PDF. Built on this device.
struct BookView: View {
    @State private var plate: UIImage?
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
                        .font(Deep.body()).foregroundStyle(Deep.warm)
                } else if !loading, pages.isEmpty {
                    Text("There are no answers to print yet. When someone answers a question you asked, it will appear here as a page of your book.")
                        .font(Deep.body()).foregroundStyle(Deep.bone)
                }
                if !pages.isEmpty {
                    // The cover, before the pages: what the family will hold.
                    VStack(alignment: .leading, spacing: 10) {
                        if let plate {
                            Image(uiImage: plate).resizable().aspectRatio(1.5, contentMode: .fit).accessibilityHidden(true)
                            Text("Your water today. No other book has it.").font(Deep.body()).foregroundStyle(Deep.boneDim)
                        } else {
                            VoiceShapeView(levels: pages.lazy.compactMap(\.levels).first)
                        }
                        Text(Book.title(pages)).font(Deep.display(36)).foregroundStyle(Deep.bone).heading()
                        Text(Book.names(pages)).font(Deep.italic(19)).foregroundStyle(Deep.bone)
                        Text("\(Book.count(pages)), collected up to \(Book.day(pages.last?.answeredAt ?? "")).").font(Deep.body()).foregroundStyle(Deep.boneDim)
                    }
                    .padding(24)
                    .overlay(Rectangle().strokeBorder(Deep.bone.opacity(0.3), lineWidth: 1))
                    .rise()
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
        plate = WaterView.picture()
    }

    private func printBook() {
        let c = UIPrintInteractionController.shared
        c.printInfo = UIPrintInfo(dictionary: nil)
        c.printInfo?.jobName = Book.title(pages)
        c.printFormatter = Book.formatter(pages, water: plate)
        c.present(animated: true)
    }
}
