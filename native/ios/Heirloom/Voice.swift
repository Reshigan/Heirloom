import AVFoundation
import SwiftUI

/// A voice just recorded on this phone. Held in memory only until it is sealed.
struct Take: Equatable {
    static let type = "audio/mp4"
    let id = UUID().uuidString
    let audio: Data
    let levels: [Double]?
    let seconds: Double
    /// Ended by the phone (a call, a lock), not by the person.
    let cut: Bool
    var item: VoiceItem { let audio = audio; return VoiceItem(id: id, levels: levels, seconds: seconds) { audio } }
}

/// One voice the player can fetch, open and play.
struct VoiceItem: Identifiable {
    let id: String
    let levels: [Double]?
    var seconds: Double?
    /// The answer's link, when this voice is an answer: its current in the water moves with it.
    var water: String?
    /// The opened recording. Called just before it is needed.
    let load: () async throws -> Data
}

/// Opened recordings that must be files for a moment: one being recorded, one
/// being saved out, one being written down. Protected, and gone at next launch
/// whatever happens in between.
enum Scratch {
    private static let folder = FileManager.default.temporaryDirectory.appendingPathComponent("voice", isDirectory: true)

    static func file(_ name: String) -> URL {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true,
                                                 attributes: [.protectionKey: FileProtectionType.completeUnlessOpen])
        return folder.appendingPathComponent(name)
    }
    static func remove(_ url: URL) { try? FileManager.default.removeItem(at: url) }
    static func clear() { try? FileManager.default.removeItem(at: folder) }

    /// What a recording really is, read from its first bytes and not from what
    /// a browser called it: a file with the wrong ending will not open.
    static func ending(_ audio: Data) -> String {
        let head = [UInt8](audio.prefix(12))
        if head.starts(with: [0x1A, 0x45, 0xDF, 0xA3]) { return "webm" }
        if head.starts(with: Array("OggS".utf8)) { return "ogg" }
        if head.starts(with: Array("RIFF".utf8)) { return "wav" }
        if head.starts(with: Array("ID3".utf8)) { return "mp3" }
        return "m4a"
    }

    static func write(_ audio: Data, name: String) throws -> URL {
        let bad = CharacterSet(charactersIn: "\\/:*?\"<>|").union(.controlCharacters).union(.newlines)
        let clean = name.components(separatedBy: bad).joined().trimmingCharacters(in: .whitespaces).prefix(60)
        let url = file("\(clean.isEmpty ? "voice" : String(clean)).\(ending(audio))")
        try audio.write(to: url, options: [.atomic, .completeFileProtectionUnlessOpen])
        return url
    }
}

// MARK: - playing

func clock(_ t: Double) -> String { String(format: "%d:%02d", Int(t) / 60, Int(t) % 60) }

/// Plays one voice, or several in a row. Nothing ever plays by itself: the
/// first sound always follows a tap. The opened audio stays in memory.
@MainActor
final class VoicePlayer: NSObject, ObservableObject, AVAudioPlayerDelegate {
    enum Failure { case fetch, play }
    @Published private(set) var playing = false
    @Published private(set) var loading = false
    @Published private(set) var failed: Failure?
    @Published private(set) var index = 0
    @Published private(set) var elapsed = 0.0
    @Published private(set) var audio: Data?
    /// Shapes measured here, for recordings that came without one.
    @Published private var measured: [String: [Double]?] = [:]

    var items: [VoiceItem] = []
    /// The recording is here and this phone can play it.
    var onReady: () -> Void = {}
    /// The voice was heard to its end.
    var onEnded: () -> Void = {}
    /// It was stopped, or cannot be played. Not heard, but nobody is ever left waiting.
    var onReleased: () -> Void = {}

    private static weak var speaking: VoicePlayer?
    private var player: AVAudioPlayer?
    private var fetching: Task<Void, Never>?
    private var ticker: Timer?

