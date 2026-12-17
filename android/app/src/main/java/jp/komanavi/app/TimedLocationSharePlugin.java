package jp.komanavi.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.ref.WeakReference;

/**
 * Capacitor plugin bridging JS/TypeScript to {@link TimedLocationShareService}.
 */
@CapacitorPlugin(name = "TimedLocationShare")
public class TimedLocationSharePlugin extends Plugin {

    private static volatile WeakReference<TimedLocationSharePlugin> activeInstance = new WeakReference<>(null);

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
        TimedLocationShareService.ensureNotificationChannel(getContext());
    }

    @Override
    protected void handleOnDestroy() {
        TimedLocationSharePlugin current = activeInstance.get();
        if (current == this) {
            activeInstance = new WeakReference<>(null);
        }
        super.handleOnDestroy();
    }

    public static void dispatchStateChanged(
        boolean active,
        long expiresAtMs,
        int durationMinutes,
        String campusName,
        String reason
    ) {
        TimedLocationSharePlugin instance = activeInstance.get();
        if (instance == null) return;
        JSObject payload = new JSObject();
        payload.put("active", active);
        payload.put("expiresAtMs", expiresAtMs);
        payload.put("durationMinutes", durationMinutes);
        payload.put("campusName", campusName != null ? campusName : "");
        payload.put("reason", reason != null ? reason : "");
        instance.notifyListeners("stateChanged", payload);
    }

    @PluginMethod
    public void start(PluginCall call) {
        Context context = getContext();
        if (!TimedLocationShareService.hasLocationPermission(context)) {
            call.reject("LOCATION_PERMISSION_REQUIRED");
            return;
        }

        int durationMinutes = Math.max(15, Math.min(180, call.getInt("durationMinutes", 60)));
        long expiresAtMs = System.currentTimeMillis() + durationMinutes * 60_000L;
        String campusName = call.getString("campusName", "");

        Intent intent = new Intent(context, TimedLocationShareService.class);
        intent.setAction(TimedLocationShareService.ACTION_START);
        intent.putExtra(TimedLocationShareService.EXTRA_USER_ID, call.getString("userId", ""));
        intent.putExtra(TimedLocationShareService.EXTRA_UNIVERSITY_ID, call.getString("universityId", ""));
        intent.putExtra(TimedLocationShareService.EXTRA_CAMPUS_NAME, campusName);
        intent.putExtra(TimedLocationShareService.EXTRA_NICKNAME, call.getString("nickname", "学生"));
        intent.putExtra(TimedLocationShareService.EXTRA_DOODLE_IDX, call.getInt("doodleIdx", 0));
        Double centerLat = call.getDouble("centerLat");
        Double centerLng = call.getDouble("centerLng");
        if (centerLat != null) intent.putExtra(TimedLocationShareService.EXTRA_CENTER_LAT, centerLat);
        if (centerLng != null) intent.putExtra(TimedLocationShareService.EXTRA_CENTER_LNG, centerLng);
        intent.putExtra(TimedLocationShareService.EXTRA_RADIUS_METERS, call.getInt("radiusMeters", 1000));
        intent.putExtra(TimedLocationShareService.EXTRA_DURATION_MINUTES, durationMinutes);
        intent.putExtra(TimedLocationShareService.EXTRA_EXPIRES_AT_MS, expiresAtMs);
        intent.putExtra(TimedLocationShareService.EXTRA_SUPABASE_URL, call.getString("supabaseUrl", ""));
        intent.putExtra(TimedLocationShareService.EXTRA_SUPABASE_ANON_KEY, call.getString("supabaseAnonKey", ""));
        intent.putExtra(TimedLocationShareService.EXTRA_ACCESS_TOKEN, call.getString("accessToken", ""));

        try {
            ContextCompat.startForegroundService(context, intent);
        } catch (Exception ex) {
            call.reject("FGS_START_FAILED: " + ex.getMessage());
            return;
        }

        JSObject ret = new JSObject();
        ret.put("active", true);
        ret.put("expiresAtMs", expiresAtMs);
        ret.put("durationMinutes", durationMinutes);
        ret.put("campusName", campusName);
        call.resolve(ret);
    }

    @PluginMethod
    public void updateConfig(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(TimedLocationShareService.PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(TimedLocationShareService.KEY_ACTIVE, false)) {
            JSObject ret = new JSObject();
            ret.put("active", false);
            call.resolve(ret);
            return;
        }

        Intent intent = new Intent(context, TimedLocationShareService.class);
        intent.setAction(TimedLocationShareService.ACTION_UPDATE);
        String campusName = call.getString("campusName");
        if (campusName != null) intent.putExtra(TimedLocationShareService.EXTRA_CAMPUS_NAME, campusName);
        String nickname = call.getString("nickname");
        if (nickname != null) intent.putExtra(TimedLocationShareService.EXTRA_NICKNAME, nickname);
        Integer doodleIdx = call.getInt("doodleIdx");
        if (doodleIdx != null) intent.putExtra(TimedLocationShareService.EXTRA_DOODLE_IDX, doodleIdx);
        Double centerLat = call.getDouble("centerLat");
        Double centerLng = call.getDouble("centerLng");
        if (centerLat != null) intent.putExtra(TimedLocationShareService.EXTRA_CENTER_LAT, centerLat);
        if (centerLng != null) intent.putExtra(TimedLocationShareService.EXTRA_CENTER_LNG, centerLng);
        Integer radiusMeters = call.getInt("radiusMeters");
        if (radiusMeters != null) intent.putExtra(TimedLocationShareService.EXTRA_RADIUS_METERS, radiusMeters);
        String accessToken = call.getString("accessToken");
        if (accessToken != null) intent.putExtra(TimedLocationShareService.EXTRA_ACCESS_TOKEN, accessToken);
        Integer durationMinutes = call.getInt("durationMinutes");
        if (durationMinutes != null) {
            int clamped = Math.max(15, Math.min(180, durationMinutes));
            long nextExpires = System.currentTimeMillis() + clamped * 60_000L;
            intent.putExtra(TimedLocationShareService.EXTRA_DURATION_MINUTES, clamped);
            intent.putExtra(TimedLocationShareService.EXTRA_EXPIRES_AT_MS, nextExpires);
        }

        try {
            context.startService(intent);
        } catch (Exception ignored) {
            // Service may have just exited
        }
        call.resolve(buildStatusObject(context));
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context context = getContext();
        Intent intent = new Intent(context, TimedLocationShareService.class);
        intent.setAction(TimedLocationShareService.ACTION_STOP);
        intent.putExtra(TimedLocationShareService.EXTRA_STOP_REASON, call.getString("reason", "user_stopped"));
        try {
            context.startService(intent);
        } catch (Exception ignored) {
            TimedLocationShareService.clearPersistedState(context);
        }
        JSObject ret = new JSObject();
        ret.put("active", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(buildStatusObject(getContext()));
    }

    private JSObject buildStatusObject(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(TimedLocationShareService.PREFS_NAME, Context.MODE_PRIVATE);
        boolean active = prefs.getBoolean(TimedLocationShareService.KEY_ACTIVE, false);
        long expiresAtMs = prefs.getLong(TimedLocationShareService.KEY_EXPIRES_AT_MS, 0L);
        long now = System.currentTimeMillis();
        if (active && expiresAtMs <= now) {
            TimedLocationShareService.clearPersistedState(context);
            active = false;
            expiresAtMs = 0L;
        }
        JSObject ret = new JSObject();
        ret.put("active", active);
        ret.put("expiresAtMs", active ? expiresAtMs : 0L);
        ret.put("remainingMs", active ? Math.max(0L, expiresAtMs - now) : 0L);
        ret.put("durationMinutes", active ? prefs.getInt(TimedLocationShareService.KEY_DURATION_MINUTES, 60) : 0);
        ret.put("campusName", active ? prefs.getString(TimedLocationShareService.KEY_CAMPUS_NAME, "") : "");
        ret.put("userId", active ? prefs.getString(TimedLocationShareService.KEY_USER_ID, "") : "");
        ret.put("lastUpdatedMs", prefs.getLong(TimedLocationShareService.KEY_LAST_UPDATED_MS, 0L));
        ret.put("insideCampus", prefs.getBoolean(TimedLocationShareService.KEY_INSIDE_CAMPUS, true));
        return ret;
    }
}
