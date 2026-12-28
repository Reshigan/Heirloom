import SwiftUI

@main
struct HeirloomApp: App {
    @UIApplicationDelegateAdaptor(PushDelegate.self) private var push
    @Environment(\.scenePhase) private var phase
    @StateObject private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            ZStack {
                Deep.ground.ignoresSafeArea()
                if model.signedIn {
                    NavigationStack { AskView() }
                } else {
                    AuthView()
                }
            }
            .environmentObject(model)
            .preferredColorScheme(.dark)
            .tint(Deep.warm)
            .task { await model.start() }
            // Coming back, from a notice or otherwise: show what arrived.
            .onChange(of: phase) { _, now in
                if now == .active, model.signedIn { Task { await model.loadAsks() } }
            }
        }
    }
}