    var item: VoiceItem? { items.indices.contains(index) ? items[index] : nil }
    var levels: [Double]? { item.flatMap { $0.levels ?? measured[$0.id] ?? nil } }
    /// No shape came with it and it has not been measured yet. Over once it is measured, or did not open.
    var pending: Bool { item.map { $0.levels == nil && measured[$0.id] == nil } ?? false && failed == nil }
    var duration: Double { player?.duration ?? item?.seconds ?? 0 }
    var progress: Double? {
        guard let player, playing || player.currentTime > 0, player.duration > 0 else { return nil }
        return min(1, player.currentTime / player.duration)
    }

    /// Silences whatever is playing: before another voice, or before recording.
    static func hush() { speaking?.stop() }

    /// Fetches ahead, so that the first tap plays at once.
    func prepare(thenPlay: Bool = false) {
        guard player == nil, fetching == nil, let item else { return }
        loading = true
        failed = nil
        fetching = Task {
            defer { fetching = nil; loading = false }
            do {
                let audio = try await item.load()
                guard !Task.isCancelled else { return }
                self.audio = audio
                // ponytail: iPhones play what the web now records (AAC in MP4)
                // but not older WebM. That one is offered in the browser instead.
                guard let p = try? AVAudioPlayer(data: audio) else { return fail(.play) }
                p.delegate = self
                p.prepareToPlay()
                player = p
                onReady()
                if item.levels == nil {
                    let found = await Task.detached { VoiceShape.samples(audio).flatMap(VoiceShape.levels) }.value
                    guard !Task.isCancelled else { return }
                    measured[item.id] = .some(found)
                }
                if thenPlay || wanted { wanted = false; play() }
            } catch {
                // The member may simply have left.
                if !Task.isCancelled { fail(.fetch) }
            }
        }
    }
    /// Tapped before the recording arrived: play as soon as it does.
    private var wanted = false

    private func fail(_ why: Failure) {
        failed = why
        wanted = false
        onReleased()
    }

    func toggle() {
        if playing { return stop() }
        guard player != nil else { wanted = true; return prepare() }
        play()
    }

    private func play() {
        guard let player else { return }
        if Self.speaking !== self { Self.hush() }
        Self.speaking = self
        Deep.haptic(.soft)
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
        try? AVAudioSession.sharedInstance().setActive(true)
        playing = player.play()
        guard playing else { return fail(.play) }
        ticker?.invalidate()
        ticker = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.tick() }
        }
    }

    private func tick() {
        guard let player, playing else { return }
        elapsed = player.currentTime
        // The water listens too.
        if let water = item?.water { Task { await API.shared.step(water, "heard") }; WaterView.speaking = (water, levels.map { $0[min(63, Int((progress ?? 0) * 64))] } ?? 0.6) }
        // A phone call or another app can stop the player without telling us.
        if !player.isPlaying { stop() }
    }

    private func stop() {
        guard playing else { return }
        player?.pause()
        playing = false
        ticker?.invalidate()
        WaterView.speaking.level = 0
        onReleased()
    }

    /// Leaving the screen is a stop too.
    func close() {
        stop()
        fetching?.cancel()
        fetching = nil
        wanted = false
        clear()
        index = 0
        if Self.speaking === self {
            Self.speaking = nil
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
    }

    private func clear() {
        player = nil
        audio = nil
        elapsed = 0
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in finished() }
    }

    private func finished() {
        guard playing else { return }
        playing = false
        ticker?.invalidate()
        WaterView.speaking.level = 0
        elapsed = 0
        if index + 1 < items.count {
            index += 1
            clear()
            return prepare(thenPlay: true)
        }
        if items.count > 1 { index = 0; clear() }
        onEnded()
    }
}

