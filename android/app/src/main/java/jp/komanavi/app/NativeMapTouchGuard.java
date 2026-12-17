package jp.komanavi.app;

import android.annotation.SuppressLint;
import android.graphics.Rect;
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
    private Runnable pendingTimeoutRunnable = null;
    private boolean replayingToWebView = false;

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

    public static void clearMapConfig(String mapId) {
        if (mapId == null || mapId.isEmpty()) return;
        edgeSwipeInsetsDp.remove(mapId);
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

            for (Map.Entry<?, ?> entry : maps.entrySet()) {
                Object keyObj = entry.getKey();
                Object mapObj = entry.getValue();
                if (!(keyObj instanceof String) || mapObj == null) continue;
                String id = (String) keyObj;
                if (touchEnabled != null && Boolean.FALSE.equals(touchEnabled.get(id))) {
                    continue;
                }
                View container = findNativeMapContainer(id);
                if (container != null && container.getVisibility() != View.VISIBLE) {
                    continue;
                }
                Rect bounds = getMapBounds(mapObj);
                if (bounds == null || !bounds.contains((int) touchX, (int) touchY)) {
                    continue;
                }
                anyMapContainsPoint = true;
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

            // Decide gesture owner ONCE on ACTION_DOWN via WebView JS hit-test (callback guaranteed on Main Thread).
            gestureOwner = Owner.PENDING;
            final long token = ++gestureToken;
            pendingEvents.add(MotionEvent.obtain(event));

            final double cssX = touchX / (hitDensity > 0f ? hitDensity : 1f);
            final double cssY = touchY / (hitDensity > 0f ? hitDensity : 1f);
            final String js =
                "(function(){try{var e=document.elementFromPoint("
                    + cssX
                    + ","
                    + cssY
                    + ");if(!e)return '';if(e.closest&&e.closest('[data-map-edge-swipe],[data-komanavi-overlay=\"true\"]'))return '';return (e.dataset&&e.dataset.internalId)||'';}catch(err){return '';}})()";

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

        boolean sawTerminalEvent = false;
        if (!pendingEvents.isEmpty()) {
            List<MotionEvent> toFlush = new ArrayList<>(pendingEvents);
            pendingEvents.clear();
            for (MotionEvent ev : toFlush) {
                int act = ev.getActionMasked();
                if (act == MotionEvent.ACTION_UP || act == MotionEvent.ACTION_CANCEL) {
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
        Rect bounds = getMapBounds(mapObj);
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
        if (!lockedMapView.isAttachedToWindow()) return false;
        Map<?, ?> maps = getPluginMaps();
        if (maps == null || maps.get(lockedMapId) != lockedMapObj) return false;
        Map<?, ?> touchEnabled = getPluginTouchEnabled();
        return touchEnabled == null || !Boolean.FALSE.equals(touchEnabled.get(lockedMapId));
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
            Field field = plugin.getClass().getDeclaredField(fieldName);
            field.setAccessible(true);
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
            Method method = mapObj.getClass().getMethod("getMapBounds");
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
            Method getConfig = mapObj.getClass().getMethod("getConfig");
            Object config = getConfig.invoke(mapObj);
            if (config != null) {
                Method getDpr = config.getClass().getMethod("getDevicePixelRatio");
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
