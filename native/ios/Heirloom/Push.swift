import SwiftUI
import UIKit
import UserNotifications

/// Push tells the member an answer arrived. The notice carries no content:
/// the answer is opened, and decrypted, in the app.
final class PushDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        let token = deviceToken.map { String(format: "%02x", $0) }.joined()
        Task { await API.shared.registerPush(token) }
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