/// The shape of the voice, one large button, and the time.
struct VoicePlayerView: View {
    let items: [VoiceItem]
    var play = "Listen"
    var filled = false
    var small = false
    /// Fetch before the tap: for the one voice a screen is about.
    var eager = false
    /// Offers the recording as a file of this name.
    var saveAs: String? = nil
    /// Said under "Save this recording", when there is a reason to.
    var saveNote: String? = nil
    /// Kept between two people: it can be saved on this device, not passed on.
    var between = false
    /// Where a recording this phone cannot play can still be heard.
    var link: URL? = nil
    var onReady: () -> Void = {}
    var onEnded: () -> Void = {}
    var onReleased: () -> Void = {}
    var onItem: (Int) -> Void = { _ in }

    @StateObject private var player = VoicePlayer()
    @Environment(\.openURL) private var openURL
    @Environment(\.page) private var page
    @Namespace private var button

    var body: some View {
        Group {
            if small {
                HStack(alignment: .top, spacing: 16) { shape; controls }
            } else {
                VStack(spacing: 16) { shape; controls }
            }
        }
        .onAppear { attach() }
        .onDisappear { player.close() }
        .onChange(of: items.map(\.id)) { _, _ in player.close(); attach() }
        .onChange(of: player.index) { _, now in onItem(now) }
        // The control that is playing is whole on screen, never cut by the edge of the page.
        .onChange(of: player.playing) { _, now in if now { withAnimation(Deep.swap) { page?.scrollTo(button) } } }
        .onChange(of: player.failed) { _, now in Deep.announce(now.map(trouble)) }
    }

    private func attach() {
        player.items = items
        player.onReady = onReady
        player.onEnded = onEnded
        player.onReleased = onReleased
        if eager { player.prepare() }
    }

    private var shape: some View {
        VoiceShapeView(levels: player.levels ?? items.first?.levels, progress: { player.progress }, small: small,
                       // Only the one voice a screen is about: it is fetched and measured without a tap.
                       pending: eager && player.pending, running: player.playing)
    }

    private func trouble(_ f: VoicePlayer.Failure) -> String {
        f == .fetch ? "The recording could not be opened. Check your connection and try again."
            : "\(Deep.Device) cannot play the recording."
    }

