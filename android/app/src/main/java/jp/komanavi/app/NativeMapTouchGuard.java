package jp.komanavi.app;

import android.annotation.SuppressLint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.PluginHandle;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONObject;

/**
 * Thread-safe, gesture-locked WebView touch router for @capacitor/google-maps on Android.
 *
 * Replaces CapacitorGoogleMapsPlugin's built-in OnTouchListener which:
 *  1) calls webView.onTouchEvent(event) from a background Capacitor plugin thread,
 *  2) mutates cachedTouchEvents concurrently across Main and Plugin threads, and
 *  3) re-queries isMapInFocus on every ACTION_MOVE, splitting drags mid-gesture and leaving
 *     WebView with unclosed touch streams (causing full-app touch freezes and broken map swipes).
 *
 * This guard keeps ALL touch routing on the Android Main UI Thread, decides ownership ONCE on
 * ACTION_DOWN (locking until ACTION_UP/ACTION_CANCEL), bypasses configured left/right edge swipe
 * rails synchronously at 0ms, and enforces a 120ms fail-open timeout back to WebView so touches
 * can never hang or freeze the app.
 */
public final class NativeMapTouchGuard {
    private static final long HIT_TEST_TIMEOUT_MS = 120L;

    private enum Owner {
        NONE,
        PENDING,
        WEBVIEW,
        MAP
    }

    private static final ConcurrentHashMap<String, Float> edgeSwipeInsetsDp = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, List<RectF>> mapObstacleRectsCss = new ConcurrentHashMap<>();
    private static final float OBSTACLE_PAD_CSS_PX = 8f;
    private static volatile NativeMapTouchGuard activeInstance;

    private final Bridge bridge;
    private final WebView webView;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final List<MotionEvent> pendingEvents = new ArrayList<>();

    private Owner gestureOwner = Owner.NONE;
    private long gestureToken = 0L;
    private String lockedMapId = null;
    private Object lockedMapObj = null;
    private View lockedMapView = null;
    private Rect lockedMapBounds = null;
    private Runnable pendingTimeoutRunnable = null;
    private boolean replayingToWebView = false;

    // Cached reflection handles so ACTION_DOWN / ACTION_MOVE never pay per-frame reflection cost.
    private volatile Field cachedMapsField = null;
    private volatile Field cachedTouchEnabledField = null;
    private volatile Method cachedGetMapBoundsMethod = null;
    private volatile Method cachedGetConfigMethod = null;
    private volatile Method cachedGetDprMethod = null;

    private NativeMapTouchGuard(Bridge bridge, WebView webView) {
        this.bridge = bridge;
        this.webView = webView;
    }

    public static void setEdgeSwipeInsetDp(String mapId, float insetDp) {
        if (mapId == null || mapId.isEmpty()) return;
        if (insetDp <= 0f) {
            edgeSwipeInsetsDp.remove(mapId);
        } else {
            edgeSwipeInsetsDp.put(mapId, insetDp);
        }
    }

    public static void setObstacleRects(String mapId, List<RectF> rectsCss) {
        if (mapId == null || mapId.isEmpty()) return;
        if (rectsCss == null) {
            mapObstacleRectsCss.remove(mapId);
        } else {
            mapObstacleRectsCss.put(mapId, new ArrayList<>(rectsCss));
        }
    }

    public static void clearObstacleRects(String mapId) {
        if (mapId == null || mapId.isEmpty()) return;
        mapObstacleRectsCss.remove(mapId);
    }

    public static void clearMapConfig(String mapId) {
        if (mapId == null || mapId.isEmpty()) return;
        edgeSwipeInsetsDp.remove(mapId);
        mapObstacleRectsCss.remove(mapId);
    }

