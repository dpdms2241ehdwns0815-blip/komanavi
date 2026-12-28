package jp.komanavi.app;

import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.RectF;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.webkit.WebView;
import androidx.appcompat.app.AppCompatActivity;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.maps.CameraUpdateFactory;
import com.google.android.gms.maps.GoogleMap;
import com.google.android.gms.maps.MapView;
import com.google.android.gms.maps.UiSettings;
import com.google.android.gms.maps.model.CameraPosition;
import com.google.android.gms.maps.model.LatLng;
import com.google.android.gms.maps.model.LatLngBounds;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.WeakHashMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import org.json.JSONObject;

/**
 * Applies tight native Google Maps camera bounds (LatLngBounds) and zoom limits directly onto an
 * active @capacitor/google-maps MapView, handles instant native elastic spring-back on finger lift,
 * snappy native zoom/pan animations, warm pause/resume visibility toggling, and bitmap snapshots.
 */
@CapacitorPlugin(name = "NativeMapBounds")
public class NativeMapBoundsPlugin extends Plugin {
    private static final double METERS_PER_DEG_LAT = 111_320.0;
    private static final ExecutorService SNAPSHOT_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static final ConcurrentHashMap<String, MapConstraintSpec> CONSTRAINTS = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, AtomicLong> GESTURE_TOKENS = new ConcurrentHashMap<>();
    private static final Map<View, Boolean> PAUSED_MAP_VIEWS =
        Collections.synchronizedMap(new WeakHashMap<>());

    private static final class MapConstraintSpec {
        final double centerLat;
        final double centerLng;
        final double radiusMeters;
        final float fitZoom;
        final float minZoom;
        final float maxZoom;

        MapConstraintSpec(
            double centerLat,
            double centerLng,
            double radiusMeters,
            float fitZoom,
            float minZoom,
            float maxZoom
        ) {
            this.centerLat = centerLat;
            this.centerLng = centerLng;
            this.radiusMeters = radiusMeters;
            this.fitZoom = fitZoom;
            this.minZoom = minZoom;
            this.maxZoom = maxZoom;
        }
    }

    /** Called by NativeMapTouchGuard on ACTION_DOWN so pending post-fling checks never fight a new touch. */
    public static void onGestureStarted(String mapId) {
        if (mapId == null || mapId.isEmpty()) return;
        nextGestureToken(mapId);
    }

    /**
     * Called by NativeMapTouchGuard immediately on ACTION_UP / ACTION_CANCEL.
     * Enforces crisp, tactile elastic spring-back right as the finger leaves the glass (0ms JS bridge wait),
     * plus one short post-fling guard so fast flicks cannot coast outside the tight campus boundary.
     */
    public static void onGestureReleased(String mapId, View rawMapView) {
        if (mapId == null || mapId.isEmpty() || !(rawMapView instanceof MapView)) return;
        final MapConstraintSpec spec = CONSTRAINTS.get(mapId);
        if (spec == null || spec.radiusMeters <= 0.0) return;

        final long token = nextGestureToken(mapId);
        final MapView mapView = (MapView) rawMapView;

        // Immediate spring-back if the user lifted their finger while stretched past zoom or radius limit.
        checkAndSpringBack(mapId, mapView, spec, token, true);

        // Short follow-up check catches fast flings that coast across the tight boundary.
        MAIN_HANDLER.postDelayed(() -> {
            if (!isTokenCurrent(mapId, token)) return;
            MapConstraintSpec latest = CONSTRAINTS.get(mapId);
            if (latest == null || latest.radiusMeters <= 0.0 || !mapView.isAttachedToWindow()) return;
            checkAndSpringBack(mapId, mapView, latest, token, false);
        }, 145L);
    }

    private static long nextGestureToken(String mapId) {
        AtomicLong counter = GESTURE_TOKENS.get(mapId);
        if (counter == null) {
            AtomicLong created = new AtomicLong(0L);
            AtomicLong existing = GESTURE_TOKENS.putIfAbsent(mapId, created);
            counter = existing != null ? existing : created;
        }
        return counter.incrementAndGet();
    }

    private static boolean isTokenCurrent(String mapId, long token) {
        AtomicLong counter = GESTURE_TOKENS.get(mapId);
        return counter != null && counter.get() == token;
    }

    private static double computeAllowedPanRadiusMeters(double radiusMeters, float zoom, float fitZoom) {
        if (!Double.isFinite(radiusMeters) || radiusMeters <= 0.0) return 0.0;
        double deltaZoom = zoom - fitZoom;
        if (deltaZoom <= 0.08) return 0.0;
        double zoomFactor = 1.0 - Math.pow(2.0, -deltaZoom);
        double clampedFactor = Math.min(0.82, Math.max(0.0, zoomFactor * 0.92));
        return radiusMeters * clampedFactor;
    }

