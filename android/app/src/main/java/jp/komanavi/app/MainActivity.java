package jp.komanavi.app;

import android.app.DownloadManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import org.json.JSONObject;
import androidx.core.content.pm.PackageInfoCompat;
import androidx.core.graphics.ColorUtils;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import com.google.android.gms.maps.MapsInitializer;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.lang.reflect.Method;
import java.util.Collections;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.WeakHashMap;

public class MainActivity extends BridgeActivity {
    private static final String CACHE_PREFS = "komanavi_native_cache_v1";
    private static final String KEY_BUILD_STAMP = "last_apk_build_stamp";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Purge stale WebView HTTP / ServiceWorker caches BEFORE super.onCreate initializes
        // Chromium WebView and starts loading https://localhost/index.html.
        clearStaleCacheOnApkUpdate();

        // Queue custom Android plugins in initialPlugins before super.onCreate.
        this.initialPlugins.add(AppPermissionsPlugin.class);
        this.initialPlugins.add(TimetableWidgetPlugin.class);
        this.initialPlugins.add(CalendarSyncPlugin.class);
        this.initialPlugins.add(FileSaverPlugin.class);
        this.initialPlugins.add(DeviceFontPlugin.class);
        this.initialPlugins.add(DeviceGalleryPlugin.class);
        this.initialPlugins.add(FirebaseRuntimePlugin.class);
        this.initialPlugins.add(TimedLocationSharePlugin.class);
        this.initialPlugins.add(MapPoiTapPlugin.class);
        this.initialPlugins.add(NativeMapBoundsPlugin.class);
        ensureDefaultNotificationChannel();
        super.onCreate(savedInstanceState);

