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
        add("Our family's answers", 26, before: 120)
        add(names(pages), 13, italic: true, grey: true)
        add("\(count(pages)), collected up to \(day(pages.last?.answeredAt ?? "")).", 11, grey: true)
        if pages.contains(where: { $0.listenLink != nil }) {
            add("Where an answer was spoken, a code beside it plays the recording. Point a phone camera at it. Each code is also the key to that recording, so keep this book in the family.", 11, grey: true)
        }
        for p in pages {
            add(p.question, 17, before: 28)
            add("\(p.toName), \(day(p.answeredAt))", 13, italic: true, grey: true)
            if let t = p.answerText { add(t, 13) }
            if let t = p.transcript { add(t, 13) }
            if let link = p.listenLink, let png = qrPNG(link.absoluteString), let image = UIImage(data: png) {
                let code = NSTextAttachment()
                code.image = image
                code.bounds = CGRect(x: 0, y: 0, width: 110, height: 110)
                out.append(NSAttributedString(attachment: code))
                out.append(NSAttributedString(string: "\n"))
                add(p.transcript == nil ? "\(p.toName) answered this out loud. Scan to listen." : "These are \(p.toName)'s spoken words. Scan to listen.", 11, grey: true)
            }
            for r in p.replies { add("\(r.name): \(r.body)", 12, indent: 14) }
        }
        return out
    }

    /// Who is in the book: "Gogo, Grandpa Joe, Aunt Lindiwe and others".
    static func names(_ pages: [BookPage]) -> String {
        var names: [String] = []
        for p in pages where !names.contains(p.toName) { names.append(p.toName) }
        return names.count <= 3 ? names.joined(separator: ", ") : names.prefix(3).joined(separator: ", ") + " and others"
    }

    static func count(_ pages: [BookPage]) -> String { "\(pages.count) \(pages.count == 1 ? "answer" : "answers")" }

    static func formatter(_ pages: [BookPage]) -> UIPrintFormatter {
        let f = UISimpleTextPrintFormatter(attributedText: text(pages))
        f.perPageContentInsets = UIEdgeInsets(top: 54, left: 54, bottom: 54, right: 54)
        return f
    }
}

/// The answers as a book: read here, print, or save as a PDF. Built on this device.
struct BookView: View {
    @EnvironmentObject private var model: AppModel
    @State private var pages: [BookPage] = []
    @State private var loading = true
    @State private var failed = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                BackButton()
                if pages.isEmpty {
                    Text("Our family's answers").font(Deep.display(32)).foregroundStyle(Deep.bone).heading()
                }
                if loading { ProgressHair() }
                if failed {
                    Text("The answers could not be loaded. Please check your connection and try again.")
                        .font(Deep.body(17)).foregroundStyle(Deep.warm)
                } else if !loading, pages.isEmpty {
                    Text("There are no answers yet. When someone answers a question you asked, it will appear here as a page of your book.")
                        .font(Deep.body(17)).foregroundStyle(Deep.boneDim)
                }
                if !pages.isEmpty {
                    // The cover, before the pages: what the family will hold.
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Our family's answers").font(Deep.display(40)).foregroundStyle(Deep.bone).heading()
                        Spacer(minLength: 72)
                        Text(Book.names(pages)).font(Deep.italic(19)).foregroundStyle(Deep.bone)
                        Text(Book.count(pages)).font(Deep.label).tracking(2).textCase(.uppercase).foregroundStyle(Deep.boneDim)
                    }
                    .padding(24)
                    .frame(maxWidth: 420, minHeight: 320, alignment: .topLeading)
                    .overlay(Rectangle().stroke(Deep.bone.opacity(0.3), lineWidth: 1))
                    .accessibilityElement(children: .combine)
                    .rise()
                    Button("Print the book") { printBook() }.buttonStyle(PrimaryButton())
                    Text("Scan a code to hear the voice. Keep the book in the family.")
                        .font(Deep.body(16)).foregroundStyle(Deep.boneDim).padding(.bottom, 24)
                }
                ForEach(pages) { p in
                    VStack(alignment: .leading, spacing: 6) {
                        Text(p.question).font(Deep.display(22)).foregroundStyle(Deep.bone)
                        Text("\(p.toName), \(Book.day(p.answeredAt))").font(Deep.italic(16)).foregroundStyle(Deep.boneDim)
                        if let t = p.answerText ?? p.transcript { Text(t).font(Deep.body(18)).foregroundStyle(Deep.bone).lineSpacing(5) }
                        if p.listenLink != nil {
                            Text("\(p.toName) answered this out loud.").font(Deep.body(16)).foregroundStyle(Deep.boneDim)
                        }
                        ForEach(Array(p.replies.enumerated()), id: \.offset) { _, r in
                            (Text(r.name + ": ").foregroundColor(Deep.boneDim) + Text(r.body)).font(Deep.body(16)).foregroundStyle(Deep.bone)
                        }
                    }
                    .padding(.vertical, 10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .overlay(alignment: .top) { Rectangle().fill(Deep.rule).frame(height: 1) }
                }
            }
            .deepPage()
            .padding(.bottom, 48)
        }
        .deepScreen()
        .task { await load() }
    }

    private func load() async {
        defer { loading = false }
        // Oldest first, as a book reads. ponytail: one request per answer, in
        // turn; fetch together if a family ever has hundreds.
        for ask in model.asks.reversed() where ask.answeredAt != nil {
            guard let key = ask.key else { continue }
            do {
                let s = try await API.shared.publicAsk(ask.token)
                pages.append(BookPage(
                    id: ask.id, question: ask.question, toName: ask.toName, answeredAt: s.answeredAt ?? "",
                    answerText: try s.answerText.map { try AskCrypto.openText($0, key: key) },
                    transcript: try s.transcript.map { try AskCrypto.openText($0, key: key) },
                    listenLink: s.hasAudio ? ask.link : nil,
                    replies: try s.replies.map { (try AskCrypto.openText($0.name, key: key), try AskCrypto.openText($0.body, key: key)) }))
            } catch is APIError {
                // No partial book: a short one would print as if it were whole.
                failed = true
                pages = []
                return
            } catch { continue } // sealed with another key: leave it out
        }
    }

    private func printBook() {
        let c = UIPrintInteractionController.shared
        c.printInfo = UIPrintInfo(dictionary: nil)
        c.printInfo?.jobName = "Our family's answers"
        c.printFormatter = Book.formatter(pages)
        c.present(animated: true)
    }
}
