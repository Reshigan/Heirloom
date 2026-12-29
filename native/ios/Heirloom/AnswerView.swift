import AudioToolbox
import AVFoundation
import SwiftUI

/// One answered question, staged: the name, the question, one way to hear the
/// voice. Everything else waits until it has been heard.
struct AnswerView: View {
    @EnvironmentObject private var model: AppModel
    let ask: Ask

    @State private var answerText: String?
    @State private var hasAudio = false
    @State private var audioType: String?
    @State private var replies: [(name: String, body: String)] = []
    @State private var loading = true
    @State private var error: String?
    /// After the voice (or the words): the transcript, the replies, what to do next.
    @State private var settled = false
    @State private var replying = false
    @State private var replyBody = ""
    @State private var sending = false
    @FocusState private var replyFocused: Bool
    /// The spoken answer written down: what is kept, and what is being edited.
    @State private var words: String?
    @State private var draft: String?
    @State private var writing = false
    @State private var wordsNote: String?
    @StateObject private var player = RecordingPlayer()

    var body: some View {
        GeometryReader { space in
            let wide = space.size.width >= 840
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    BackButton()
                    // Tablets: the column sits in the optical top third, not against the top edge.
                    if wide { Color.clear.frame(height: space.size.height * 0.1) }
                    // The answer arrives: their name first, alone; then the rest.
                    Text(ask.toName)
                        .font(.custom("Fraunces", size: wide ? 96 : 64, relativeTo: .largeTitle)).tracking(wide ? -2 : -1)
                        .lineLimit(2).minimumScaleFactor(0.5)
                        .foregroundStyle(Deep.bone).heading().rise()
                    Text("Answered \(Book.day(ask.answeredAt ?? ""))").font(Deep.label).tracking(2).textCase(.uppercase)
                        .foregroundStyle(Deep.boneDim).rise(1)
                    Text(ask.question).font(Deep.body(21)).foregroundStyle(Deep.boneDim).lineSpacing(5).rise(2)

                    if loading { ProgressHair() }
                    if let error { Text(error).font(Deep.body(17)).foregroundStyle(Deep.warm) }

                    if let answerText {
                        Text(answerText).font(Deep.body(22)).foregroundStyle(Deep.bone).lineSpacing(8).textSelection(.enabled)
                            .padding(.top, 12).rise(3)
                    }
                    if hasAudio { recording.padding(.top, 12).rise(3).animation(Deep.swap, value: player.state) }

                    if settled, !loading, error == nil {
                        if hasAudio { written }
                        ForEach(Array(replies.enumerated()), id: \.offset) { _, r in
                            (Text(r.name + ": ").foregroundColor(Deep.boneDim) + Text(r.body))
                                .font(Deep.body(18)).foregroundStyle(Deep.bone)
                                .padding(.leading, 14)
                                .overlay(alignment: .leading) { Rectangle().fill(Deep.bone.opacity(0.3)).frame(width: 1) }
                        }
                        after.padding(.top, 12).rise(1)
                    }
                }
                .deepPage()
                .padding(.bottom, 48)
            }
        }
        .deepScreen()
        .task { await load() }
        .onDisappear { player.close() }
        .onChange(of: error) { _, now in Deep.announce(now) }
        .onChange(of: player.state) { _, now in
            if case .failed(let m) = now { Deep.announce(m); settled = true }
        }
        .onChange(of: player.started) { _, now in if now { model.markHeard(ask) } }
        // The voice stops; a breath; then what to do next rises.
        .task(id: player.playing) {
            guard player.started, !player.playing, !settled else { return }
            try? await Task.sleep(for: .seconds(1.4))
            if !Task.isCancelled { settled = true }
        }
    }

    /// Three quiet lines. The reply field opens in place of the first.
    @ViewBuilder private var after: some View {
        VStack(alignment: .leading, spacing: 0) {
            Rectangle().fill(Deep.rule).frame(height: 1).padding(.bottom, 12)
            if replying {
                Field(label: "Say something back to \(ask.toName)") {
                    TextField("", text: $replyBody, axis: .vertical).lineLimit(1...5).focused($replyFocused)
                        .onChange(of: replyBody) { _, v in if v.utf16.count > 500 { replyBody = v.capped(500) } }
                }
                if sending { ProgressHair() }
                Button("Send reply") { Task { await sendReply() } }
                    .buttonStyle(PrimaryButton())
                    .disabled(replyBody.trimmingCharacters(in: .whitespaces).isEmpty || sending)
                    .padding(.vertical, 16)
            } else {
                Button("Say something back") {
                    replying = true
                    replyFocused = true
                }
                .buttonStyle(QuietButton())
            }
            // The link carries the key: whoever gets it can hear the voice. That is the point.
            if let link = ask.link {
                ShareLink(item: "\(hasAudio ? "Listen to" : "Read what was said by") \(ask.toName): \(ask.question)\n\(link.absoluteString)") {
                    Text(hasAudio ? "Let the family hear this" : "Let the family read this")
                }
                .buttonStyle(QuietButton())
            }
            Button("Ask \(ask.toName) another question") { model.askAgain(ask.toName) }.buttonStyle(QuietButton())
        }
        .animation(Deep.swap, value: replying)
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
            Text("Written down on \(Deep.device)").font(Deep.label).tracking(2).textCase(.uppercase).foregroundStyle(Deep.boneDim)
            Text(words).font(Deep.body(19)).foregroundStyle(Deep.bone).lineSpacing(7).textSelection(.enabled)
            Button("Correct the words") { draft = words }.buttonStyle(QuietButton(color: Deep.boneDim))
        } else {
            if writing { ProgressHair() }
            VStack(alignment: .leading, spacing: 0) {
                Button("Write it down") { Task { await writeDown() } }.buttonStyle(QuietButton(color: Deep.boneDim)).disabled(writing)
                Text("Done on \(Deep.device). The recording is not sent anywhere.").font(Deep.body(15)).foregroundStyle(Deep.boneDim)
            }
        }
        if let wordsNote { Text(wordsNote).font(Deep.body(16)).foregroundStyle(Deep.warm) }
    }

    private func writeDown() async {
        guard let key = ask.key else { return }
        writing = true
        wordsNote = nil
        defer { writing = false }
        do {
            var audio = player.audio
            if audio == nil { audio = try AskCrypto.open(try await API.shared.sealedAudio(ask.token), key: key) }
            draft = try await Scribe.write(audio: audio ?? Data(), type: audioType)
        } catch is APIError {
            wordsNote = "The recording could not be loaded. Please check your connection and try again."
        } catch Scribe.Failure.notAllowed {
            wordsNote = "Heirloom is not allowed to use speech recognition. You can allow it in Settings, or type the words here."
            draft = ""
        } catch {
            // No on-device recogniser, a format it cannot read, or nothing heard.
            wordsNote = "\(Deep.Device) cannot write this recording down by itself. You can type the words here."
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

    /// One control. The first tap is the whole of it: the voice plays.
    @ViewBuilder private var recording: some View {
        if case .failed(let message) = player.state {
            Text(message).font(Deep.body(17)).foregroundStyle(Deep.warm)
            // Never a dead end: the link plays in the browser.
            if let link = ask.link {
                Link("Open in Safari", destination: link).buttonStyle(PrimaryButton())
            }
        } else {
            VoiceLine(player: player)
            if player.wanted, player.state == .loading { ProgressHair() }
            Button(player.playing ? "Pause" : "Listen") { player.listen() }
                .buttonStyle(PrimaryButton(filled: !player.started))
        }
    }

    private func load() async {
        guard let key = ask.key else { return }
        do {
            let sealed = try await API.shared.publicAsk(ask.token)
            answerText = try sealed.answerText.map { try AskCrypto.openText($0, key: key) }
            hasAudio = sealed.hasAudio
            audioType = sealed.audioType
            words = try sealed.transcript.map { try AskCrypto.openText($0, key: key) }
            replies = try sealed.replies.map {
                (try AskCrypto.openText($0.name, key: key), try AskCrypto.openText($0.body, key: key))
            }
            loading = false
            // Heard before: nothing is held back. New: the answer has the screen to itself first.
            settled = model.heard.contains(ask.id)
            if hasAudio {
                // Fetched now, so the voice's shape is on screen before Listen and the tap plays at once.
                await player.prepare(token: ask.token, key: key, type: audioType)
            } else {
                Deep.haptic(.soft)
                model.markHeard(ask)
                if !settled {
                    try? await Task.sleep(for: .seconds(1.4))
                    settled = true
                }
            }
        } catch is APIError {
            loading = false
            error = "The answer could not be loaded. Please check your connection and try again."
        } catch {
            loading = false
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
            replying = false
            error = nil
        } catch {
            self.error = "Your reply did not send. Please try again."
        }
    }
}

/// The shape of a recording: the loudest moment in each of a row of slices,
/// measured from the sound itself, in memory.
enum VoiceShape {
    /// Nil when the audio cannot be decoded here (WebM, or not audio at all).
    static let bars = 56

    static func peaks(_ audio: Data, bars: Int = VoiceShape.bars) -> [CGFloat]? {
        final class Source { let data: Data; init(_ d: Data) { data = d } }
        let source = Source(audio)
        var file: AudioFileID?
        guard AudioFileOpenWithCallbacks(
            Unmanaged.passUnretained(source).toOpaque(),
            { ctx, position, count, buffer, read in
                let data = Unmanaged<Source>.fromOpaque(ctx).takeUnretainedValue().data
                let from = Int(position), n = max(0, min(Int(count), data.count - from))
                if n > 0 { data.copyBytes(to: buffer.assumingMemoryBound(to: UInt8.self), from: from..<from + n) }
                read.pointee = UInt32(n)
                return noErr
            },
            nil,
            { ctx in Int64(Unmanaged<Source>.fromOpaque(ctx).takeUnretainedValue().data.count) },
            nil, 0, &file) == noErr, let file else { return nil }
        defer { withExtendedLifetime(source) { _ = AudioFileClose(file) } }
        var ext: ExtAudioFileRef?
        guard ExtAudioFileWrapAudioFileID(file, false, &ext) == noErr, let ext else { return nil }
        defer { ExtAudioFileDispose(ext) }

        var from = AudioStreamBasicDescription()
        var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
        guard ExtAudioFileGetProperty(ext, kExtAudioFileProperty_FileDataFormat, &size, &from) == noErr,
              from.mChannelsPerFrame > 0 else { return nil }
        let channels = from.mChannelsPerFrame
        var pcm = AudioStreamBasicDescription(
            mSampleRate: from.mSampleRate, mFormatID: kAudioFormatLinearPCM,
            mFormatFlags: kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked,
            mBytesPerPacket: 4 * channels, mFramesPerPacket: 1, mBytesPerFrame: 4 * channels,
            mChannelsPerFrame: channels, mBitsPerChannel: 32, mReserved: 0)
        guard ExtAudioFileSetProperty(ext, kExtAudioFileProperty_ClientDataFormat, size, &pcm) == noErr else { return nil }

        // The length is not always known up front (fragmented MP4), so read it
        // all as short chunks, one peak each, then fold those into the bars.
        let chunk: UInt32 = 1024
        var samples = [Float](repeating: 0, count: Int(chunk * channels))
        var chunks: [Float] = []
        while true {
            var frames = chunk
            let status: OSStatus = samples.withUnsafeMutableBytes { raw in
                var list = AudioBufferList(mNumberBuffers: 1, mBuffers: AudioBuffer(
                    mNumberChannels: channels, mDataByteSize: UInt32(raw.count), mData: raw.baseAddress))
                return ExtAudioFileRead(ext, &frames, &list)
            }
            guard status == noErr, frames > 0 else { break }
            chunks.append(samples.prefix(Int(frames * channels)).reduce(0) { max($0, abs($1)) })
        }
        guard chunks.count >= bars / 4, let loudest = chunks.max() else { return nil }
        guard loudest > 0 else { return [CGFloat](repeating: 0, count: bars) }
        return (0..<bars).map { bar in
            let a = bar * chunks.count / bars, b = max(a + 1, (bar + 1) * chunks.count / bars)
            return CGFloat((chunks[min(a, chunks.count - 1)..<min(b, chunks.count)].max() ?? 0) / loudest)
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
    /// Playback has begun at least once: the answer has been heard.
    @Published var started = false
    /// Listen was tapped before the recording arrived: play as soon as it does.
    @Published var wanted = false
    @Published var progress: Double = 0
    /// How loud each slice of the recording was, 0...1. Measured from the whole
    /// recording when it loads; if that fails, filled in as it plays.
    @Published var levels = [CGFloat](repeating: 0, count: RecordingPlayer.bars)
    nonisolated static let bars = VoiceShape.bars
    private var shaped = false
    private var lastBar = 0
    var duration: TimeInterval { player?.duration ?? 0 }
    var elapsed: TimeInterval { player?.currentTime ?? 0 }
    /// The opened recording, in memory only, for writing the words down.
    private(set) var audio: Data?

    private var player: AVAudioPlayer?
    private var closed = false
    private var ticker: Timer?

    func prepare(token: String, key: String, type: String?) async {
        guard player == nil else { return }
        state = .loading
        do {
            closed = false
            let audio = try AskCrypto.open(try await API.shared.sealedAudio(token), key: key)
            // ponytail: AVAudioPlayer reads what iPhones record (audio/mp4)
            // but not the WebM/Opus that Android Chrome records. Add an Opus
            // decoder, or have the web answer page record AAC everywhere.
            guard let p = try? AVAudioPlayer(data: audio) else {
                state = .failed(type?.contains("webm") == true
                    ? "This recording was made on a phone whose format this app cannot play yet."
                    : "This recording could not be played.")
                return
            }
            let shape = await Task.detached(priority: .userInitiated) { VoiceShape.peaks(audio) }.value
            // The member may have left while it downloaded: do not start playing to nobody.
            guard !closed else { state = .idle; return }
            p.delegate = self
            p.isMeteringEnabled = true
            p.prepareToPlay()
            self.audio = audio
            player = p
            if let shape {
                shaped = true
                levels = shape
            }
            state = .ready
            if wanted { listen() }
        } catch is APIError {
            state = .failed("The recording could not be fetched. Please check your connection.")
        } catch {
            state = .failed("This recording could not be opened on this device.")
        }
    }

    /// Listen, or Pause. One tap to hear the voice.
    func listen() {
        guard let player else { wanted = true; return }
        wanted = false
        // Soft the first time the voice is heard; light for pause and play after.
        Deep.haptic(started ? .light : .soft)
        if player.isPlaying {
            player.pause()
        } else {
            try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
            try? AVAudioSession.sharedInstance().setActive(true)
            player.play()
            started = started || player.isPlaying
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
        guard !shaped else { return }
        // No shape could be measured: draw it from the player, as it plays.
        // -50 dB and below is silence, 0 dB is full.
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
        audio = nil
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

/// The recording as a line of bars drawn from its own sound.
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
                // The shape rises into place when the recording has been measured.
                .animation(Deep.rise, value: player.levels)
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
