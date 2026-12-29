import SwiftUI
import UIKit
import UserNotifications

/// Push tells the member an answer arrived. The notice carries no content:
/// the answer is opened, and decrypted, in the app.
final class PushDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate, ObservableObject {
    /// Set when the member opens the "ask again" reminder.
    @Published var askName: String?

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        let token = deviceToken.map { String(format: "%02x", $0) }.joined()
        Task { await API.shared.registerPush(token) }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let name = response.notification.request.content.userInfo["askName"] as? String
        await MainActor.run { askName = name }
    }
}

enum Push {
    /// Asks once, at a moment it makes sense: right after a question is sent.
    @MainActor static func enable(asking: Bool) async {
        let center = UNUserNotificationCenter.current()
        var status = await center.notificationSettings().authorizationStatus
        if status == .notDetermined, asking {
            status = (try? await center.requestAuthorization(options: [.alert, .sound])) == true ? .authorized : .denied
        }
        if status == .authorized { UIApplication.shared.registerForRemoteNotifications() }
    }
}
