import Foundation
import UIKit
import CoreLocation
import Capacitor
#if canImport(GoogleMaps)
import GoogleMaps
#endif

/**
 * iOS parity plugin for NativeMapBounds:
 * Matches the Android NativeMapBoundsPlugin JS bridge interface (`setConstraints`, `setMapVisible`,
 * `captureSnapshot`, `waitForMapLoaded`) for `@capacitor/google-maps` GMSMapView instances.
 */
@objc(NativeMapBoundsPlugin)
public final class NativeMapBoundsPlugin: CAPInstancePlugin, CAPBridgedPlugin {
    public let identifier = "NativeMapBoundsPlugin"
    public let jsName = "NativeMapBounds"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setConstraints", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setMapVisible", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "captureSnapshot", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "waitForMapLoaded", returnType: CAPPluginReturnPromise),
    ]

    private static let capacitorGoogleMapTag = 99999

    @objc func setConstraints(_ call: CAPPluginCall) {
        let clear = call.getBool("clear") ?? false
        let south = call.getDouble("south")
        let west = call.getDouble("west")
        let north = call.getDouble("north")
        let east = call.getDouble("east")
        let minZoom = call.getFloat("minZoom")
        let maxZoom = call.getFloat("maxZoom")

        DispatchQueue.main.async {
            #if canImport(GoogleMaps)
            guard let mapView = self.findActiveGoogleMapView() else {
                call.resolve()
                return
            }
            if clear {
                mapView.cameraTargetBounds = nil
                mapView.setMinZoom(kGMSMinZoomLevel, maxZoom: kGMSMaxZoomLevel)
                call.resolve()
                return
            }
            if let s = south, let w = west, let n = north, let e = east {
                let sw = CLLocationCoordinate2D(latitude: min(s, n), longitude: min(w, e))
                let ne = CLLocationCoordinate2D(latitude: max(s, n), longitude: max(w, e))
                mapView.cameraTargetBounds = GMSCoordinateBounds(coordinate: sw, coordinate: ne)
            }
            let resolvedMin = minZoom ?? kGMSMinZoomLevel
            let resolvedMax = maxZoom ?? kGMSMaxZoomLevel
            if resolvedMin <= resolvedMax {
                mapView.setMinZoom(resolvedMin, maxZoom: resolvedMax)
            }
            #endif
            call.resolve()
        }
    }

    @objc func setMapVisible(_ call: CAPPluginCall) {
        let visible = call.getBool("visible") ?? true
        DispatchQueue.main.async {
            if let container = self.findActiveMapContainerView() {
                container.isHidden = !visible
                container.alpha = visible ? 1.0 : 0.0
            }
            call.resolve()
        }
    }

    @objc func captureSnapshot(_ call: CAPPluginCall) {
        let maxWidthPx = max(120, min(1440, call.getInt("maxWidthPx") ?? 540))
        let qualityPct = max(30, min(95, call.getInt("quality") ?? 80))

        DispatchQueue.main.async {
            guard let targetView = self.findActiveMapViewForSnapshot(),
                  targetView.bounds.width > 1,
                  targetView.bounds.height > 1 else {
                call.resolve(["dataUrl": ""])
                return
            }

            let format = UIGraphicsImageRendererFormat()
            format.scale = min(UIScreen.main.scale, 2.0)
            format.opaque = true
            let renderer = UIGraphicsImageRenderer(bounds: targetView.bounds, format: format)
            let rawImage = renderer.image { _ in
                targetView.drawHierarchy(in: targetView.bounds, afterScreenUpdates: false)
            }

            let resized = self.resizeImage(rawImage, maxWidthPx: CGFloat(maxWidthPx))
            guard let jpeg = resized.jpegData(compressionQuality: CGFloat(qualityPct) / 100.0) else {
                call.resolve(["dataUrl": ""])
                return
            }
            let b64 = jpeg.base64EncodedString()
            call.resolve(["dataUrl": "data:image/jpeg;base64,\(b64)"])
        }
    }

    @objc func waitForMapLoaded(_ call: CAPPluginCall) {
        let timeoutMs = max(100, min(2000, call.getInt("timeoutMs") ?? 450))
        let deadline = DispatchTime.now() + .milliseconds(min(timeoutMs, 220))
        DispatchQueue.main.asyncAfter(deadline: deadline) {
            let hasView = self.findActiveMapViewForSnapshot() != nil
            call.resolve(["loaded": hasView])
        }
    }

    #if canImport(GoogleMaps)
    private func findActiveGoogleMapView() -> GMSMapView? {
        if let root = bridge?.viewController?.view, let found = findSubview(ofType: GMSMapView.self, in: root) {
            return found
        }
        if let scroll = bridge?.webView?.scrollView, let found = findSubview(ofType: GMSMapView.self, in: scroll) {
            return found
        }
        return nil
    }
    #endif

    private func findActiveMapViewForSnapshot() -> UIView? {
        #if canImport(GoogleMaps)
        if let gms = findActiveGoogleMapView() {
            return gms
        }
        #endif
        return findActiveMapContainerView()
    }

    private func findActiveMapContainerView() -> UIView? {
        if let root = bridge?.viewController?.view, let tagged = root.viewWithTag(Self.capacitorGoogleMapTag) {
            return tagged
        }
        if let scroll = bridge?.webView?.scrollView, let tagged = scroll.viewWithTag(Self.capacitorGoogleMapTag) {
            return tagged
        }
        #if canImport(GoogleMaps)
        if let gms = findActiveGoogleMapView() {
            return gms.superview ?? gms
        }
        #endif
        return nil
    }

    private func findSubview<T: UIView>(ofType type: T.Type, in root: UIView) -> T? {
        // Prefer the most recently added (topmost) matching subview when modal & chapter maps coexist.
        for subview in root.subviews.reversed() {
            if let match = subview as? T {
                return match
            }
            if let nested = findSubview(ofType: type, in: subview) {
                return nested
            }
        }
        return nil
    }

    private func resizeImage(_ image: UIImage, maxWidthPx: CGFloat) -> UIImage {
        let pixelWidth = image.size.width * image.scale
        guard pixelWidth > maxWidthPx, image.size.width > 0 else {
            return image
        }
        let ratio = maxWidthPx / image.size.width
        let targetSize = CGSize(width: round(maxWidthPx), height: max(1, round(image.size.height * ratio)))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1.0
        format.opaque = true
        let renderer = UIGraphicsImageRenderer(size: targetSize, format: format)
        return renderer.image { _ in
            image.draw(in: CGRect(origin: .zero, size: targetSize))
        }
    }
}
