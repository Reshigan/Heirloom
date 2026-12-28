import SwiftUI

@main
struct HeirloomApp: App {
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
        }
    }
}
