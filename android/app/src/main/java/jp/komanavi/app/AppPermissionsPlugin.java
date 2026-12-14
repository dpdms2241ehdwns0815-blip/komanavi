package jp.komanavi.app;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Checks and requests all Android runtime permissions required at signup
 * (notifications, storage/photos, location, camera, microphone) directly via
 * ActivityResultContracts without relying on stale Capacitor PluginPermStates.
 */
@CapacitorPlugin(name = "AppPermissions")
public class AppPermissionsPlugin extends Plugin {

    private static final String LEGACY_ASKED_PREFS_NAME = "komanavi_perm_asked_v1";
    private static final String ASKED_PREFS_NAME = "komanavi_perm_asked_v2";
    private ActivityResultLauncher<String[]> permissionLauncher;
    private String pendingCallId;

    @Override
    public void load() {
        super.load();
        // Reset stale pre-manifest asked flags from earlier APK builds so newly added media permissions can prompt.
        getContext().getSharedPreferences(LEGACY_ASKED_PREFS_NAME, Context.MODE_PRIVATE).edit().clear().apply();
        permissionLauncher = getBridge().registerForActivityResult(
            new ActivityResultContracts.RequestMultiplePermissions(),
            this::handlePermissionsResult
        );
    }

    private void handlePermissionsResult(Map<String, Boolean> results) {
        String callId = pendingCallId;
        pendingCallId = null;
        if (callId == null) return;
        PluginCall savedCall = getBridge().getSavedCall(callId);
        if (savedCall == null) return;
        getBridge().releaseCall(savedCall);
        savedCall.resolve(buildAllStates());
    }

    @PluginMethod
    public void checkAll(PluginCall call) {
        call.resolve(buildAllStates());
    }

    @PluginMethod
    public void requestAll(PluginCall call) {
        List<String> missing = new ArrayList<>();
        addMissingPermissions(missing, "push");
        addMissingPermissions(missing, "storage");
        addMissingPermissions(missing, "location");
        addMissingPermissions(missing, "camera");
        addMissingPermissions(missing, "microphone");

        launchPermissionsRequest(call, missing);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        String key = call.getString("permission", "");
        List<String> missing = new ArrayList<>();
        if (key != null && !key.isEmpty()) {
            addMissingPermissions(missing, key);
        }
        launchPermissionsRequest(call, missing);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.fromParts("package", activity.getPackageName(), null));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        activity.startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void setSystemBarsTheme(PluginCall call) {
        boolean isDark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        String topColor = call.getString("topColor");
        String bottomColor = call.getString("bottomColor");
        Activity activity = getActivity();
        if (activity instanceof MainActivity) {
            activity.runOnUiThread(() -> ((MainActivity) activity).applySystemBarsTheme(isDark, topColor, bottomColor));
        }
        call.resolve();
    }

    private void launchPermissionsRequest(PluginCall call, List<String> permissions) {
        if (permissions.isEmpty()) {
            call.resolve(buildAllStates());
            return;
        }
        if (permissionLauncher == null) {
            call.resolve(buildAllStates());
            return;
        }
        if (pendingCallId != null) {
            PluginCall prev = getBridge().getSavedCall(pendingCallId);
            if (prev != null) {
                getBridge().releaseCall(prev);
                prev.resolve(buildAllStates());
            }
            pendingCallId = null;
        }

        Set<String> unique = new LinkedHashSet<>(permissions);
        markAsked(unique);
        getBridge().saveCall(call);
        pendingCallId = call.getCallbackId();
        permissionLauncher.launch(unique.toArray(new String[0]));
    }

    private void markAsked(Set<String> permissions) {
        SharedPreferences prefs = getContext().getSharedPreferences(ASKED_PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();
        for (String p : permissions) {
            editor.putBoolean(p, true);
        }
        editor.apply();
    }

    private boolean wasAsked(String permission) {
        SharedPreferences prefs = getContext().getSharedPreferences(ASKED_PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(permission, false);
    }

    private boolean isGranted(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED;
    }

    private void addIfUngranted(List<String> target, String permission) {
        if (!isGranted(permission)) {
            target.add(permission);
        }
    }

    private void addMissingPermissions(List<String> target, String key) {
        switch (key) {
            case "push":
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    addIfUngranted(target, Manifest.permission.POST_NOTIFICATIONS);
                }
                break;
            case "storage":
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    if (!isGranted(Manifest.permission.READ_MEDIA_IMAGES) &&
                        !isGranted(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)) {
                        target.add(Manifest.permission.READ_MEDIA_IMAGES);
                        target.add(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED);
                    }
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    if (!isGranted(Manifest.permission.READ_MEDIA_IMAGES)) {
                        target.add(Manifest.permission.READ_MEDIA_IMAGES);
                    }
                } else {
                    addIfUngranted(target, Manifest.permission.READ_EXTERNAL_STORAGE);
                }
                break;
            case "location":
                if (!isGranted(Manifest.permission.ACCESS_FINE_LOCATION) && !isGranted(Manifest.permission.ACCESS_COARSE_LOCATION)) {
                    target.add(Manifest.permission.ACCESS_FINE_LOCATION);
                    target.add(Manifest.permission.ACCESS_COARSE_LOCATION);
                }
                break;
            case "camera":
                addIfUngranted(target, Manifest.permission.CAMERA);
                break;
            case "microphone":
                addIfUngranted(target, Manifest.permission.RECORD_AUDIO);
                break;
            default:
                break;
        }
    }

    private String resolveStateForPermissions(String[] permissions, boolean anyGrantedSuffices) {
        boolean allGranted = true;
        boolean anyGranted = false;
        boolean anyPromptable = false;

        Activity activity = getActivity();
        for (String perm : permissions) {
            if (isGranted(perm)) {
                anyGranted = true;
            } else {
                allGranted = false;
                if (!wasAsked(perm) || (activity != null && ActivityCompat.shouldShowRequestPermissionRationale(activity, perm))) {
                    anyPromptable = true;
                }
            }
        }

        if (anyGrantedSuffices ? anyGranted : allGranted) {
            return "granted";
        }
        return anyPromptable ? "prompt" : "denied";
    }

    private String resolvePushState() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return resolveStateForPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, false);
        }
        return NotificationManagerCompat.from(getContext()).areNotificationsEnabled() ? "granted" : "denied";
    }

    private String resolveStorageState() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            return resolveStateForPermissions(
                new String[] {
                    Manifest.permission.READ_MEDIA_IMAGES,
                    Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED,
                },
                true
            );
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return resolveStateForPermissions(
                new String[] { Manifest.permission.READ_MEDIA_IMAGES },
                true
            );
        }
        return resolveStateForPermissions(new String[] { Manifest.permission.READ_EXTERNAL_STORAGE }, false);
    }

    private JSObject buildAllStates() {
        JSObject ret = new JSObject();
        ret.put("push", resolvePushState());
        ret.put("storage", resolveStorageState());
        ret.put(
            "location",
            resolveStateForPermissions(
                new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION },
                true
            )
        );
        ret.put("camera", resolveStateForPermissions(new String[] { Manifest.permission.CAMERA }, false));
        ret.put("microphone", resolveStateForPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, false));
        return ret;
    }
}