    private var controls: some View {
        VStack(alignment: .leading, spacing: 4) {
            if player.failed != .play {
                Button(player.playing ? "Pause" : play) { player.toggle() }.buttonStyle(BigButton(filled: filled))
            }
            if let f = player.failed {
                Text(trouble(f)).font(Deep.body()).foregroundStyle(Deep.bone).padding(.top, 6)
                // Never a dead end: the link plays in the browser.
                if f == .play, let link {
                    Button("Open it in the browser") { openURL(link); onEnded() }.buttonStyle(BigButton()).padding(.top, 8)
                }
            } else if player.loading {
                ProgressHair().padding(.top, 8)
                Text("Getting the recording…").font(Deep.body()).foregroundStyle(Deep.boneDim)
            } else if player.duration >= 1 {
                Text("\(clock(player.elapsed)) / \(clock(player.duration))")
                    .font(Deep.body()).monospacedDigit().foregroundStyle(Deep.boneDim).padding(.top, 6)
                    .accessibilityLabel("\(clock(player.elapsed)) of \(clock(player.duration))")
            }
            if let saveAs, let audio = player.audio {
                SaveButton(audio: audio, name: saveAs, between: between)
                // Only under the button it is about: with nothing to save, it is not said.
                if let saveNote { Text(saveNote).font(Deep.body()).foregroundStyle(Deep.boneDim).padding(.top, 8) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        // The button and its clock together: what `page` brings into view while it plays.
        .id(button)
    }
}

// MARK: - recording

enum RecordProblem {
    case denied, failed, empty
    var words: String {
        switch self {
        case .denied: "The microphone is switched off for Heirloom. You can switch it on in Settings."
        case .failed: "The microphone could not be started. Please try again."
        case .empty: "Nothing was recorded that time. Please try once more."
        }
    }
}

/// Records one voice. The screen stays on, and a call or a lock keeps what was
/// said so far.
@MainActor
final class Recorder: NSObject, ObservableObject, AVAudioRecorderDelegate {
    @Published var recording = false
    @Published private(set) var seconds = 0.0
    /// Nothing loud enough to be speech for the last eight seconds.
    @Published private(set) var quiet = false
    @Published var problem: RecordProblem?
    /// Loudness, ten a second.
    private(set) var samples: [Double] = []
    var onTake: (Take) -> Void = { _ in }

    private var recorder: AVAudioRecorder?
    private var ticker: Timer?
    private var cut = false
    private var starting = false
    private var watch: NSObjectProtocol?

    #if DEBUG
    nonisolated private static var kind: AVAudioRecorder.Type { StandIn.sound == nil ? AVAudioRecorder.self : StandIn.self }
    #else
    nonisolated private static var kind: AVAudioRecorder.Type { AVAudioRecorder.self }
    #endif

    func start(maxSeconds: Double) async {
        guard !recording, !starting else { return }
        starting = true
        defer { starting = false }
        problem = nil
        VoicePlayer.hush() // so that it is not recorded
        Deep.dropKeyboard() // or it comes back over the recording just made
        guard await Self.allowed() else { problem = .denied; return }
        // Away from the main thread: opening the microphone can take a moment, and the screen must not freeze.
        let file = Scratch.file("\(UUID().uuidString).m4a")
        let opened = await Task.detached(priority: .userInitiated) { () -> AVAudioRecorder? in
            guard Self.openMicrophone(),
                  // AAC in MP4: the one format every phone, both apps and every browser can play.
                  let r = try? Self.kind.init(url: file, settings: [
                      AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 44_100,
                      AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 48_000,
                  ]),
                  r.record(forDuration: maxSeconds) else { return nil }
            r.isMeteringEnabled = true
            return r
        }.value
        guard let opened else { problem = .failed; return }
        opened.delegate = self
        recorder = opened
        samples = []
        seconds = 0
        quiet = false
        cut = false
        recording = true
        Deep.haptic(.medium)
        UIApplication.shared.isIdleTimerDisabled = true
        ticker = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.tick() }
        }
        watch = NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.finish(cut: true) }
        }
    }

    nonisolated private static func openMicrophone() -> Bool {
        #if DEBUG
        if StandIn.sound != nil { return true }
        #endif
        let session = AVAudioSession.sharedInstance()
        return (try? session.setCategory(.playAndRecord, options: [.defaultToSpeaker, .allowBluetoothHFP])) != nil
            && (try? session.setActive(true)) != nil
    }

    private static func allowed() async -> Bool {
        #if DEBUG
        if StandIn.sound != nil { return true }
        #endif
        return await AVAudioApplication.requestRecordPermission()
    }

    private func tick() {
        guard let r = recorder, r.isRecording else { return }
        r.updateMeters()
        samples.append(pow(10, Double(r.averagePower(forChannel: 0)) / 20)) // decibels to loudness
        seconds = r.currentTime
        let last = samples.suffix(80)
        quiet = last.count == 80 && last.max()! < 0.008
    }

    func finish(cut byPhone: Bool = false) {
        guard recording else { return }
        cut = byPhone
        recorder?.stop() // the delegate below picks the file up
    }

    nonisolated func audioRecorderDidFinishRecording(_ recorder: AVAudioRecorder, successfully flag: Bool) {
        Task { @MainActor in took() }
    }

    private func took() {
        guard let r = recorder else { return }
        recorder = nil
        ticker?.invalidate()
        if let watch { NotificationCenter.default.removeObserver(watch) }
        UIApplication.shared.isIdleTimerDisabled = false
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        // Into memory, and off the disk at once.
        let audio = try? Data(contentsOf: r.url)
        Scratch.remove(r.url)
        recording = false
        guard let audio, let length = try? AVAudioPlayer(data: audio).duration, length >= 0.5 else { problem = .empty; return }
        onTake(Take(audio: audio, levels: VoiceShape.levels(samples), seconds: length, cut: cut))
    }
}

