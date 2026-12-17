import Foundation
import UIKit
import AVFoundation
import CoreLocation
import Photos
import UserNotifications
import Capacitor

/**
 * iOS parity plugin for AppPermissions:
 * - openAppSettings: opens UIApplication.openSettingsURLString so permanently denied permissions can be re-enabled.
 * - checkAll / requestAll / requestPermission: reports and requests native iOS permissions cleanly.
 * - setBadgeCount: synchronizes APNs / SpringBoard app icon badge count with in-app unread state.
 */
@objc(AppPermissionsPlugin)
public final class AppPermissionsPlugin: CAPInstancePlugin, CAPBridgedPlugin {
    public let identifier = "AppPermissionsPlugin"
    public let jsName = "AppPermissions"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "openAppSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkAll", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAll", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setBadgeCount", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSystemBarsTheme", returnType: CAPPluginReturnPromise),
    ]

    @objc func openAppSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let url = URL(string: UIApplication.openSettingsURLString),
                  UIApplication.shared.canOpenURL(url) else {
                call.reject("Unable to open iOS App Settings", "SETTINGS_UNAVAILABLE")
                return
            }
            UIApplication.shared.open(url, options: [:]) { success in
                if success {
                    call.resolve(["opened": true])
                } else {
                    call.reject("Failed to open iOS App Settings", "SETTINGS_OPEN_FAILED")
                }
            }
        }
    }

    @objc func checkAll(_ call: CAPPluginCall) {
        collectCurrentStates { states in
            call.resolve(states)
        }
    }

    @objc func requestAll(_ call: CAPPluginCall) {
        // Store-safe: do not fire bulk OS prompts; return current states so callers request contextually.
        collectCurrentStates { states in
            call.resolve(states)
        }
    }

    @objc func requestPermission(_ call: CAPPluginCall) {
        let permission = (call.getString("permission") ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        switch permission {
        case "push":
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound]) { _, _ in
                self.collectCurrentStates { states in
                    call.resolve(states)
                }
            }
        case "camera":
            AVCaptureDevice.requestAccess(for: .video) { _ in
                self.collectCurrentStates { states in
                    call.resolve(states)
                }
            }
        case "microphone":
            AVAudioSession.sharedInstance().requestRecordPermission { _ in
                self.collectCurrentStates { states in
                    call.resolve(states)
                }
            }
        case "storage":
            if #available(iOS 14, *) {
                PHPhotoLibrary.requestAuthorization(for: .addOnly) { _ in
                    self.collectCurrentStates { states in
                        call.resolve(states)
                    }
                }
            } else {
                PHPhotoLibrary.requestAuthorization { _ in
                    self.collectCurrentStates { states in
                        call.resolve(states)
                    }
                }
            }
        default:
            collectCurrentStates { states in
                call.resolve(states)
            }
        }
    }

    @objc func setBadgeCount(_ call: CAPPluginCall) {
        let rawCount = call.getInt("count") ?? 0
        let count = max(0, min(99, rawCount))
        DispatchQueue.main.async {
            if #available(iOS 16.0, *) {
                UNUserNotificationCenter.current().setBadgeCount(count) { error in
                    if let error = error {
                        call.reject("Failed to set badge count: \(error.localizedDescription)", "BADGE_SET_FAILED", error)
                        return
                    }
                    if count == 0 {
                        UNUserNotificationCenter.current().removeAllDeliveredNotifications()
                    }
                    call.resolve(["count": count])
                }
            } else {
                UIApplication.shared.applicationIconBadgeNumber = count
                if count == 0 {
                    UNUserNotificationCenter.current().removeAllDeliveredNotifications()
                }
                call.resolve(["count": count])
            }
        }
    }

    @objc func setSystemBarsTheme(_ call: CAPPluginCall) {
        let dark = call.getBool("dark") ?? false
        let topColor = call.getString("topColor")
        let bottomColor = call.getString("bottomColor")
        DispatchQueue.main.async {
            if let vc = self.bridge?.viewController as? KomaNaviBridgeViewController {
                vc.applySystemBarThemeFromPlugin(dark: dark, topHex: topColor, bottomHex: bottomColor)
            }
            call.resolve()
        }
    }

    private func collectCurrentStates(completion: @escaping ([String: String]) -> Void) {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let pushState: String
            switch settings.authorizationStatus {
            case .authorized, .provisional, .ephemeral:
                pushState = "granted"
            case .denied:
                pushState = "denied"
            case .notDetermined:
                pushState = "prompt"
            @unknown default:
                pushState = "prompt"
            }

            let locationStatus: CLAuthorizationStatus
            if #available(iOS 14.0, *) {
                locationStatus = CLLocationManager().authorizationStatus
            } else {
                locationStatus = CLLocationManager.authorizationStatus()
            }
            let locationState: String
            switch locationStatus {
            case .authorizedAlways, .authorizedWhenInUse:
                locationState = "granted"
            case .denied, .restricted:
                locationState = "denied"
            case .notDetermined:
                locationState = "prompt"
            @unknown default:
                locationState = "prompt"
            }

            let cameraState: String
            switch AVCaptureDevice.authorizationStatus(for: .video) {
            case .authorized:
                cameraState = "granted"
            case .denied, .restricted:
                cameraState = "denied"
            case .notDetermined:
                cameraState = "prompt"
            @unknown default:
                cameraState = "prompt"
            }

            let micState: String
            switch AVAudioSession.sharedInstance().recordPermission {
            case .granted:
                micState = "granted"
            case .denied:
                micState = "denied"
            case .undetermined:
                micState = "prompt"
            @unknown default:
                micState = "prompt"
            }

            let photoStatus: PHAuthorizationStatus
            if #available(iOS 14, *) {
                photoStatus = PHPhotoLibrary.authorizationStatus(for: .addOnly)
            } else {
                photoStatus = PHPhotoLibrary.authorizationStatus()
            }
            let storageState: String
            switch photoStatus {
            case .authorized, .limited:
                storageState = "granted"
            case .denied, .restricted:
                storageState = "denied"
            case .notDetermined:
                storageState = "prompt"
            @unknown default:
                storageState = "prompt"
            }

            completion([
                "push": pushState,
                "location": locationState,
                "camera": cameraState,
                "microphone": micState,
                "storage": storageState,
            ])
        }
    }
}
