import Foundation

/// Questions about the person being asked: cloudflare/shared/questions.json,
/// the same file the web reads.
///
/// Who someone is to you is guessed from what you call them, in many
/// languages, and only when the word means one thing. Otherwise the asker says.
enum Questions {
    struct Relation: Decodable, Identifiable {
        struct Question: Decodable { let q, next: String }
        let id, label: String
        let words: [String]
        let questions: [Question]
    }
    private struct File: Decodable { let relations: [Relation]; let neutralNext: String }

    // Part of the app itself: without it the build is broken, and the unit test says so first.
    private static let file = try! JSONDecoder().decode(
        File.self, from: Data(contentsOf: Bundle.main.url(forResource: "questions", withExtension: "json")!))
    static var relations: [Relation] { file.relations }

    static func guess(_ name: String) -> String? {
        let whole = Remembered.key(name)
        guard let first = whole.split(whereSeparator: \.isWhitespace).first.map(String.init) else { return nil }
        return relations.first { $0.words.contains(whole) || $0.words.contains(first) }?.id
    }

    static func about(_ id: String?) -> [String] {
        (relations.first { $0.id == id ?? "someone" } ?? relations[0]).questions.map(\.q)
    }

    /// What to ask next. The device knows the question and never the answer, so
    /// a follow-up is offered only for a question of ours sent as it was.
    /// Anything the asker wrote gets the one neutral line.
    static func next(after asked: String) -> String {
        relations.lazy.flatMap(\.questions).first { $0.q == asked }?.next ?? file.neutralNext
    }
    /// A question for someone who has answered before: the follow-up to their
    /// last one, or one they have not been asked. The web has the same rule.
    static func fresh(asked: [String], relation: String?) -> String {
        let follow = next(after: asked.first ?? "")
        let options = (follow == file.neutralNext ? [] : [follow]) + about(relation)
        return options.first { !asked.contains($0) } ?? follow
    }
}