    private static void checkAndSpringBack(
        String mapId,
        MapView mapView,
        MapConstraintSpec spec,
        long token,
        boolean immediate
    ) {
        try {
            mapView.getMapAsync(googleMap -> {
                if (googleMap == null || !isTokenCurrent(mapId, token)) return;
                try {
                    CameraPosition pos = googleMap.getCameraPosition();
                    if (pos == null || pos.target == null) return;

                    float observedZoom = pos.zoom;
                    boolean zoomTooLow = observedZoom < spec.fitZoom - 0.03f;
                    boolean zoomTooHigh = observedZoom > spec.maxZoom + 0.05f;
                    float targetZoom = zoomTooLow
                        ? spec.fitZoom
                        : (zoomTooHigh ? spec.maxZoom : observedZoom);

                    double allowedPanMeters = computeAllowedPanRadiusMeters(
                        spec.radiusMeters,
                        targetZoom,
                        spec.fitZoom
                    );

                    double mLng = METERS_PER_DEG_LAT * Math.max(0.25, Math.cos(Math.toRadians(spec.centerLat)));
                    double dy = (pos.target.latitude - spec.centerLat) * METERS_PER_DEG_LAT;
                    double dx = (pos.target.longitude - spec.centerLng) * mLng;
                    double dist = Math.hypot(dx, dy);

                    double targetLat = pos.target.latitude;
                    double targetLng = pos.target.longitude;
                    boolean outOfBounds = false;

                    if (allowedPanMeters <= 1.0) {
                        if (dist > 4.0) {
                            targetLat = spec.centerLat;
                            targetLng = spec.centerLng;
                            outOfBounds = true;
                        }
                    } else if (dist > allowedPanMeters + 3.0) {
                        double scale = allowedPanMeters / dist;
                        targetLat = spec.centerLat + (dy * scale) / METERS_PER_DEG_LAT;
                        targetLng = spec.centerLng + (dx * scale) / mLng;
                        outOfBounds = true;
                    }

                    if (zoomTooLow || zoomTooHigh || outOfBounds) {
                        int durationMs = immediate ? 185 : 175;
                        LatLng target = new LatLng(targetLat, targetLng);
                        googleMap.animateCamera(
                            CameraUpdateFactory.newLatLngZoom(target, targetZoom),
                            durationMs,
                            null
                        );
                    }
                } catch (Throwable ignored) {
                    // Safe fallback to JS camera idle clamping
                }
            });
        } catch (Throwable ignored) {
            // Safe no-op if MapView is detaching
        }
    }

    @PluginMethod
    public void setObstacleRects(PluginCall call) {
        final String mapId = call.getString("mapId", "");
        if (mapId == null || mapId.isEmpty()) {
            call.resolve();
            return;
        }
        final boolean clear = Boolean.TRUE.equals(call.getBoolean("clear", false));
        if (clear) {
            NativeMapTouchGuard.clearObstacleRects(mapId);
            call.resolve();
            return;
        }
        JSArray rawRects = call.getArray("rects");
        List<RectF> parsed = new ArrayList<>();
        if (rawRects != null) {
            for (int i = 0; i < rawRects.length(); i++) {
                try {
                    JSONObject item = rawRects.optJSONObject(i);
                    if (item == null) continue;
                    double left = item.optDouble("left", Double.NaN);
                    double top = item.optDouble("top", Double.NaN);
                    double right = item.optDouble("right", Double.NaN);
                    double bottom = item.optDouble("bottom", Double.NaN);
                    if (
                        Double.isFinite(left) &&
                        Double.isFinite(top) &&
                        Double.isFinite(right) &&
                        Double.isFinite(bottom) &&
                        right > left &&
                        bottom > top
                    ) {
                        parsed.add(new RectF((float) left, (float) top, (float) right, (float) bottom));
                    }
                } catch (Throwable ignored) {
                    // Skip malformed rect entry
                }
            }
        }
        NativeMapTouchGuard.setObstacleRects(mapId, parsed);
        call.resolve();
    }

