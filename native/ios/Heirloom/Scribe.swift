import Foundation
import Speech

/// Writes a spoken answer down, on this phone only. The recording is never
/// sent to Apple or anyone else: if the phone cannot do it by itself, we say
/// so and the member types the words by hand.
enum Scribe {
    enum Failure: Error { case unavailable, notAllowed, nothingHeard }

    /// The longest transcript the server keeps, in UTF-16 units.
    static let limit = 6000

    static func write(audio: Data, type: String?) async throws -> String {
        guard let recogniser = SFSpeechRecognizer(locale: .current) ?? SFSpeechRecognizer(),
              recogniser.isAvailable, recogniser.supportsOnDeviceRecognition else { throw Failure.unavailable }
        let allowed = await withCheckedContinuation { done in
            SFSpeechRecognizer.requestAuthorization { done.resume(returning: $0 == .authorized) }
        }
        guard allowed else { throw Failure.notAllowed }

        // The recogniser reads from a file. It is written protected, inside the
        // app's own temporary folder, and removed as soon as the words are back.
        let ext = (type ?? "").contains("wav") ? "wav" : "m4a"
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).\(ext)")
        try audio.write(to: file, options: [.atomic, .completeFileProtection])
        defer { try? FileManager.default.removeItem(at: file) }

        let request = SFSpeechURLRecognitionRequest(url: file)
        request.requiresOnDeviceRecognition = true
        request.shouldReportPartialResults = false
        request.addsPunctuation = true

        let words: String = try await withCheckedThrowingContinuation { done in
            var finished = false
            recogniser.recognitionTask(with: request) { result, error in
                guard !finished else { return }
                if let result, result.isFinal {
                    finished = true
                    done.resume(returning: result.bestTranscription.formattedString)
                } else if let error {
                    finished = true
                    done.resume(throwing: error)
                }
            }
        }
        let trimmed = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { throw Failure.nothingHeard }
        return trimmed.capped(limit)
    }
}
