import AVFoundation
import SwiftUI

/// One answered question: the words or the recording, and the family's replies.
struct AnswerView: View {
    @EnvironmentObject private var model: AppModel
    let ask: Ask

    @State private var answerText: String?
    @State private var hasAudio = false
    @State private var audioType: String?
    @State private var replies: [(name: String, body: String)] = []
    @State private var loading = true
    @State private var error: String?
    @State private var replyBody = ""
    @State private var sending = false
    @StateObject private var player = RecordingPlayer()

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text("You asked \(ask.toName):").font(Deep.body(17)).foregroundStyle(Deep.boneDim).padding(.top, 16)
                Text(ask.question).font(Deep.display(28)).foregroundStyle(Deep.bone)

                if loading { ProgressHair() }
                if let error { Text(error).font(Deep.body(17)).foregroundStyle(Deep.warm) }

                if let answerText {
                    Text(answerText).font(Deep.body(20)).foregroundStyle(Deep.bone).lineSpacing(7).textSelection(.enabled)
                }
                if hasAudio { recording }
                if !loading, error == nil {
                    Text(ask.toName).font(Deep.body(17)).italic().foregroundStyle(Deep.boneDim)
                }

                ForEach(Array(replies.enumerated()), id: \.offset) { _, r in
                    (Text(r.name + ": ").bold() + Text(r.body))
                        .font(Deep.body(18)).foregroundStyle(Deep.bone)
                        .padding(.leading, 14)
                        .overlay(alignment: .leading) { Rectangle().fill(Deep.bone.opacity(0.3)).frame(width: 1) }
                }

                if !loading, error == nil {
                    Field(label: "Say something back to \(ask.toName)") {
                        TextField("", text: $replyBody, axis: .vertical).lineLimit(1...5)
                            .onChange(of: replyBody) { _, v in if v.count > 500 { replyBody = String(v.prefix(500)) } }
                    }
                    if sending { ProgressHair() }
                    Button("Send reply") { Task { await sendReply() } }
                        .buttonStyle(PrimaryButton())
                        .disabled(replyBody.trimmingCharacters(in: .whitespaces).isEmpty || sending)
                }
            }
            .deepPage()
            .padding(.bottom, 48)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Deep.ground.ignoresSafeArea())
        .toolbarBackground(Deep.ground, for: .navigationBar)
        .task { await load() }
        .onDisappear { player.close() }
    }

    @ViewBuilder private var recording: some View {
        switch player.state {
        case .idle, .loading:
            if player.state == .loading { ProgressHair() }
            Button("Listen to the answer") { Task { await player.load(token: ask.token, key: ask.key, type: audioType) } }
                .buttonStyle(PrimaryButton())
                .disabled(player.state == .loading)
        case .ready:
            Button(player.playing ? "Pause" : "Play") { player.toggle() }.buttonStyle(PrimaryButton())
            ProgressView(value: player.progress).tint(Deep.warm)
                .accessibilityLabel("Position in the recording")
        case .failed(let message):
            Text(message).font(Deep.body(17)).foregroundStyle(Deep.warm)
        }
    }

    private func load() async {
        guard let key = ask.key else { return }
        defer { loading = false }
        do {
            let sealed = try await API.shared.publicAsk(ask.token)
            answerText = try sealed.answerText.map { try AskCrypto.openText($0, key: key) }
            hasAudio = sealed.hasAudio
            audioType = sealed.audioType
            replies = try sealed.replies.map {
                (try AskCrypto.openText($0.name, key: key), try AskCrypto.openText($0.body, key: key))
            }
        } catch is APIError {
            error = "The answer could not be loaded. Please check your connection and try again."
        } catch {
            self.error = "This answer could not be opened on this device."
        }
    }

    private func sendReply() async {
        guard let key = ask.key else { return }
        sending = true
        defer { sending = false }
        let body = replyBody.trimmingCharacters(in: .whitespaces)
        let name = model.firstName.isEmpty ? "Family" : model.firstName
        do {
            try await API.shared.reply(ask.token, sealedName: try AskCrypto.sealText(name, key: key),
                                       sealedBody: try AskCrypto.sealText(body, key: key))
            replies.append((name, body))
            replyBody = ""
            error = nil
        } catch {
            self.error = "Your reply did not send. Please try again."
        }
    }
}

/// Fetches the sealed recording, opens it in memory, and plays it. The
/// decrypted audio is never written to disk.
@MainActor
final class RecordingPlayer: NSObject, ObservableObject, AVAudioPlayerDelegate {
    enum State: Equatable { case idle, loading, ready, failed(String) }
    @Published var state: State = .idle
    @Published var playing = false
    @Published var progress: Double = 0

    private var player: AVAudioPlayer?
    private var ticker: Timer?

    func load(token: String, key: String?, type: String?) async {
        guard let key else { return }
        state = .loading
        do {
            let audio = try AskCrypto.open(try await API.shared.sealedAudio(token), key: key)
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
            try AVAudioSession.sharedInstance().setActive(true)
            // ponytail: AVAudioPlayer reads what iPhones record (audio/mp4)
            // but not the WebM/Opus that Android Chrome records. Add an Opus
            // decoder, or have the web answer page record AAC everywhere.
            guard let p = try? AVAudioPlayer(data: audio) else {
                state = .failed(type?.contains("webm") == true
                    ? "This recording was made on a phone whose format this app cannot play yet. Open the link in Safari to hear it."
                    : "This recording could not be played.")
                return
            }
            p.delegate = self
            player = p
            state = .ready
            toggle()
        } catch is APIError {
            state = .failed("The recording could not be fetched. Please check your connection.")
        } catch {
            state = .failed("This recording could not be opened on this device.")
        }
    }

    func toggle() {
        guard let player else { return }
        if player.isPlaying {
            player.pause()
        } else {
            player.play()
            ticker?.invalidate()
            ticker = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
                Task { @MainActor in
                    guard let self, let p = self.player, p.duration > 0 else { return }
                    self.progress = p.currentTime / p.duration
                }
            }
        }
        playing = player.isPlaying
    }

    func close() {
        ticker?.invalidate()
        player?.stop()
        player = nil
        playing = false
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in
            self.playing = false
            self.progress = 0
            self.ticker?.invalidate()
        }
    }
}
