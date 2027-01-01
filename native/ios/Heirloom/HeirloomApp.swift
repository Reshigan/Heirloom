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
                        HomeView().navigationDestination(for: Route.self) { route in
                            switch route {
                            case .compose(let name, let question): ComposePage(name: name, question: question)
                            case .person(let id): PersonView(id: id)
                            case .answer(let ask): AnswerView(ask: ask)
                            case .everyone: EveryoneView()
                            case .book: BookView()
                            case .keep: KeepView()
                            case .deleteAccount: DeleteAccountView()
                            }
                        }
                    }
                } else {
                    Water().ignoresSafeArea()
                    // Only once the stored session is known to be absent: a member never sees this.
                    if model.ready { AuthView() }
                }
            }
            .environmentObject(model)
            .preferredColorScheme(.dark)
            .tint(Deep.warm)
            .task { await model.start() }
            // The reminder was opened: land on the ask form with the name in it.
            .onReceive(push.$askName) { name in
                if let name { model.compose(name); push.askName = nil }
            }
            // Coming back, from a notice or otherwise: show what arrived.
            .onChange(of: phase) { _, now in
                if now == .active, model.signedIn { Task { await model.loadAsks() } }
            }
        }
    }
}