#if DEBUG
/// Stands in for the microphone in the UI tests, on a Mac that will not lend
/// the simulator its own. "Records" a sound file named by HEIRLOOM_MIC, in real
/// time and in the same format. Everything after the microphone is the real thing.
private final class StandIn: AVAudioRecorder {
    static let sound = ProcessInfo.processInfo.environment["HEIRLOOM_MIC"].map(URL.init(fileURLWithPath:))
    private let loud = StandIn.sound.flatMap { try? Data(contentsOf: $0) }.flatMap(VoiceShape.samples) ?? []
    private var began: Date?
    override var isRecording: Bool { began != nil }
    override var currentTime: TimeInterval { began.map { Date().timeIntervalSince($0) } ?? 0 }
    override func record(forDuration duration: TimeInterval) -> Bool { began = Date(); return !loud.isEmpty }
    override func updateMeters() {}
    override func averagePower(forChannel n: Int) -> Float {
        Float(20 * log10(max(1e-6, loud[Int(currentTime * 8000 / 512) % loud.count]))) // the tests' sound is 8 kHz
    }
    override func stop() {
        let seconds = currentTime
        began = nil
        if let from = Self.sound.flatMap({ try? AVAudioFile(forReading: $0) }),
           let sound = AVAudioPCMBuffer(pcmFormat: from.processingFormat, frameCapacity: AVAudioFrameCount(seconds * from.processingFormat.sampleRate)),
           (try? from.read(into: sound)) != nil {
            let to = try? AVAudioFile(forWriting: url, settings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVNumberOfChannelsKey: 1,
                                                                 AVSampleRateKey: from.processingFormat.sampleRate])
            try? to?.write(from: sound)
        }
        delegate?.audioRecorderDidFinishRecording?(self, successfully: true)
    }
}
#endif

/// Say it, hear it, keep it or do it again. Nothing is sent until the page
/// around it says so.
struct SayIt: View {
    @Binding var take: Take?
    let label: String
    let maxSeconds: Double
    /// Stays in view while they speak: what they are saying, or answering.
    let about: String
    /// False where the caller puts "Record it again" below its own Send.
    var again = true
    @StateObject private var recorder = Recorder()

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let take {
                if take.cut {
                    Text("The recording stopped by itself. What you said up to then is kept. Listen to it, or record it again.")
                        .font(Deep.body()).foregroundStyle(Deep.bone)
                }
                VoicePlayerView(items: [take.item], play: "Listen to it")
                if again { Button("Record it again") { self.take = nil }.buttonStyle(QuietButton()) }
            } else {
                if let problem = recorder.problem {
                    Text(problem.words).font(Deep.body()).foregroundStyle(Deep.bone)
                    if problem == .denied, let settings = URL(string: UIApplication.openSettingsURLString) {
                        Link("Open Settings", destination: settings).buttonStyle(BigButton(filled: true))
                    }
                }
                Button(label) { Task { await recorder.start(maxSeconds: maxSeconds) } }.buttonStyle(BigButton())
            }
        }
        .onAppear { recorder.onTake = { take = $0; Deep.announce("Recording finished") } }
        .onChange(of: recorder.problem) { _, now in Deep.announce(now?.words) }
        .fullScreenCover(isPresented: Binding(get: { recorder.recording }, set: { if !$0 { recorder.finish() } })) {
            Live(recorder: recorder, maxSeconds: maxSeconds, about: about)
        }
    }
}

