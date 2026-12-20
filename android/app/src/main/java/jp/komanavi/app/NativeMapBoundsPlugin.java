package jp.komanavi.app;

import android.graphics.Bitmap;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.maps.CameraUpdateFactory;
import com.google.android.gms.maps.GoogleMap;
import com.google.android.gms.maps.MapView;
import com.google.android.gms.maps.model.LatLng;
import java.io.ByteArrayOutputStream;
import java.lang.reflect.Constructor;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Applies hard native Google Maps camera bounds (LatLngBounds) and minimum zoom preference
 * onto an active @capacitor/google-maps MapView, and provides fast native visibility toggling
 * + bitmap snapshot capture for seamless chapter swipe transitions without fixed-window artifacts.
 */
@CapacitorPlugin(name = "NativeMapBounds")
public class NativeMapBoundsPlugin extends Plugin {
    private static final ExecutorService SNAPSHOT_EXECUTOR = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    @PluginMethod
    public void setConstraints(PluginCall call) {
        final String mapId = call.getString("mapId", "");
        final Double south = call.getDouble("south");
        final Double west = call.getDouble("west");
        final Double north = call.getDouble("north");
        final Double east = call.getDouble("east");
        final Double minZoom = call.getDouble("minZoom");
        final Double maxZoom = call.getDouble("maxZoom");
        final Double edgeSwipeInsetDp = call.getDouble("edgeSwipeInsetDp");
        final Boolean clear = call.getBoolean("clear", false);

        if (mapId == null || mapId.isEmpty()) {
            call.resolve();
            return;
        }

        if (Boolean.TRUE.equals(clear)) {
            NativeMapTouchGuard.clearMapConfig(mapId);
        } else if (edgeSwipeInsetDp != null && !Double.isNaN(edgeSwipeInsetDp) && !Double.isInfinite(edgeSwipeInsetDp)) {
            NativeMapTouchGuard.setEdgeSwipeInsetDp(mapId, edgeSwipeInsetDp.floatValue());
        }

        getBridge().executeOnMainThread(() -> {
            try {
                View mapView = findNativeMapView(mapId);
                if (mapView == null) {
                    call.resolve();
                    return;
                }
                applyConstraintsToMapView(mapView, Boolean.TRUE.equals(clear), south, west, north, east, minZoom, maxZoom);
            } catch (Exception ignored) {
                // Never fail JS bridge if Google Maps reflection is unavailable
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void setMapVisible(PluginCall call) {
        final String mapId = call.getString("mapId", "");
        final boolean visible = Boolean.TRUE.equals(call.getBoolean("visible", true));
        if (mapId == null || mapId.isEmpty()) {
            call.resolve();
            return;
        }

        getBridge().executeOnMainThread(() -> {
            try {
                View tagged = findTaggedContainer(mapId);
                int targetVisibility = visible ? View.VISIBLE : View.INVISIBLE;
                if (tagged != null) {
                    tagged.setVisibility(targetVisibility);
                    View mapView = findMapViewRecursive(tagged);
                    if (mapView != null) {
                        mapView.setVisibility(targetVisibility);
                    }
                }
                if (!visible) {
                    NativeMapTouchGuard.resetActiveGesture();
                }
            } catch (Throwable ignored) {
                // Ignore transient state when map is unmounting
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void animateCameraSnappy(PluginCall call) {
        final String mapId = call.getString("mapId", "");
        final Double lat = call.getDouble("lat");
        final Double lng = call.getDouble("lng");
        final Double zoom = call.getDouble("zoom");
        final int durationMsRaw = call.getInt("durationMs", 220);
        final int durationMs = Math.max(80, Math.min(600, durationMsRaw));

        if (mapId == null || mapId.isEmpty() || lat == null || lng == null || !Double.isFinite(lat) || !Double.isFinite(lng)) {
            JSObject out = new JSObject();
            out.put("animated", false);
            call.resolve(out);
            return;
        }

        getBridge().executeOnMainThread(() -> {
            try {
                View rawView = findNativeMapView(mapId);
                if (!(rawView instanceof MapView)) {
                    JSObject out = new JSObject();
                    out.put("animated", false);
                    call.resolve(out);
                    return;
                }
                MapView mapView = (MapView) rawView;
                mapView.getMapAsync(googleMap -> {
                    if (googleMap == null) {
                        JSObject out = new JSObject();
                        out.put("animated", false);
                        call.resolve(out);
                        return;
                    }
                    try {
                        LatLng target = new LatLng(lat, lng);
                        if (zoom != null && Double.isFinite(zoom)) {
                            googleMap.animateCamera(CameraUpdateFactory.newLatLngZoom(target, zoom.floatValue()), durationMs, null);
                        } else {
                            googleMap.animateCamera(CameraUpdateFactory.newLatLng(target), durationMs, null);
                        }
                        JSObject out = new JSObject();
                        out.put("animated", true);
                        call.resolve(out);
                    } catch (Throwable ignored) {
                        JSObject out = new JSObject();
                        out.put("animated", false);
                        call.resolve(out);
                    }
                });
            } catch (Throwable ignored) {
                JSObject out = new JSObject();
                out.put("animated", false);
                call.resolve(out);
            }
        });
    }

    @PluginMethod
    public void waitForMapLoaded(PluginCall call) {
        final String mapId = call.getString("mapId", "");
        final int timeoutMsRaw = call.getInt("timeoutMs", 450);
        final long timeoutMs = Math.max(80L, Math.min(2000L, timeoutMsRaw));

        if (mapId == null || mapId.isEmpty()) {
            JSObject out = new JSObject();
            out.put("loaded", false);
            call.resolve(out);
            return;
        }

        final AtomicBoolean finished = new AtomicBoolean(false);
        final Runnable resolveFallback = () -> {
            if (finished.compareAndSet(false, true)) {
                JSObject out = new JSObject();
                out.put("loaded", true);
                call.resolve(out);
            }
        };
        mainHandler.postDelayed(resolveFallback, timeoutMs);

        getBridge().executeOnMainThread(() -> {
            try {
                View rawView = findNativeMapView(mapId);
                if (!(rawView instanceof MapView)) {
                    mainHandler.removeCallbacks(resolveFallback);
                    if (finished.compareAndSet(false, true)) {
                        JSObject out = new JSObject();
                        out.put("loaded", false);
                        call.resolve(out);
                    }
                    return;
                }
                MapView mapView = (MapView) rawView;
                mapView.getMapAsync(googleMap -> {
                    if (googleMap == null || finished.get()) return;
                    try {
                        googleMap.setOnMapLoadedCallback(() -> {
                            mainHandler.removeCallbacks(resolveFallback);
                            if (finished.compareAndSet(false, true)) {
                                try {
                                    googleMap.setOnMapLoadedCallback(null);
                                } catch (Throwable ignored) {
                                }
                                JSObject out = new JSObject();
                                out.put("loaded", true);
                                call.resolve(out);
                            }
                        });
                    } catch (Throwable ignored) {
                        resolveFallback.run();
                    }
                });
            } catch (Throwable ignored) {
                resolveFallback.run();
            }
        });
    }

    @PluginMethod
    public void captureSnapshot(PluginCall call) {
        final String mapId = call.getString("mapId", "");
        final int maxWidthPx = Math.max(240, Math.min(960, call.getInt("maxWidthPx", 540)));
        final int quality = Math.max(40, Math.min(95, call.getInt("quality", 80)));

        if (mapId == null || mapId.isEmpty()) {
            JSObject out = new JSObject();
            out.put("dataUrl", "");
            call.resolve(out);
            return;
        }

        final AtomicBoolean finished = new AtomicBoolean(false);
        final Runnable resolveEmpty = () -> {
            if (finished.compareAndSet(false, true)) {
                JSObject out = new JSObject();
                out.put("dataUrl", "");
                call.resolve(out);
            }
        };
        mainHandler.postDelayed(resolveEmpty, 1200L);

        getBridge().executeOnMainThread(() -> {
            try {
                View tagged = findTaggedContainer(mapId);
                View rawView = tagged != null ? findMapViewRecursive(tagged) : null;
                if (!(rawView instanceof MapView) || (tagged != null && tagged.getVisibility() != View.VISIBLE)) {
                    mainHandler.removeCallbacks(resolveEmpty);
                    resolveEmpty.run();
                    return;
                }
                MapView mapView = (MapView) rawView;
                mapView.getMapAsync(googleMap -> {
                    if (googleMap == null || finished.get()) {
                        mainHandler.removeCallbacks(resolveEmpty);
                        resolveEmpty.run();
                        return;
                    }
                    try {
                        googleMap.snapshot((Bitmap bitmap) -> {
                            mainHandler.removeCallbacks(resolveEmpty);
                            if (bitmap == null) {
                                resolveEmpty.run();
                                return;
                            }
                            SNAPSHOT_EXECUTOR.execute(() -> {
                                String dataUrl = "";
                                Bitmap scaled = null;
                                try {
                                    int srcW = bitmap.getWidth();
                                    int srcH = bitmap.getHeight();
                                    if (srcW > 0 && srcH > 0) {
                                        Bitmap target = bitmap;
                                        if (srcW > maxWidthPx) {
                                            int targetW = maxWidthPx;
                                            int targetH = Math.max(1, Math.round((srcH * (float) targetW) / srcW));
                                            scaled = Bitmap.createScaledBitmap(bitmap, targetW, targetH, true);
                                            target = scaled;
                                        }
                                        ByteArrayOutputStream baos = new ByteArrayOutputStream(24 * 1024);
                                        target.compress(Bitmap.CompressFormat.JPEG, quality, baos);
                                        String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
                                        dataUrl = "data:image/jpeg;base64," + b64;
                                    }
                                } catch (Throwable ignored) {
                                    dataUrl = "";
                                } finally {
                                    if (scaled != null && scaled != bitmap && !scaled.isRecycled()) {
                                        scaled.recycle();
                                    }
                                    if (!bitmap.isRecycled()) {
                                        bitmap.recycle();
                                    }
                                }
                                if (finished.compareAndSet(false, true)) {
                                    JSObject out = new JSObject();
                                    out.put("dataUrl", dataUrl);
                                    call.resolve(out);
                                }
                            });
                        });
                    } catch (Throwable ignored) {
                        mainHandler.removeCallbacks(resolveEmpty);
                        resolveEmpty.run();
                    }
                });
            } catch (Throwable ignored) {
                mainHandler.removeCallbacks(resolveEmpty);
                resolveEmpty.run();
            }
        });
    }

    private View findTaggedContainer(String mapId) {
        if (getBridge() == null || getBridge().getWebView() == null) return null;
        ViewParent parent = getBridge().getWebView().getParent();
        if (!(parent instanceof ViewGroup)) return null;
        return ((ViewGroup) parent).findViewWithTag(mapId);
    }

    private View findNativeMapView(String mapId) {
        View tagged = findTaggedContainer(mapId);
        if (tagged == null) return null;
        return findMapViewRecursive(tagged);
    }

    private View findMapViewRecursive(View view) {
        if (view == null) return null;
        if ("com.google.android.gms.maps.MapView".equals(view.getClass().getName())) {
            return view;
        }
        if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) view;
            for (int i = 0; i < group.getChildCount(); i++) {
                View found = findMapViewRecursive(group.getChildAt(i));
                if (found != null) return found;
            }
        }
        return null;
    }

    private void applyConstraintsToMapView(
        View mapView,
        boolean clear,
        Double south,
        Double west,
        Double north,
        Double east,
        Double minZoom,
        Double maxZoom
    ) throws Exception {
        ClassLoader cl = mapView.getClass().getClassLoader();
        Class<?> callbackIface = Class.forName("com.google.android.gms.maps.OnMapReadyCallback", false, cl);
        Object proxy = Proxy.newProxyInstance(
            cl,
            new Class<?>[] { callbackIface },
            (p, method, args) -> {
                if ("onMapReady".equals(method.getName()) && args != null && args.length == 1 && args[0] != null) {
                    applyToGoogleMap(args[0], cl, clear, south, west, north, east, minZoom, maxZoom);
                }
                return null;
            }
        );
        Method getMapAsync = mapView.getClass().getMethod("getMapAsync", callbackIface);
        getMapAsync.invoke(mapView, proxy);
    }

    private void applyToGoogleMap(
        Object googleMap,
        ClassLoader cl,
        boolean clear,
        Double south,
        Double west,
        Double north,
        Double east,
        Double minZoom,
        Double maxZoom
    ) {
        try {
            Class<?> googleMapCls = googleMap.getClass();
            Class<?> latLngBoundsCls = Class.forName("com.google.android.gms.maps.model.LatLngBounds", false, cl);

            if (clear) {
                googleMapCls.getMethod("resetMinMaxZoomPreference").invoke(googleMap);
                googleMapCls.getMethod("setLatLngBoundsForCameraTarget", latLngBoundsCls).invoke(googleMap, new Object[] { null });
                return;
            }

            if (minZoom != null && Double.isFinite(minZoom)) {
                googleMapCls.getMethod("setMinZoomPreference", float.class).invoke(googleMap, minZoom.floatValue());
            }
            if (maxZoom != null && Double.isFinite(maxZoom)) {
                googleMapCls.getMethod("setMaxZoomPreference", float.class).invoke(googleMap, maxZoom.floatValue());
            }
            if (south != null && west != null && north != null && east != null) {
                Class<?> latLngCls = Class.forName("com.google.android.gms.maps.model.LatLng", false, cl);
                Constructor<?> latLngCtor = latLngCls.getConstructor(double.class, double.class);
                Object sw = latLngCtor.newInstance(south, west);
                Object ne = latLngCtor.newInstance(north, east);
                Constructor<?> boundsCtor = latLngBoundsCls.getConstructor(latLngCls, latLngCls);
                Object bounds = boundsCtor.newInstance(sw, ne);
                googleMapCls.getMethod("setLatLngBoundsForCameraTarget", latLngBoundsCls).invoke(googleMap, bounds);
            }
        } catch (Exception ignored) {
            // Safe fallback to JS camera idle clamping
        }
    }
}
