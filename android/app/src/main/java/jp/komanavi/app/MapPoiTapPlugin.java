package jp.komanavi.app;

import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginHandle;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.maps.GoogleMap;
import com.google.android.gms.maps.MapView;
import com.google.android.gms.maps.model.PointOfInterest;
import java.lang.reflect.Field;
import java.util.Map;

/**
 * Attaches GoogleMap.OnPoiClickListener onto @capacitor/google-maps instances
 * so tapping built-in Google Maps POI icons (temples, stations, shops, cafes, etc.)
 * returns the exact POI name, placeId, and coordinates in 0ms ($0 native SDK).
 */
@CapacitorPlugin(name = "MapPoiTap")
public class MapPoiTapPlugin extends Plugin {
    private static final int MAX_ATTACH_ATTEMPTS = 12;
    private static final long RETRY_DELAY_MS = 100L;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    @PluginMethod
    public void attachPoiListener(PluginCall call) {
        final String mapId = call.getString("mapId");
        if (mapId == null || mapId.trim().isEmpty()) {
            call.reject("mapId is required");
            return;
        }
        attemptAttach(mapId.trim(), 0, call);
    }

    @PluginMethod
    public void detachPoiListener(PluginCall call) {
        final String mapId = call.getString("mapId");
        if (mapId == null || mapId.trim().isEmpty()) {
            call.resolve();
            return;
        }
        final String cleanId = mapId.trim();
        mainHandler.post(() -> {
            try {
                MapView mapView = findNativeMapView(cleanId);
                if (mapView != null) {
                    mapView.getMapAsync(googleMap -> {
                        if (googleMap != null) {
                            googleMap.setOnPoiClickListener(null);
                        }
                    });
                } else {
                    GoogleMap googleMap = findGoogleMapViaPlugin(cleanId);
                    if (googleMap != null) {
                        googleMap.setOnPoiClickListener(null);
                    }
                }
            } catch (Throwable ignored) {
                // Map may already be destroyed during unmount
            }
            call.resolve();
        });
    }

    private void bindPoiListener(final String mapId, final GoogleMap googleMap) {
        googleMap.setOnPoiClickListener((PointOfInterest poi) -> {
            if (poi == null || poi.latLng == null) return;
            JSObject payload = new JSObject();
            payload.put("mapId", mapId);
            payload.put("placeId", poi.placeId != null ? poi.placeId : "");
            payload.put("name", poi.name != null ? poi.name : "");
            payload.put("latitude", poi.latLng.latitude);
            payload.put("longitude", poi.latLng.longitude);
            notifyListeners("onPoiClick", payload);
        });
    }

    private void attemptAttach(final String mapId, final int attempt, final PluginCall call) {
        mainHandler.post(() -> {
            try {
                // Primary path: public MapView view-tree lookup + getMapAsync (R8/reflection-free)
                MapView mapView = findNativeMapView(mapId);
                if (mapView != null) {
                    mapView.getMapAsync(googleMap -> {
                        if (googleMap != null) {
                            bindPoiListener(mapId, googleMap);
                            JSObject res = new JSObject();
                            res.put("attached", true);
                            call.resolve(res);
                        } else if (attempt + 1 < MAX_ATTACH_ATTEMPTS) {
                            mainHandler.postDelayed(() -> attemptAttach(mapId, attempt + 1, call), RETRY_DELAY_MS);
                        } else {
                            JSObject res = new JSObject();
                            res.put("attached", false);
                            call.resolve(res);
                        }
                    });
                    return;
                }

                // Fallback path: plugin field lookup
                GoogleMap googleMap = findGoogleMapViaPlugin(mapId);
                if (googleMap != null) {
                    bindPoiListener(mapId, googleMap);
                    JSObject res = new JSObject();
                    res.put("attached", true);
                    call.resolve(res);
                    return;
                }
            } catch (Throwable ignored) {
                // Fall through to retry or clean non-fatal resolution
            }

            if (attempt + 1 < MAX_ATTACH_ATTEMPTS) {
                mainHandler.postDelayed(() -> attemptAttach(mapId, attempt + 1, call), RETRY_DELAY_MS);
            } else {
                JSObject res = new JSObject();
                res.put("attached", false);
                call.resolve(res);
            }
        });
    }

    private MapView findNativeMapView(String mapId) {
        if (getBridge() == null || getBridge().getWebView() == null) return null;
        ViewParent parent = getBridge().getWebView().getParent();
        if (!(parent instanceof ViewGroup)) return null;
        View tagged = ((ViewGroup) parent).findViewWithTag(mapId);
        if (tagged == null) return null;
        return findMapViewRecursive(tagged);
    }

    private MapView findMapViewRecursive(View view) {
        if (view == null) return null;
        if (view instanceof MapView) {
            return (MapView) view;
        }
        if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) view;
            for (int i = 0; i < group.getChildCount(); i++) {
                MapView found = findMapViewRecursive(group.getChildAt(i));
                if (found != null) return found;
            }
        }
        return null;
    }

    private GoogleMap findGoogleMapViaPlugin(String mapId) {
        if (getBridge() == null) return null;
        PluginHandle handle = getBridge().getPlugin("CapacitorGoogleMaps");
        if (handle == null) return null;
        Object pluginInstance = handle.getInstance();
        if (pluginInstance == null) return null;

        try {
            Field mapsField = pluginInstance.getClass().getDeclaredField("maps");
            mapsField.setAccessible(true);
            Object mapsObj = mapsField.get(pluginInstance);
            if (!(mapsObj instanceof Map<?, ?>)) return null;

            Object capMap = ((Map<?, ?>) mapsObj).get(mapId);
            if (capMap == null) return null;

            Field googleMapField = capMap.getClass().getDeclaredField("googleMap");
            googleMapField.setAccessible(true);
            Object gmObj = googleMapField.get(capMap);
            if (gmObj instanceof GoogleMap) {
                return (GoogleMap) gmObj;
            }
        } catch (Throwable ignored) {
            return null;
        }
        return null;
    }
}
