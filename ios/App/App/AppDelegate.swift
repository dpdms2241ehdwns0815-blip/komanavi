import UIKit
import WebKit
import UserNotifications
import Capacitor
#if canImport(FirebaseCore) && canImport(FirebaseMessaging)
import FirebaseCore
import FirebaseMessaging
#endif

final class KomaNaviBridgeViewController: CAPBridgeViewController, WKScriptMessageHandler {
    private var isDarkTheme = false
    private let bottomBarFillView = UIView()

    override var prefersStatusBarHidden: Bool { false }
    override var prefersHomeIndicatorAutoHidden: Bool { false }
    override var preferredStatusBarStyle: UIStatusBarStyle {
        isDarkTheme ? .lightContent : .darkContent
    }

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(CalendarSyncPlugin())
        bridge?.registerPluginInstance(AppPermissionsPlugin())
        bridge?.registerPluginInstance(VoiceIntroRecorderPlugin())
        bridge?.registerPluginInstance(FileSaverPlugin())
        bridge?.registerPluginInstance(NativeMapBoundsPlugin())
        bridge?.registerPluginInstance(MapPoiTapPlugin())
        webView?.configuration.userContentController.add(self, name: "komaSystemBars")
        if let webView = webView {
            bottomBarFillView.translatesAutoresizingMaskIntoConstraints = false
            bottomBarFillView.isUserInteractionEnabled = false
            view.insertSubview(bottomBarFillView, belowSubview: webView)
            NSLayoutConstraint.activate([
                bottomBarFillView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                bottomBarFillView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
                bottomBarFillView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
                bottomBarFillView.heightAnchor.constraint(equalTo: view.heightAnchor, multiplier: 0.5),
            ])
        }
        applyContainerColors(isDark: false, topHex: "#F2F4F6", bottomHex: "#F2F4F6")
    }

    func applySystemBarThemeFromPlugin(dark: Bool, topHex: String?, bottomHex: String?) {
        applyContainerColors(isDark: dark, topHex: topHex, bottomHex: bottomHex)
        setNeedsStatusBarAppearanceUpdate()
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "komaSystemBars",
              let body = message.body as? [String: Any],
              let dark = body["dark"] as? Bool else {
            return
        }
        let topHex = body["topColor"] as? String
        let bottomHex = body["bottomColor"] as? String
        DispatchQueue.main.async {
            self.applyContainerColors(isDark: dark, topHex: topHex, bottomHex: bottomHex)
            self.setNeedsStatusBarAppearanceUpdate()
        }
    }

    private func parseHexColor(_ hex: String?) -> UIColor? {
        guard var clean = hex?.trimmingCharacters(in: .whitespacesAndNewlines), !clean.isEmpty else {
            return nil
        }
        if clean.hasPrefix("#") {
            clean.removeFirst()
        }
        guard clean.count == 6, let rgb = UInt64(clean, radix: 16) else {
            return nil
        }
        return UIColor(
            red: CGFloat((rgb >> 16) & 0xFF) / 255.0,
            green: CGFloat((rgb >> 8) & 0xFF) / 255.0,
            blue: CGFloat(rgb & 0xFF) / 255.0,
            alpha: 1.0
        )
    }

    private func applyContainerColors(isDark: Bool, topHex: String? = nil, bottomHex: String? = nil) {
        let fallbackTop = isDark
            ? UIColor(red: 20 / 255.0, green: 23 / 255.0, blue: 32 / 255.0, alpha: 1.0)
            : UIColor(red: 242 / 255.0, green: 244 / 255.0, blue: 246 / 255.0, alpha: 1.0)
        let fallbackBottom = isDark
            ? UIColor(red: 24 / 255.0, green: 28 / 255.0, blue: 38 / 255.0, alpha: 1.0)
            : UIColor.white
        let topBg = parseHexColor(topHex) ?? fallbackTop
        let bottomBg = parseHexColor(bottomHex) ?? fallbackBottom
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        if topBg.getRed(&r, green: &g, blue: &b, alpha: &a) {
            let luminance = 0.299 * r + 0.587 * g + 0.114 * b
            self.isDarkTheme = luminance <= 0.5
        } else {
            self.isDarkTheme = isDark
        }
        view.backgroundColor = topBg
        bottomBarFillView.backgroundColor = bottomBg
        webView?.backgroundColor = topBg
        webView?.scrollView.backgroundColor = topBg
    }
}

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        #if canImport(FirebaseCore) && canImport(FirebaseMessaging)
        if Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist") != nil,
           FirebaseApp.app() == nil {
            FirebaseApp.configure()
        }
        #endif
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        #if canImport(FirebaseCore) && canImport(FirebaseMessaging)
        if FirebaseApp.app() != nil {
            Messaging.messaging().apnsToken = deviceToken
            Messaging.messaging().token { fcmToken, error in
                if let error = error {
                    NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
                } else if let fcmToken = fcmToken {
                    NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: fcmToken)
                }
            }
            return
        }
        #endif
        // Direct APNs HTTP/2 token delivery (handled natively by send-push-notification Edge Function).
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Clear stale delivered notifications on foreground resume; JS syncNativeAppBadge updates exact badge count.
        UNUserNotificationCenter.current().removeAllDeliveredNotifications()
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}
