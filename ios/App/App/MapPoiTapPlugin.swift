import Foundation
import UIKit
import CoreLocation
import Capacitor
#if canImport(GoogleMaps)
import GoogleMaps
#endif

/**
 * iOS parity plugin for MapPoiTap:
 * Intercepts native Google Maps POI taps (`mapView(_:didTapPOIWithPlaceID:name:location:)`)
 * and forwards all other GMSMapViewDelegate callbacks to the existing CapacitorGoogleMapsPlugin delegate.
 */
@objc(MapPoiTapPlugin)
public final class MapPoiTapPlugin: CAPInstancePlugin, CAPBridgedPlugin {
    public let identifier = "MapPoiTapPlugin"
    public let jsName = "MapPoiTap"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "attachPoiListener", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "detachPoiListener", returnType: CAPPluginReturnPromise),
    ]

    #if canImport(GoogleMaps)
    private var proxiesByMapId: [String: KomaPoiForwardingDelegate] = [:]
    #endif

    @objc func attachPoiListener(_ call: CAPPluginCall) {
        let mapId = (call.getString("mapId") ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !mapId.isEmpty else {
            call.resolve(["attached": false])
            return
        }

        DispatchQueue.main.async {
            #if canImport(GoogleMaps)
            guard let mapView = self.findActiveGoogleMapView() else {
                call.resolve(["attached": false])
                return
            }

            if let existing = self.proxiesByMapId[mapId], existing.mapView === mapView {
                mapView.delegate = existing
                call.resolve(["attached": true])
                return
            }

            let originalDelegate: GMSMapViewDelegate?
            if let existingProxy = mapView.delegate as? KomaPoiForwardingDelegate {
                originalDelegate = existingProxy.originalDelegate
            } else {
                originalDelegate = mapView.delegate
            }

            let proxy = KomaPoiForwardingDelegate(
                mapId: mapId,
                mapView: mapView,
                originalDelegate: originalDelegate,
                onPoiTap: { [weak self] placeId, name, location in
                    self?.notifyListeners("onPoiClick", data: [
                        "mapId": mapId,
                        "placeId": placeId,
                        "name": name,
                        "latitude": location.latitude,
                        "longitude": location.longitude,
                    ])
                }
            )
            self.proxiesByMapId[mapId] = proxy
            mapView.delegate = proxy
            call.resolve(["attached": true])
            #else
            call.resolve(["attached": false])
            #endif
        }
    }

    @objc func detachPoiListener(_ call: CAPPluginCall) {
        let mapId = (call.getString("mapId") ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        DispatchQueue.main.async {
            #if canImport(GoogleMaps)
            if let proxy = self.proxiesByMapId.removeValue(forKey: mapId) {
                if let mapView = proxy.mapView, mapView.delegate === proxy {
                    mapView.delegate = proxy.originalDelegate
                }
            }
            #endif
            call.resolve()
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

    private func findSubview<T: UIView>(ofType type: T.Type, in root: UIView) -> T? {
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
    #endif
}

#if canImport(GoogleMaps)
private final class KomaPoiForwardingDelegate: NSObject, GMSMapViewDelegate {
    let mapId: String
    weak var mapView: GMSMapView?
    weak var originalDelegate: GMSMapViewDelegate?
    private let onPoiTap: (String, String, CLLocationCoordinate2D) -> Void

    init(
        mapId: String,
        mapView: GMSMapView,
        originalDelegate: GMSMapViewDelegate?,
        onPoiTap: @escaping (String, String, CLLocationCoordinate2D) -> Void
    ) {
        self.mapId = mapId
        self.mapView = mapView
        self.originalDelegate = originalDelegate
        self.onPoiTap = onPoiTap
        super.init()
    }

    func mapView(
        _ mapView: GMSMapView,
        didTapPOIWithPlaceID placeID: String,
        name: String,
        location: CLLocationCoordinate2D
    ) {
        onPoiTap(placeID, name, location)
        originalDelegate?.mapView?(mapView, didTapPOIWithPlaceID: placeID, name: name, location: location)
    }

    override func responds(to aSelector: Selector!) -> Bool {
        if super.responds(to: aSelector) {
            return true
        }
        if let original = originalDelegate as? NSObjectProtocol {
            return original.responds(to: aSelector)
        }
        return false
    }

    override func forwardingTarget(for aSelector: Selector!) -> Any? {
        if let original = originalDelegate as? NSObjectProtocol, original.responds(to: aSelector) {
            return original
        }
        return super.forwardingTarget(for: aSelector)
    }
}
#endif