    @PluginMethod
    public void setConstraints(PluginCall call) {
        final String mapId = call.getString("mapId", "");
        final Double south = call.getDouble("south");
        final Double west = call.getDouble("west");
        final Double north = call.getDouble("north");
        final Double east = call.getDouble("east");
        final Double minZoom = call.getDouble("minZoom");
        final Double maxZoom = call.getDouble("maxZoom");
        final Double centerLat = call.getDouble("centerLat");
        final Double centerLng = call.getDouble("centerLng");
        final Double radiusMeters = call.getDouble("radiusMeters");
        final Double fitZoom = call.getDouble("fitZoom");
        final Double edgeSwipeInsetDp = call.getDouble("edgeSwipeInsetDp");
        final Boolean clear = call.getBoolean("clear", false);

        if (mapId == null || mapId.isEmpty()) {
            call.resolve();
            return;
        }

        if (Boolean.TRUE.equals(clear)) {
            CONSTRAINTS.remove(mapId);
            GESTURE_TOKENS.remove(mapId);
            NativeMapTouchGuard.clearMapConfig(mapId);
        } else {
            if (edgeSwipeInsetDp != null && Double.isFinite(edgeSwipeInsetDp)) {
                NativeMapTouchGuard.setEdgeSwipeInsetDp(mapId, edgeSwipeInsetDp.floatValue());
            }
            if (
                centerLat != null &&
                centerLng != null &&
                radiusMeters != null &&
                fitZoom != null &&
                Double.isFinite(centerLat) &&
                Double.isFinite(centerLng) &&
                Double.isFinite(radiusMeters) &&
                radiusMeters > 0.0 &&
                Double.isFinite(fitZoom)
            ) {
                float resolvedMinZoom = minZoom != null && Double.isFinite(minZoom)
                    ? minZoom.floatValue()
                    : Math.max(12f, fitZoom.floatValue() - 0.18f);
                float resolvedMaxZoom = maxZoom != null && Double.isFinite(maxZoom)
                    ? maxZoom.floatValue()
                    : 19.5f;
                CONSTRAINTS.put(
                    mapId,
                    new MapConstraintSpec(
                        centerLat,
                        centerLng,
                        radiusMeters,
                        fitZoom.floatValue(),
                        resolvedMinZoom,
                        resolvedMaxZoom
                    )
                );
            } else {
                CONSTRAINTS.remove(mapId);
            }
        }

        getBridge().executeOnMainThread(() -> {
            try {
                View rawView = findNativeMapView(mapId);
                if (!(rawView instanceof MapView)) {
                    call.resolve();
                    return;
                }
                MapView mapView = (MapView) rawView;
                mapView.getMapAsync(googleMap -> {
                    if (googleMap != null) {
                        applyToGoogleMap(
                            googleMap,
                            Boolean.TRUE.equals(clear),
                            south,
                            west,
                            north,
                            east,
                            minZoom,
                            maxZoom
                        );
                    }
                });
            } catch (Throwable ignored) {
                // Never fail JS bridge if Google Maps is detaching
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void setMapVisible(PluginCall call) {
        final String mapId = call.getString("mapId", "");
        final boolean visible = Boolean.TRUE.equals(call.getBoolean("visible", true));
        final boolean pauseWhenHidden = Boolean.TRUE.equals(call.getBoolean("pause", false));
        final Double leftDp = call.getDouble("left");
        final Double topDp = call.getDouble("top");
        final Double widthDp = call.getDouble("width");
        final Double heightDp = call.getDouble("height");
        final boolean hasBounds =
            leftDp != null &&
            topDp != null &&
            widthDp != null &&
            heightDp != null &&
            Double.isFinite(leftDp) &&
            Double.isFinite(topDp) &&
            Double.isFinite(widthDp) &&
            Double.isFinite(heightDp) &&
            widthDp >= 20.0 &&
            heightDp >= 20.0;
        if (mapId == null || mapId.isEmpty()) {
            call.resolve();
            return;
        }

        getBridge().executeOnMainThread(() -> {
            try {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                View tagged = findTaggedContainer(mapId);
                int targetVisibility = visible ? View.VISIBLE : View.INVISIBLE;
                if (tagged != null) {
                    View mapViewRaw = findMapViewRecursive(tagged);
                    if (visible) {
                        tagged.setTranslationX(0f);
                        tagged.setTranslationY(0f);
                        tagged.setBackgroundColor(Color.TRANSPARENT);
                        tagged.setVisibility(targetVisibility);
                        if (mapViewRaw != null) {
                            if (hasBounds && webView != null) {
                                float density = webView.getResources().getDisplayMetrics().density;
                                int targetLeftPx = (int) Math.round(leftDp * density);
                                int targetTopPx = (int) Math.round(topDp * density);
                                int targetWidthPx = Math.max(1, (int) Math.round(widthDp * density));
                                int targetHeightPx = Math.max(1, (int) Math.round(heightDp * density));
                                ViewGroup.LayoutParams rawLp = mapViewRaw.getLayoutParams();
                                if (rawLp instanceof ViewGroup.MarginLayoutParams) {
                                    ViewGroup.MarginLayoutParams lp = (ViewGroup.MarginLayoutParams) rawLp;
                                    boolean layoutChanged =
                                        lp.leftMargin != targetLeftPx ||
                                        lp.topMargin != targetTopPx ||
                                        lp.width != targetWidthPx ||
                                        lp.height != targetHeightPx;
                                    mapViewRaw.setTranslationX(0f);
                                    mapViewRaw.setTranslationY(0f);
                                    if (layoutChanged) {
                                        lp.leftMargin = targetLeftPx;
                                        lp.topMargin = targetTopPx;
                                        lp.width = targetWidthPx;
                                        lp.height = targetHeightPx;
                                        mapViewRaw.setLayoutParams(lp);
                                        mapViewRaw.requestLayout();
                                    }
                                }
                            }
                            mapViewRaw.setVisibility(targetVisibility);
                            resumeMapViewIfPaused(mapViewRaw);
                            mapViewRaw.invalidate();
                        }
                        if (tagged.getWidth() == 0 || tagged.getHeight() == 0) {
                            tagged.requestLayout();
                        }
                        // Guarantee WebView stays transparent and above the native MapView container.
                        if (webView != null) {
                            webView.setBackgroundColor(Color.TRANSPARENT);
                            ViewParent parent = webView.getParent();
                            if (parent instanceof ViewGroup) {
                                ViewGroup group = (ViewGroup) parent;
                                int childCount = group.getChildCount();
                                if (childCount > 1 && group.indexOfChild(webView) != childCount - 1) {
                                    webView.bringToFront();
                                }
                            }
                            webView.invalidate();
                        }
                    } else {
                        if (mapViewRaw != null) {
                            if (pauseWhenHidden) {
                                pauseMapViewIfActive(mapViewRaw);
                            }
                            mapViewRaw.setVisibility(targetVisibility);
                        }
                        tagged.setVisibility(targetVisibility);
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

    private void pauseMapViewIfActive(View rawView) {
        if (!(rawView instanceof MapView)) return;
        if (Boolean.TRUE.equals(PAUSED_MAP_VIEWS.get(rawView))) return;
        try {
            ((MapView) rawView).onPause();
            PAUSED_MAP_VIEWS.put(rawView, Boolean.TRUE);
        } catch (Throwable ignored) {
            // Safe no-op if already paused or destroying
        }
    }

    private void resumeMapViewIfPaused(View rawView) {
        if (!(rawView instanceof MapView)) return;
        if (!Boolean.TRUE.equals(PAUSED_MAP_VIEWS.get(rawView))) return;
        AppCompatActivity activity = getActivity();
        if (activity != null && !activity.getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) {
            return;
        }
        try {
            ((MapView) rawView).onResume();
            PAUSED_MAP_VIEWS.remove(rawView);
        } catch (Throwable ignored) {
            // Safe no-op if not ready
        }
    }

    @PluginMethod
    public void animateCameraSnappy(PluginCall call) {
        final String mapId = call.getString("mapId", "");
        final Double lat = call.getDouble("lat");
        final Double lng = call.getDouble("lng");
        final Double zoom = call.getDouble("zoom");
        final int durationMsRaw = call.getInt("durationMs", 190);
        final int durationMs = Math.max(80, Math.min(500, durationMsRaw));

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
    public void zoomBySnappy(PluginCall call) {
        final String mapId = call.getString("mapId", "");
        final Double delta = call.getDouble("delta");
        final Double minZoomArg = call.getDouble("minZoom");
        final Double maxZoomArg = call.getDouble("maxZoom");
        final Double recenterLat = call.getDouble("recenterLat");
        final Double recenterLng = call.getDouble("recenterLng");
        final int durationMsRaw = call.getInt("durationMs", 170);
        final int durationMs = Math.max(80, Math.min(400, durationMsRaw));

        if (mapId == null || mapId.isEmpty() || delta == null || !Double.isFinite(delta)) {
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
                        CameraPosition pos = googleMap.getCameraPosition();
                        MapConstraintSpec spec = CONSTRAINTS.get(mapId);
                        float floorZoom = minZoomArg != null && Double.isFinite(minZoomArg)
                            ? minZoomArg.floatValue()
                            : (spec != null ? spec.fitZoom : 2f);
                        float ceilZoom = maxZoomArg != null && Double.isFinite(maxZoomArg)
                            ? maxZoomArg.floatValue()
                            : (spec != null ? spec.maxZoom : 19.5f);
                        float nextZoom = Math.max(floorZoom, Math.min(ceilZoom, pos.zoom + delta.floatValue()));

                        if (
                            delta < 0.0 &&
                            nextZoom <= floorZoom + 0.06f &&
                            recenterLat != null &&
                            recenterLng != null &&
                            Double.isFinite(recenterLat) &&
                            Double.isFinite(recenterLng)
                        ) {
                            googleMap.animateCamera(
                                CameraUpdateFactory.newLatLngZoom(new LatLng(recenterLat, recenterLng), floorZoom),
                                durationMs,
                                null
                            );
                        } else {
                            googleMap.animateCamera(CameraUpdateFactory.zoomTo(nextZoom), durationMs, null);
                        }
                        JSObject out = new JSObject();
                        out.put("animated", true);
                        out.put("zoom", nextZoom);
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
        final int timeoutMsRaw = call.getInt("timeoutMs", 240);
        final long timeoutMs = Math.max(60L, Math.min(2000L, timeoutMsRaw));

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
                out.put("loaded", false);
                call.resolve(out);
            }
        };
        MAIN_HANDLER.postDelayed(resolveFallback, timeoutMs);

        getBridge().executeOnMainThread(() -> {
            try {
                View rawView = findNativeMapView(mapId);
                if (!(rawView instanceof MapView)) {
                    MAIN_HANDLER.removeCallbacks(resolveFallback);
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
                            MAIN_HANDLER.removeCallbacks(resolveFallback);
                            try {
                                googleMap.setOnMapLoadedCallback(null);
                            } catch (Throwable ignored) {
                            }
                            if (finished.compareAndSet(false, true)) {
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
        MAIN_HANDLER.postDelayed(resolveEmpty, 1200L);

        getBridge().executeOnMainThread(() -> {
            try {
                View tagged = findTaggedContainer(mapId);
                View rawView = tagged != null ? findMapViewRecursive(tagged) : null;
                if (!(rawView instanceof MapView) || (tagged != null && tagged.getVisibility() != View.VISIBLE)) {
                    MAIN_HANDLER.removeCallbacks(resolveEmpty);
                    resolveEmpty.run();
                    return;
                }
                MapView mapView = (MapView) rawView;
                mapView.getMapAsync(googleMap -> {
                    if (googleMap == null || finished.get()) {
                        MAIN_HANDLER.removeCallbacks(resolveEmpty);
                        resolveEmpty.run();
                        return;
                    }
                    try {
                        googleMap.snapshot((Bitmap bitmap) -> {
                            MAIN_HANDLER.removeCallbacks(resolveEmpty);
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
                        MAIN_HANDLER.removeCallbacks(resolveEmpty);
                        resolveEmpty.run();
                    }
                });
            } catch (Throwable ignored) {
                MAIN_HANDLER.removeCallbacks(resolveEmpty);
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

    private void applyToGoogleMap(
        GoogleMap googleMap,
        boolean clear,
        Double south,
        Double west,
        Double north,
        Double east,
        Double minZoom,
        Double maxZoom
    ) {
        try {
            UiSettings ui = googleMap.getUiSettings();
            if (ui != null) {
                ui.setTiltGesturesEnabled(false);
                ui.setRotateGesturesEnabled(false);
                ui.setCompassEnabled(false);
                ui.setMapToolbarEnabled(false);
                ui.setIndoorLevelPickerEnabled(false);
                ui.setScrollGesturesEnabledDuringRotateOrZoom(true);
            }
            // Detach CapacitorGoogleMap's unused cluster-debounce OnCameraMoveListener so 60/120Hz
            // panning & pinching avoids per-frame Main-Thread Coroutine allocation/cancellation churn.
            googleMap.setOnCameraMoveListener(null);

            if (clear) {
                googleMap.resetMinMaxZoomPreference();
                googleMap.setLatLngBoundsForCameraTarget(null);
                return;
            }

            if (minZoom != null && Double.isFinite(minZoom)) {
                googleMap.setMinZoomPreference(minZoom.floatValue());
            }
            if (maxZoom != null && Double.isFinite(maxZoom)) {
                googleMap.setMaxZoomPreference(maxZoom.floatValue());
            }
            if (
                south != null &&
                west != null &&
                north != null &&
                east != null &&
                Double.isFinite(south) &&
                Double.isFinite(west) &&
                Double.isFinite(north) &&
                Double.isFinite(east)
            ) {
                LatLngBounds bounds = new LatLngBounds(new LatLng(south, west), new LatLng(north, east));
                googleMap.setLatLngBoundsForCameraTarget(bounds);
            }
        } catch (Throwable ignored) {
            // Safe fallback to JS camera idle clamping
        }
    }
}