        configureWebViewDefaults();
        configureWebViewDownloadListener();

        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams attributes = window.getAttributes();
            attributes.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(attributes);
        }

        // Keep system status bar & navigation bar visible and edge-to-edge color-matched
        // around cutouts and keyboard, including WebViews that do not report CSS safe-area insets.
        View content = findViewById(android.R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, insets) -> {
            Insets safeEdges = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            int keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom;
            view.setPadding(safeEdges.left, safeEdges.top, safeEdges.right, Math.max(safeEdges.bottom, keyboard));
            return WindowInsetsCompat.CONSUMED;
        });

        applySystemBarsTheme(false, "#F2F4F6", "#F2F4F6");
        ViewCompat.requestApplyInsets(content);
        prewarmGoogleMapsRenderer(content);
    }

    /**
     * Pre-warms Google Play Services Maps SDK (LATEST hardware renderer) right after the first
     * Activity frame so opening the Map tab skips cold Dynamite module loading & EGL init lag.
     */
    private void prewarmGoogleMapsRenderer(View anchor) {
        if (anchor == null) return;
        anchor.post(() -> {
            try {
                MapsInitializer.initialize(
                    getApplicationContext(),
                    MapsInitializer.Renderer.LATEST,
                    renderer -> {}
                );
            } catch (Throwable ignored) {
                // Safe no-op on devices without Google Play Services
            }
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        NativeMapTouchGuard.resetActiveGesture();
        applySystemBarsTheme(currentDarkTheme, currentTopColorHex, currentBottomColorHex);
        TimetableWidgetProvider.updateAllWidgets(this);
        WeeklyTimetableWidgetProvider.updateAllWidgets(this);
    }

    @Override
    public void onPause() {
        NativeMapTouchGuard.resetActiveGesture();
        super.onPause();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) applySystemBarsTheme(currentDarkTheme, currentTopColorHex, currentBottomColorHex);
    }

    private boolean currentDarkTheme = false;
    private String currentTopColorHex = "#F2F4F6";
    private String currentBottomColorHex = "#F2F4F6";
    private boolean nativeMapResumeHookAttached = false;
    private final Set<View> resumedNativeMapViews =
        Collections.newSetFromMap(new WeakHashMap<View, Boolean>());

    private static int parseHexOrDefault(String hex, int fallback) {
        if (hex == null || hex.trim().isEmpty()) return fallback;
        try {
            return Color.parseColor(hex.trim());
        } catch (IllegalArgumentException ignored) {
            return fallback;
        }
    }

    private static final class SplitSystemBarsDrawable extends Drawable {
        private final Paint topPaint = new Paint();
        private final Paint bottomPaint = new Paint();

        SplitSystemBarsDrawable(int topColor, int bottomColor) {
            topPaint.setColor(topColor);
            bottomPaint.setColor(bottomColor);
        }

        @Override
        public void draw(Canvas canvas) {
            Rect bounds = getBounds();
            int midY = bounds.centerY();
            canvas.drawRect(bounds.left, bounds.top, bounds.right, midY, topPaint);
            canvas.drawRect(bounds.left, midY, bounds.right, bounds.bottom, bottomPaint);
        }

        @Override
        public void setAlpha(int alpha) {}

        @Override
        public void setColorFilter(ColorFilter colorFilter) {}

        @Override
        public int getOpacity() {
            return PixelFormat.OPAQUE;
        }
    }

    public void applySystemBarsTheme(boolean isDark) {
        applySystemBarsTheme(isDark, null, null);
    }

    public void applySystemBarsTheme(boolean isDark, String topHex, String bottomHex) {
        currentDarkTheme = isDark;
        int fallbackTop = isDark ? Color.parseColor("#141720") : Color.parseColor("#F2F4F6");
        int fallbackBottom = isDark ? Color.parseColor("#181C26") : Color.WHITE;
        int topColor = parseHexOrDefault(topHex, fallbackTop);
        int bottomColor = parseHexOrDefault(bottomHex, fallbackBottom);
        currentTopColorHex = String.format(Locale.US, "#%06X", (0xFFFFFF & topColor));
        currentBottomColorHex = String.format(Locale.US, "#%06X", (0xFFFFFF & bottomColor));

        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(topColor);
        window.setNavigationBarColor(bottomColor);
        window.getDecorView().setBackground(new SplitSystemBarsDrawable(topColor, bottomColor));

        boolean lightStatusIcons = ColorUtils.calculateLuminance(topColor) > 0.5;
        boolean lightNavIcons = ColorUtils.calculateLuminance(bottomColor) > 0.5;
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        controller.show(WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.navigationBars());
        controller.setAppearanceLightStatusBars(lightStatusIcons);
        controller.setAppearanceLightNavigationBars(lightNavIcons);
    }

    private void ensureDefaultNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager == null) return;
            NotificationChannel existing = manager.getNotificationChannel("komanavi_default");
            if (existing != null) return;
            NotificationChannel channel = new NotificationChannel(
                "komanavi_default",
                "コマナビ通知",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("大学の休講・学事お知らせ・メッセージ通知");
            channel.enableVibration(true);
            manager.createNotificationChannel(channel);
        } catch (Exception ignored) {
            // Keep app startup resilient if NotificationManager is restricted
        }
    }

    private void configureWebViewDefaults() {
        if (getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null) return;
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings settings = webView.getSettings();
        // Turnstile runs in a cross-site iframe and needs its challenge cookies in WebView.
        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);
        settings.setStandardFontFamily("sans-serif");
        settings.setSansSerifFontFamily("sans-serif");
        getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                WebResourceResponse fontResp = tryServeStagedDeviceFont(request);
                if (fontResp != null) {
                    return fontResp;
                }
                return super.shouldInterceptRequest(view, request);
            }
        });
        attachNativeGoogleMapResumeHook(webView);
        NativeMapTouchGuard.install(getBridge(), webView);
    }

    /**
     * @capacitor/google-maps creates MapView with onCreate + onStart but omits onResume when
     * mounted after MainActivity.onResume() has already run. Resume newly added MapViews once
     * the container is attached while the Activity is RESUMED so Google Maps renders immediately.
     */
    private void attachNativeGoogleMapResumeHook(WebView webView) {
        if (nativeMapResumeHookAttached || webView == null) return;
        ViewParent parent = webView.getParent();
        if (!(parent instanceof ViewGroup)) return;
        nativeMapResumeHookAttached = true;
        ((ViewGroup) parent).setOnHierarchyChangeListener(new ViewGroup.OnHierarchyChangeListener() {
            @Override
            public void onChildViewAdded(View parentView, View child) {
                if (child == null || child == webView) return;
                if (getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) {
                    resumeNestedGoogleMapViews(child);
                }
            }

            @Override
            public void onChildViewRemoved(View parentView, View child) {
                // WeakHashMap automatically cleans up removed MapView references.
            }
        });
    }

    private void resumeNestedGoogleMapViews(View view) {
        if (view == null) return;
        String className = view.getClass().getName();
        if ("com.google.android.gms.maps.MapView".equals(className)) {
            if (resumedNativeMapViews.add(view)) {
                view.post(() -> {
                    if (!getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) return;
                    try {
                        Method onResumeMethod = view.getClass().getMethod("onResume");
                        onResumeMethod.invoke(view);
                        view.invalidate();
                    } catch (Exception ignored) {
                        // Never crash if Maps SDK reflection fails
                    }
                });
            }
            return;
        }
        if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) view;
            for (int i = 0; i < group.getChildCount(); i++) {
                resumeNestedGoogleMapViews(group.getChildAt(i));
            }
        }
    }

    private WebResourceResponse tryServeStagedDeviceFont(WebResourceRequest request) {
        if (request == null || request.getUrl() == null) return null;
        String path = request.getUrl().getPath();
        if (path == null) return null;

        String rawName = null;
        if (path.startsWith("/_koma_device_font_/")) {
            rawName = path.substring("/_koma_device_font_/".length());
        } else {
            int marker = path.lastIndexOf("/device_fonts/");
            if (marker >= 0) {
                rawName = path.substring(marker + "/device_fonts/".length());
            }
        }
        if (rawName == null || rawName.isEmpty()) return null;

        String decoded = Uri.decode(rawName);
        if (decoded.contains("/") || decoded.contains("\\") || decoded.contains("..")) {
            return null;
        }

        try {
            File cacheDir = new File(getApplicationContext().getCacheDir(), "device-font").getCanonicalFile();
            File target = new File(cacheDir, decoded).getCanonicalFile();
            String cachePrefix = cacheDir.getPath() + File.separator;
            if (!target.getPath().startsWith(cachePrefix) || !target.isFile() || !target.canRead()) {
                return null;
            }
            String lower = target.getName().toLowerCase(Locale.ROOT);
            String mimeType = lower.endsWith(".otf")
                ? "font/otf"
                : lower.endsWith(".woff2")
                  ? "font/woff2"
                  : lower.endsWith(".woff")
                    ? "font/woff"
                    : "font/ttf";
            Map<String, String> headers = new HashMap<>();
            headers.put("Access-Control-Allow-Origin", "*");
            headers.put("Cache-Control", "public, max-age=31536000, immutable");
            return new WebResourceResponse(
                mimeType,
                null,
                200,
                "OK",
                headers,
                new BufferedInputStream(new FileInputStream(target))
            );
        } catch (Throwable ignored) {
            return null;
        }
    }

    private void configureWebViewDownloadListener() {
        if (getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null) return;
        webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
            if (url == null || url.isEmpty()) return;
            String guessedName = URLUtil.guessFileName(url, contentDisposition, mimetype);
            if (url.startsWith("data:")) {
                FileSaverPlugin.saveDataUrlFromWebView(this, getApplicationContext(), url, guessedName, mimetype);
                return;
            }
            if (url.startsWith("http://") || url.startsWith("https://")) {
                try {
                    DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                    if (mimetype != null && !mimetype.isEmpty()) {
                        req.setMimeType(mimetype);
                    }
                    String cookie = CookieManager.getInstance().getCookie(url);
                    if (cookie != null && !cookie.isEmpty()) {
                        req.addRequestHeader("Cookie", cookie);
                    }
                    if (userAgent != null && !userAgent.isEmpty()) {
                        req.addRequestHeader("User-Agent", userAgent);
                    }
                    req.setTitle(guessedName);
                    req.setDescription("コマナビからダウンロード");
                    req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "KomaNavi/" + guessedName);
                    DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                    if (dm != null) {
                        dm.enqueue(req);
                        showAppToast("ダウンロードを開始しました。\n" + guessedName, "info");
                    }
                } catch (Exception ignored) {
                    showAppToast("ダウンロードを開始できませんでした", "error");
                }
            }
        });
    }

    void showAppToast(String message, String tone) {
        runOnUiThread(() -> {
            if (getBridge() == null || getBridge().getWebView() == null) return;
            String script = "window.dispatchEvent(new CustomEvent('komanavi:toast',{detail:{message:"
                + JSONObject.quote(message) + ",tone:" + JSONObject.quote(tone) + "}}));";
            getBridge().getWebView().evaluateJavascript(script, null);
        });
    }


    private void clearStaleCacheOnApkUpdate() {
        try {
            PackageManager pm = getPackageManager();
            PackageInfo info = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? pm.getPackageInfo(getPackageName(), PackageManager.PackageInfoFlags.of(0))
                : pm.getPackageInfo(getPackageName(), 0);
            String stamp = "v2:" + PackageInfoCompat.getLongVersionCode(info) + ":" + info.lastUpdateTime;
            SharedPreferences prefs = getSharedPreferences(CACHE_PREFS, MODE_PRIVATE);
            String previous = prefs.getString(KEY_BUILD_STAMP, null);
            if (!stamp.equals(previous)) {
                prefs.edit().putString(KEY_BUILD_STAMP, stamp).apply();
                getSharedPreferences("PluginPermStates", MODE_PRIVATE).edit().clear().apply();
                getSharedPreferences("CapWebViewSettings", MODE_PRIVATE).edit().clear().apply();
                deleteRecursively(new File(getCacheDir(), "WebView"));
                String dataDir = getApplicationInfo().dataDir;
                if (dataDir != null) {
                    deleteRecursively(new File(dataDir, "app_webview/Default/Service Worker"));
                    deleteRecursively(new File(dataDir, "app_webview/Service Worker"));
                }
            }
        } catch (Throwable ignored) {
            // Best-effort cache cleanup
        }
    }

    private void deleteRecursively(File target) {
        if (target == null || !target.exists()) return;
        File[] children = target.listFiles();
        if (children != null) {
            for (File child : children) {
                deleteRecursively(child);
            }
        }
        target.delete();
    }
}
