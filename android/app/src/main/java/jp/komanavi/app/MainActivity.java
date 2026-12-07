package jp.komanavi.app;

import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import androidx.core.content.pm.PackageInfoCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.File;

public class MainActivity extends BridgeActivity {
    private static final String CACHE_PREFS = "komanavi_native_cache_v1";
    private static final String KEY_BUILD_STAMP = "last_apk_build_stamp";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Purge stale WebView HTTP / ServiceWorker caches BEFORE super.onCreate initializes
        // Chromium WebView and starts loading https://localhost/index.html.
        clearStaleCacheOnApkUpdate();

        // Queue custom/override plugins in initialPlugins so BridgeActivity.load()
        // registers them AFTER capacitor.plugins.json (preventing PushNotificationsPlugin
        // from overwriting SafePushNotificationsPlugin).
        this.initialPlugins.add(SafePushNotificationsPlugin.class);
        this.initialPlugins.add(AppPermissionsPlugin.class);
        super.onCreate(savedInstanceState);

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
