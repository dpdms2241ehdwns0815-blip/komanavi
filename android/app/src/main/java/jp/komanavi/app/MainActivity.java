package jp.komanavi.app;

import android.app.DownloadManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.core.content.pm.PackageInfoCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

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

        applySystemBarsTheme(false);
        ViewCompat.requestApplyInsets(content);
    }

    @Override
    public void onResume() {
        super.onResume();
        applySystemBarsTheme(currentDarkTheme);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) applySystemBarsTheme(currentDarkTheme);
    }

    private boolean currentDarkTheme = false;

    public void applySystemBarsTheme(boolean isDark) {
        currentDarkTheme = isDark;
        Window window = getWindow();
        int topColor = isDark ? Color.parseColor("#1C202B") : Color.WHITE;
        int bottomColor = isDark ? Color.parseColor("#181C26") : Color.WHITE;
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(topColor);
        window.setNavigationBarColor(bottomColor);
        window.getDecorView().setBackgroundColor(topColor);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        controller.show(WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.navigationBars());
        controller.setAppearanceLightStatusBars(!isDark);
        controller.setAppearanceLightNavigationBars(!isDark);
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
            File cacheDir = new File(getApplicationContext().getFilesDir(), "device_fonts").getCanonicalFile();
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
                        Toast.makeText(getApplicationContext(), "ダウンロードを開始しました: " + guessedName, Toast.LENGTH_SHORT).show();
                    }
                } catch (Exception ignored) {
                    Toast.makeText(getApplicationContext(), "ダウンロードを開始できませんでした", Toast.LENGTH_SHORT).show();
                }
            }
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