/// The live half: the ripples of the voice, the clock, and one button. It has
/// the whole screen, so the way to stop is always in view.
private struct Live: View {
    @ObservedObject var recorder: Recorder
    let maxSeconds: Double
    let about: String
    @Environment(\.scenePhase) private var phase

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text(about).font(Deep.display(28)).foregroundStyle(Deep.bone).padding(.top, 32)
                // The word and the clock say it is recording. The ripples are not relied on to.
                // The amber dot is the voice, as it is at the centre of the ripples.
                HStack(spacing: 10) {
                    Circle().fill(Deep.warm).frame(width: 10, height: 10)
                    Text("Recording")
                    Spacer()
                    Text(clock(recorder.seconds)).monospacedDigit()
                }
                .font(Deep.display(24)).foregroundStyle(Deep.bone)
                .accessibilityElement(children: .combine)
                VoiceShapeView(live: { recorder.samples }, running: true)
                Text(recorder.quiet ? "I cannot hear you yet. Hold \(Deep.device) a little closer."
                    : "The lines move when your \(UIDevice.current.userInterfaceIdiom == .pad ? "device" : "phone") hears you.")
                    .font(Deep.body()).foregroundStyle(recorder.quiet ? Deep.bone : Deep.boneDim)
                    .multilineTextAlignment(.center).frame(maxWidth: .infinity)
                if maxSeconds > 60, recorder.seconds >= maxSeconds - 60 {
                    Text("One minute left. Finish what you are saying, then tap the button.").font(Deep.body()).foregroundStyle(Deep.bone)
                }
            }
            .deepPage()
        }
        .safeAreaInset(edge: .bottom) {
            Button("I am finished") { recorder.finish() }.buttonStyle(BigButton(filled: true))
                .deepPage().padding(.vertical, 16)
        }
        .background(Water().ignoresSafeArea())
        // Out of sight, the phone takes the microphone away: keep what was said.
        .onChange(of: phase) { _, now in if now == .background { recorder.finish(cut: true) } }
    }
}

// MARK: - passing things on

/// The system's own sheets, shown over whatever is on screen.
@MainActor
enum Sheet {
    private static func show(_ sheet: UIViewController) -> Bool {
        var top = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.rootViewController
        while let next = top?.presentedViewController { top = next }
        guard let top else { return false }
        // An iPad shows sharing as a popover, which must come from somewhere.
        sheet.popoverPresentationController?.sourceView = top.view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 0, height: 0)
        sheet.popoverPresentationController?.permittedArrowDirections = []
        top.present(sheet, animated: true)
        return true
    }

    /// `done` says whether it was really sent, or only closed.
    static func share(_ item: Any, done: @escaping (Bool) -> Void) {
        let sheet = UIActivityViewController(activityItems: [item], applicationActivities: nil)
        sheet.completionWithItemsHandler = { _, sent, _, _ in done(sent) }
        if !show(sheet) { done(false) }
    }

    /// Saving a file on this device, with nobody to send it to.
    static func keep(_ file: URL, done: @escaping () -> Void) {
        let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
        let watcher = Watcher { keeping = nil; done() }
        keeping = watcher // the picker does not hold on to its own delegate
        picker.delegate = watcher
        if !show(picker) { watcher.done() }
    }
    private static var keeping: Watcher?
    private final class Watcher: NSObject, UIDocumentPickerDelegate {
        let done: () -> Void
        init(_ done: @escaping () -> Void) { self.done = done }
        func documentPicker(_ c: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { done() }
        func documentPickerWasCancelled(_ c: UIDocumentPickerViewController) { done() }
    }
}

/// Hands words and a link to whatever this family already uses.
struct SendButton: View {
    let title: String
    let text: String
    var filled = false
    var onSent: () -> Void = {}
    var body: some View {
        Button(title) { Sheet.share(text) { if $0 { Task { await API.shared.step(text, "shared") }; onSent() } } }.buttonStyle(BigButton(filled: filled))
    }
}

/// The recording as a file, in the format it really is. The file goes as soon
/// as the sheet closes.
struct SaveButton: View {
    let audio: Data
    let name: String
    let between: Bool
    @State private var failed = false
    var body: some View {
        Button("Save this recording") {
            guard let file = try? Scratch.write(audio, name: name) else { failed = true; return }
            failed = false
            if between { Sheet.keep(file) { Scratch.remove(file) } } else { Sheet.share(file) { _ in Scratch.remove(file) } }
        }
        .buttonStyle(QuietButton())
        if failed { Text("That could not be saved. Please try again.").font(Deep.body()).foregroundStyle(Deep.bone) }
    }
}
