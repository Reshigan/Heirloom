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
    /// The spoken answer written down: what is kept, and what is being edited.
    @State private var words: String?
    @State private var draft: String?
    @State private var writing = false
    @State private var wordsNote: String?
    @StateObject private var player = RecordingPlayer()

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                // The answer arrives: their name first, alone; then the rest.
                Text(ask.toName).font(Deep.display(44)).foregroundStyle(Deep.bone).padding(.top, 24).heading().rise()
                Text("Answered \(Book.day(ask.answeredAt ?? ""))").font(Deep.label).tracking(2).textCase(.uppercase)
                    .foregroundStyle(Deep.warm).rise(1)
                Text(ask.question).font(Deep.body(19)).foregroundStyle(Deep.boneDim).lineSpacing(4).rise(2)

                if loading { ProgressHair() }
                if let error { Text(error).font(Deep.body(17)).foregroundStyle(Deep.warm) }

                if let answerText {
                    Text(answerText).font(Deep.body(21)).foregroundStyle(Deep.bone).lineSpacing(8).textSelection(.enabled)
                        .padding(.top, 8).rise(3)
                }
                if hasAudio { recording.padding(.top, 8).rise(3).animation(Deep.swap, value: player.state) }
                if hasAudio, !loading, error == nil { written }

                ForEach(Array(replies.enumerated()), id: \.offset) { _, r in
                    (Text(r.name + ": ").foregroundColor(Deep.warm) + Text(r.body))
                        .font(Deep.body(18)).foregroundStyle(Deep.bone)
                        .padding(.leading, 14)
                        .overlay(alignment: .leading) { Rectangle().fill(Deep.bone.opacity(0.3)).frame(width: 1) }
                }

                if !loading, error == nil {
                    Field(label: "Say something back to \(ask.toName)") {
                        TextField("", text: $replyBody, axis: .vertical).lineLimit(1...5)
                            .onChange(of: replyBody) { _, v in if v.utf16.count > 500 { replyBody = v.capped(500) } }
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
        .onChange(of: error) { _, now in Deep.announce(now) }
        .onChange(of: player.state) { _, now in if case .failed(let m) = now { Deep.announce(m) } }
    }

    /// The words under the recording: shown, being written, or being corrected.
    @ViewBuilder private var written: some View {
        if let text = draft {
            Field(label: "\(ask.toName)'s words") {
                TextField("", text: Binding(get: { text }, set: { draft = $0.capped(Scribe.limit) }), axis: .vertical).lineLimit(3...14)
            }
            Button("Keep these words") { Task { await keepWords() } }.buttonStyle(PrimaryButton()).disabled(writing)
            Button("Not now") { draft = nil; wordsNote = nil }.buttonStyle(QuietButton(color: Deep.boneDim))
        } else if let words {
            Text("Written down on this phone").font(Deep.label).tracking(2).textCase(.uppercase).foregroundStyle(Deep.boneDim)
            Text(words).font(Deep.body(19)).foregroundStyle(Deep.bone).lineSpacing(7).textSelection(.enabled)
            Button("Correct the words") { draft = words }.buttonStyle(QuietButton(color: Deep.boneDim))
        } else {
            if writing { ProgressHair() }
            Button("Write it down") { Task { await writeDown() } }.buttonStyle(QuietButton(color: Deep.warm)).disabled(writing)
            Text("Done on this phone. The recording is not sent anywhere.").font(Deep.body(15)).foregroundStyle(Deep.boneDim)
        }
        if let wordsNote { Text(wordsNote).font(Deep.body(16)).foregroundStyle(Deep.warm) }
    }

    private func writeDown() async {
        guard let key = ask.key else { return }
        writing = true
        wordsNote = nil
        defer { writing = false }
        do {
            let audio = try AskCrypto.open(try await API.shared.sealedAudio(ask.token), key: key)
            draft = try await Scribe.write(audio: audio, type: audioType)
        } catch is APIError {
            wordsNote = "The recording could not be loaded. Please check your connection and try again."
        } catch Scribe.Failure.notAllowed {
            wordsNote = "Heirloom is not allowed to use speech recognition. You can allow it in Settings, or type the words here."
            draft = ""
        } catch {
            // No on-device recogniser, a format it cannot read, or nothing heard.
            wordsNote = "This phone cannot write this recording down by itself. You can type the words here."
            draft = ""
        }
        Deep.announce(wordsNote)
    }

    private func keepWords() async {
        guard let key = ask.key, let text = draft?.trimmingCharacters(in: .whitespacesAndNewlines) else { return }
        writing = true
        defer { writing = false }
        do {
            try await API.shared.saveTranscript(ask.id, sealed: text.isEmpty ? nil : try AskCrypto.sealText(text, key: key))
            words = text.isEmpty ? nil : text
            draft = nil
            wordsNote = nil
        } catch {
            wordsNote = "The words were not kept. Please try again."
            Deep.announce(wordsNote)
        }
    }

    @ViewBuilder private var recording: some View {
        switch player.state {
        case .idle, .loading:
            if player.state == .loading { ProgressHair() }
            Button("Listen to the answer") { Task { await player.load(token: ask.token, key: ask.key, type: audioType) } }
                .buttonStyle(PrimaryButton())
                .disabled(player.state == .loading)
        case .ready:
            VoiceLine(player: player)
            Button(player.playing ? "Pause" : "Play") { player.toggle() }.buttonStyle(PrimaryButton())
        case .failed(let message):
            Text(message).font(Deep.body(17)).foregroundStyle(Deep.warm)
            // Never a dead end: the link plays in the browser.
            if let link = ask.link {
                Link("Open in Safari", destination: link).buttonStyle(PrimaryButton())
            }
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
            words = try sealed.transcript.map { try AskCrypto.openText($0, key: key) }
            if answerText != nil { Deep.haptic(.soft) }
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
    /// How loud each slice of the recording was, 0...1, filled in as it plays.
    @Published var levels = [CGFloat](repeating: 0, count: RecordingPlayer.bars)
    static let bars = 56
    private var lastBar = 0
    var duration: TimeInterval { player?.duration ?? 0 }
    var elapsed: TimeInterval { player?.currentTime ?? 0 }

    private var player: AVAudioPlayer?
    private var closed = false
    private var ticker: Timer?

    func load(token: String, key: String?, type: String?) async {
        guard let key else { return }
        state = .loading
        do {
            closed = false
            let audio = try AskCrypto.open(try await API.shared.sealedAudio(token), key: key)
            // The member may have left while it downloaded: do not start playing to nobody.
            guard !closed else { state = .idle; return }
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
            try AVAudioSession.sharedInstance().setActive(true)
            // ponytail: AVAudioPlayer reads what iPhones record (audio/mp4)
            // but not the WebM/Opus that Android Chrome records. Add an Opus
            // decoder, or have the web answer page record AAC everywhere.
            guard let p = try? AVAudioPlayer(data: audio) else {
                state = .failed(type?.contains("webm") == true
                    ? "This recording was made on a phone whose format this app cannot play yet."
                    : "This recording could not be played.")
                return
            }
            p.delegate = self
            p.isMeteringEnabled = true
            player = p
            state = .ready
            Deep.haptic(.soft)
            toggle(quiet: true)
        } catch is APIError {
            state = .failed("The recording could not be fetched. Please check your connection.")
        } catch {
            state = .failed("This recording could not be opened on this device.")
        }
    }

    func toggle(quiet: Bool = false) {
        guard let player else { return }
        if !quiet { Deep.haptic(.light) }
        if player.isPlaying {
            player.pause()
        } else {
            player.play()
            ticker?.invalidate()
            ticker = Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { [weak self] _ in
                Task { @MainActor in self?.tick() }
            }
        }
        playing = player.isPlaying
    }

    private func tick() {
        guard let p = player else { return }
        // A phone call or another app can stop the player without telling us.
        guard p.isPlaying else {
            playing = false
            ticker?.invalidate()
            return
        }
        guard p.duration > 0 else { return }
        progress = p.currentTime / p.duration
        // The voice line is the real sound: -50 dB and below is silence, 0 dB is full.
        p.updateMeters()
        let level = CGFloat(max(0, min(1, (p.averagePower(forChannel: 0) + 50) / 50)))
        // Short recordings pass several bars between ticks: fill every bar crossed.
        let i = min(Self.bars - 1, Int(progress * Double(Self.bars)))
        for bar in min(lastBar, i)...i { levels[bar] = max(levels[bar], level) }
        lastBar = i + 1 < Self.bars ? i + 1 : i
    }

    func seek(to fraction: Double) {
        guard let p = player, p.duration > 0 else { return }
        p.currentTime = max(0, min(1, fraction)) * p.duration
        progress = p.currentTime / p.duration
        lastBar = min(Self.bars - 1, Int(progress * Double(Self.bars)))
    }

    func close() {
        closed = true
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
            self.lastBar = 0
            self.ticker?.invalidate()
        }
    }
}

/// The recording as a line of bars drawn from its own sound as it plays.
/// Drag along it to move through the recording.
struct VoiceLine: View {
    @ObservedObject var player: RecordingPlayer

    private func clock(_ t: TimeInterval) -> String { String(format: "%d:%02d", Int(t) / 60, Int(t) % 60) }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            GeometryReader { space in
                HStack(alignment: .center, spacing: 2) {
                    ForEach(0..<RecordingPlayer.bars, id: \.self) { i in
                        Capsule()
                            .fill(Double(i) / Double(RecordingPlayer.bars) < player.progress ? Deep.warm : Deep.bone.opacity(0.4))
                            .frame(height: 3 + player.levels[i] * 45)
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
                }
                .animation(.easeOut(duration: 0.12), value: player.levels)
                .contentShape(Rectangle())
                // A tap or a sideways drag moves through the recording; a
                // vertical drag is left to the page so it still scrolls.
                .onTapGesture { at in player.seek(to: at.x / max(1, space.size.width)) }
                .gesture(DragGesture(minimumDistance: 12).onChanged { g in
                    if abs(g.translation.width) > abs(g.translation.height) {
                        player.seek(to: g.location.x / max(1, space.size.width))
                    }
                })
            }
            .frame(height: 48)
            Text("\(clock(player.elapsed)) / \(clock(player.duration))")
                .font(Deep.label).foregroundStyle(Deep.boneDim).monospacedDigit()
        }
        .accessibilityElement()
        .accessibilityLabel("Position in the recording")
        .accessibilityValue("\(clock(player.elapsed)) of \(clock(player.duration))")
        .accessibilityAdjustableAction { direction in
            player.seek(to: player.progress + (direction == .increment ? 0.1 : -0.1))
        }
    }
}