    public static void resetActiveGesture() {
        NativeMapTouchGuard inst = activeInstance;
        if (inst != null) {
            inst.postReset();
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    public static void install(Bridge bridge, WebView webView) {
        if (bridge == null || webView == null) return;
        NativeMapTouchGuard guard = new NativeMapTouchGuard(bridge, webView);
        activeInstance = guard;
        webView.setOnTouchListener((v, event) -> guard.onWebViewTouch(v, event));
    }

    private void postReset() {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            resetGestureOnMainThread(true);
        } else {
            mainHandler.post(() -> resetGestureOnMainThread(true));
        }
    }

    private boolean onWebViewTouch(View view, MotionEvent event) {
        if (event == null) return false;
        if (replayingToWebView || event.getSource() == -1) {
            return false;
        }

        final int action = event.getActionMasked();

        if (action == MotionEvent.ACTION_DOWN) {
            // Always start a fresh gesture cleanly so an interrupted stream can never wedge future touches.
            resetGestureOnMainThread(false);

            Map<?, ?> maps = getPluginMaps();
            if (maps == null || maps.isEmpty()) {
                gestureOwner = Owner.WEBVIEW;
                return false;
            }

            Map<?, ?> touchEnabled = getPluginTouchEnabled();
            final float touchX = event.getX();
            final float touchY = event.getY();
            final float density = webView.getResources().getDisplayMetrics().density;

            boolean anyMapContainsPoint = false;
            boolean blockedByEdgeRail = false;
            float hitDensity = density > 0f ? density : 1f;
            int matchingMapCount = 0;
            String singleMapId = null;
            Object singleMapObj = null;
            View singleMapContainer = null;
            Rect singleMapBounds = null;

            for (Map.Entry<?, ?> entry : maps.entrySet()) {
                Object keyObj = entry.getKey();
                Object mapObj = entry.getValue();
                if (!(keyObj instanceof String) || mapObj == null) continue;
                String id = (String) keyObj;
                if (touchEnabled != null && Boolean.FALSE.equals(touchEnabled.get(id))) {
                    continue;
                }
                View container = findNativeMapContainer(id);
                if (container == null || container.getVisibility() != View.VISIBLE || !container.isShown()) {
                    continue;
                }
                Rect bounds = getMapBounds(mapObj);
                if (bounds == null || !bounds.contains((int) touchX, (int) touchY)) {
                    continue;
                }
                anyMapContainsPoint = true;
                matchingMapCount++;
                singleMapId = id;
                singleMapObj = mapObj;
                singleMapContainer = container;
                singleMapBounds = bounds;
                float dpr = getMapDevicePixelRatio(mapObj, density);
                if (dpr > 0f) {
                    hitDensity = dpr;
                }
                Float insetDp = edgeSwipeInsetsDp.get(id);
                if (insetDp != null && insetDp > 0f) {
                    float insetPx = insetDp * hitDensity;
                    if (touchX <= bounds.left + insetPx || touchX >= bounds.right - insetPx) {
                        blockedByEdgeRail = true;
                    }
                }
            }

            if (!anyMapContainsPoint || blockedByEdgeRail) {
                gestureOwner = Owner.WEBVIEW;
                return false;
            }

            final double cssX = touchX / (hitDensity > 0f ? hitDensity : 1f);
            final double cssY = touchY / (hitDensity > 0f ? hitDensity : 1f);

            // 0ms Native Fast-Path: when a single visible map owns this point and its interactive
            // WebView obstacle rects have been synced, route touches strictly outside every obstacle
            // directly to MapView, and immediately yield touches inside any obstacle to WebView at
            // 0ms so buttons, inputs, cards, and modals never suffer evaluateJavascript stalls or
            // dropped clicks from async MotionEvent replay.
            if (matchingMapCount == 1 && singleMapId != null && singleMapObj != null) {
                List<RectF> obstacles = mapObstacleRectsCss.get(singleMapId);
                if (obstacles != null) {
                    if (hitsAnyObstacle(obstacles, (float) cssX, (float) cssY)) {
                        gestureOwner = Owner.WEBVIEW;
                        return false;
                    }
                    View targetMapView = singleMapContainer != null
                        ? findMapViewRecursive(singleMapContainer)
                        : findNativeMapView(singleMapId);
                    if (targetMapView != null && targetMapView.isShown()) {
                        gestureOwner = Owner.MAP;
                        lockedMapId = singleMapId;
                        lockedMapObj = singleMapObj;
                        lockedMapView = targetMapView;
                        lockedMapBounds = singleMapBounds != null ? singleMapBounds : getMapBounds(singleMapObj);
                        NativeMapBoundsPlugin.onGestureStarted(singleMapId);
                        dispatchToMapView(lockedMapObj, lockedMapView, event);
                        return true;
                    }
                }
            }

            // Fallback DOM hit-test via WebView JS (callback guaranteed on Main Thread) when the touch
            // lands near/inside floating WebView controls or before obstacle rects have synced.
            gestureOwner = Owner.PENDING;
            final long token = ++gestureToken;
            pendingEvents.add(MotionEvent.obtain(event));

            final String js =
                "(function(){try{var e=document.elementFromPoint("
                    + cssX
                    + ","
                    + cssY
                    + ");if(!e)return '';if(e.closest&&e.closest('[data-map-edge-swipe]'))return '';var id=(e.dataset&&e.dataset.internalId)||'';if(!id)return '';if(e.closest&&e.closest('[data-komanavi-overlay=\"true\"]')&&!e.closest('[data-native-map-modal=\"true\"]'))return '';return id;}catch(err){return '';}})()";

            pendingTimeoutRunnable = () -> {
                if (token == gestureToken && gestureOwner == Owner.PENDING) {
                    resolvePendingGesture(Owner.WEBVIEW, null, null, null);
                }
            };
            mainHandler.postDelayed(pendingTimeoutRunnable, HIT_TEST_TIMEOUT_MS);

            try {
                webView.evaluateJavascript(js, rawValue -> {
                    if (token != gestureToken || gestureOwner != Owner.PENDING) {
                        return;
                    }
                    String hitMapId = decodeJsString(rawValue);
                    if (hitMapId != null && !hitMapId.isEmpty()) {
                        Map<?, ?> currentMaps = getPluginMaps();
                        Map<?, ?> currentTouchEnabled = getPluginTouchEnabled();
                        Object targetMap = currentMaps != null ? currentMaps.get(hitMapId) : null;
                        boolean enabled =
                            currentTouchEnabled == null || !Boolean.FALSE.equals(currentTouchEnabled.get(hitMapId));
                        View targetMapView = targetMap != null ? findNativeMapView(hitMapId) : null;
                        if (targetMap != null && enabled && targetMapView != null && targetMapView.isShown()) {
                            resolvePendingGesture(Owner.MAP, hitMapId, targetMap, targetMapView);
                            return;
                        }
                    }
                    resolvePendingGesture(Owner.WEBVIEW, null, null, null);
                });
            } catch (Throwable ignored) {
                resolvePendingGesture(Owner.WEBVIEW, null, null, null);
            }
            return true;
        }

        if (gestureOwner == Owner.PENDING) {
            pendingEvents.add(MotionEvent.obtain(event));
            return true;
        }

        if (gestureOwner == Owner.MAP) {
            boolean stillValid = isLockedMapStillInteractive();
            if (stillValid) {
                dispatchToMapView(lockedMapObj, lockedMapView, event);
            }
            if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL || !stillValid) {
                if (!stillValid && lockedMapView != null) {
                    sendSyntheticCancel(lockedMapObj, lockedMapView);
                } else if (stillValid && action == MotionEvent.ACTION_UP && lockedMapId != null && lockedMapView != null) {
                    NativeMapBoundsPlugin.onGestureReleased(lockedMapId, lockedMapView);
                }
                resetGestureOnMainThread(false);
            }
            return true;
        }

        if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
            gestureOwner = Owner.NONE;
        }
        return false;
    }

    private void resolvePendingGesture(Owner owner, String mapId, Object mapObj, View mapView) {
        cancelTimeout();
        gestureOwner = owner;
        lockedMapId = mapId;
        lockedMapObj = mapObj;
        lockedMapView = mapView;
        lockedMapBounds = (owner == Owner.MAP && mapObj != null) ? getMapBounds(mapObj) : null;
        if (owner == Owner.MAP && mapId != null) {
            NativeMapBoundsPlugin.onGestureStarted(mapId);
        }

        boolean sawTerminalEvent = false;
        boolean sawActionUp = false;
        if (!pendingEvents.isEmpty()) {
            List<MotionEvent> toFlush = new ArrayList<>(pendingEvents);
            pendingEvents.clear();
            for (MotionEvent ev : toFlush) {
                int act = ev.getActionMasked();
                if (act == MotionEvent.ACTION_UP) {
                    sawActionUp = true;
                    sawTerminalEvent = true;
                } else if (act == MotionEvent.ACTION_CANCEL) {
                    sawTerminalEvent = true;
                }
                try {
                    if (owner == Owner.MAP && mapObj != null && mapView != null) {
                        dispatchToMapView(mapObj, mapView, ev);
                    } else {
                        replayToWebView(ev);
                    }
                } catch (Throwable ignored) {
                    // Never crash WebView or MapView during touch replay
                } finally {
                    ev.recycle();
                }
            }
        }

        if (sawTerminalEvent) {
            if (sawActionUp && owner == Owner.MAP && mapId != null && mapView != null) {
                NativeMapBoundsPlugin.onGestureReleased(mapId, mapView);
            }
            resetGestureOnMainThread(false);
        }
    }

    private void replayToWebView(MotionEvent ev) {
        replayingToWebView = true;
        try {
            webView.onTouchEvent(ev);
        } finally {
            replayingToWebView = false;
        }
    }

    private void dispatchToMapView(Object mapObj, View mapView, MotionEvent ev) {
        if (mapObj == null || mapView == null || ev == null) return;
        Rect bounds = (mapObj == lockedMapObj && lockedMapBounds != null)
            ? lockedMapBounds
            : getMapBounds(mapObj);
        MotionEvent copy = MotionEvent.obtain(ev);
        try {
            if (bounds != null) {
                copy.offsetLocation(-bounds.left, -bounds.top);
            }
            mapView.dispatchTouchEvent(copy);
        } finally {
            copy.recycle();
        }
    }

    private void sendSyntheticCancel(Object mapObj, View mapView) {
        long now = SystemClock.uptimeMillis();
        MotionEvent cancel = MotionEvent.obtain(now, now, MotionEvent.ACTION_CANCEL, 0f, 0f, 0);
        try {
            dispatchToMapView(mapObj, mapView, cancel);
        } catch (Throwable ignored) {
            // Ignore cancel dispatch failure during teardown
        } finally {
            cancel.recycle();
        }
    }

    private boolean isLockedMapStillInteractive() {
        if (lockedMapId == null || lockedMapObj == null || lockedMapView == null) return false;
        return lockedMapView.isAttachedToWindow()
            && lockedMapView.getVisibility() == View.VISIBLE
            && lockedMapView.isShown();
    }

    private void resetGestureOnMainThread(boolean flushPendingToWebView) {
        cancelTimeout();
        gestureToken++;
        if (flushPendingToWebView && !pendingEvents.isEmpty()) {
            List<MotionEvent> toFlush = new ArrayList<>(pendingEvents);
            pendingEvents.clear();
            for (MotionEvent ev : toFlush) {
                try {
                    replayToWebView(ev);
                } catch (Throwable ignored) {
                    // Ignore replay error on lifecycle pause/resume
                } finally {
                    ev.recycle();
                }
            }
        } else {
            for (MotionEvent ev : pendingEvents) {
                ev.recycle();
            }
            pendingEvents.clear();
        }
        gestureOwner = Owner.NONE;
        lockedMapId = null;
        lockedMapObj = null;
        lockedMapView = null;
        lockedMapBounds = null;
    }

    private void cancelTimeout() {
        if (pendingTimeoutRunnable != null) {
            mainHandler.removeCallbacks(pendingTimeoutRunnable);
            pendingTimeoutRunnable = null;
        }
    }

    private Object getGoogleMapsPluginInstance() {
        if (bridge == null) return null;
        PluginHandle handle = bridge.getPlugin("CapacitorGoogleMaps");
        return handle != null ? handle.getInstance() : null;
    }

    private Map<?, ?> getPluginMaps() {
        return readPluginMapField("maps");
    }

    private Map<?, ?> getPluginTouchEnabled() {
        return readPluginMapField("touchEnabled");
    }

    private Map<?, ?> readPluginMapField(String fieldName) {
        try {
            Object plugin = getGoogleMapsPluginInstance();
            if (plugin == null) return null;
            Field field = "maps".equals(fieldName) ? cachedMapsField : cachedTouchEnabledField;
            if (field == null || field.getDeclaringClass() != plugin.getClass()) {
                field = plugin.getClass().getDeclaredField(fieldName);
                field.setAccessible(true);
                if ("maps".equals(fieldName)) {
                    cachedMapsField = field;
                } else {
                    cachedTouchEnabledField = field;
                }
            }
            Object val = field.get(plugin);
            if (val instanceof Map<?, ?>) {
                return (Map<?, ?>) val;
            }
        } catch (Throwable ignored) {
            // Safe fallback if plugin is absent
        }
        return null;
    }

    private Rect getMapBounds(Object mapObj) {
        try {
            Method method = cachedGetMapBoundsMethod;
            if (method == null || method.getDeclaringClass() != mapObj.getClass()) {
                method = mapObj.getClass().getMethod("getMapBounds");
                cachedGetMapBoundsMethod = method;
            }
            Object res = method.invoke(mapObj);
            if (res instanceof Rect) {
                return (Rect) res;
            }
        } catch (Throwable ignored) {
            // Ignore reflection error
        }
        return null;
    }

    private float getMapDevicePixelRatio(Object mapObj, float fallback) {
        try {
            Method getConfig = cachedGetConfigMethod;
            if (getConfig == null || getConfig.getDeclaringClass() != mapObj.getClass()) {
                getConfig = mapObj.getClass().getMethod("getConfig");
                cachedGetConfigMethod = getConfig;
            }
            Object config = getConfig.invoke(mapObj);
            if (config != null) {
                Method getDpr = cachedGetDprMethod;
                if (getDpr == null || getDpr.getDeclaringClass() != config.getClass()) {
                    getDpr = config.getClass().getMethod("getDevicePixelRatio");
                    cachedGetDprMethod = getDpr;
                }
                Object dpr = getDpr.invoke(config);
                if (dpr instanceof Number) {
                    float val = ((Number) dpr).floatValue();
                    if (val > 0f && !Float.isNaN(val) && !Float.isInfinite(val)) return val;
                }
            }
        } catch (Throwable ignored) {
            // Fallback to display density
        }
        return fallback;
    }

    private View findNativeMapContainer(String mapId) {
        ViewParent parent = webView.getParent();
        if (!(parent instanceof ViewGroup)) return null;
        return ((ViewGroup) parent).findViewWithTag(mapId);
    }

    private View findNativeMapView(String mapId) {
        View tagged = findNativeMapContainer(mapId);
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

    private static boolean hitsAnyObstacle(List<RectF> obstacles, float cssX, float cssY) {
        for (int i = 0; i < obstacles.size(); i++) {
            RectF r = obstacles.get(i);
            if (
                cssX >= r.left - OBSTACLE_PAD_CSS_PX &&
                cssX <= r.right + OBSTACLE_PAD_CSS_PX &&
                cssY >= r.top - OBSTACLE_PAD_CSS_PX &&
                cssY <= r.bottom + OBSTACLE_PAD_CSS_PX
            ) {
                return true;
            }
        }
        return false;
    }

    private static String decodeJsString(String raw) {
        if (raw == null || raw.isEmpty() || "null".equals(raw)) return "";
        try {
            if (raw.length() >= 2 && raw.startsWith("\"") && raw.endsWith("\"")) {
                return new JSONObject("{\"v\":" + raw + "}").optString("v", "");
            }
        } catch (Throwable ignored) {
            // Fallback strip
        }
        return raw.replace("\"", "").trim();
    }
}
