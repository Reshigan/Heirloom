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
                    NavigationStack(path: $model.path) {
                        AskView().navigationDestination(for: Route.self) { route in
                            switch route {
                            case .answer(let ask): AnswerView(ask: ask)
                            case .book: BookView()
                            case .deleteAccount: DeleteAccountView()
                            }
                        }
                    }
                } else {
                    AuthView()
                }
            }
            .environmentObject(model)
            .preferredColorScheme(.dark)
            .tint(Deep.warm)
            .task { await model.start() }
            // The reminder was opened: land on the ask form with the name in it.
            .onReceive(push.$askName) { name in
                if let name { model.askAgain(name); push.askName = nil }
            }
            // Coming back, from a notice or otherwise: show what arrived.
            .onChange(of: phase) { _, now in
                if now == .active, model.signedIn { Task { await model.loadAsks() } }
            }
        }
    }
}
