package jp.komanavi.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * Time-limited Android Foreground Service (foregroundServiceType="location") for KomaNavi.
 *
 * Updates the user's coarsened campus presence in Supabase while the screen is off or another
 * app is open, strictly bounded by an explicit user-selected duration (15-180 min) and campus
 * geofence radius, with an ongoing status bar notification and one-tap Stop action.
 */
public class TimedLocationShareService extends Service {

    public static final String ACTION_START = "jp.komanavi.app.action.START_TIMED_LOCATION";
    public static final String ACTION_UPDATE = "jp.komanavi.app.action.UPDATE_TIMED_LOCATION";
    public static final String ACTION_STOP = "jp.komanavi.app.action.STOP_TIMED_LOCATION";

    public static final String EXTRA_USER_ID = "userId";
    public static final String EXTRA_UNIVERSITY_ID = "universityId";
    public static final String EXTRA_CAMPUS_NAME = "campusName";
    public static final String EXTRA_NICKNAME = "nickname";
    public static final String EXTRA_DOODLE_IDX = "doodleIdx";
    public static final String EXTRA_CENTER_LAT = "centerLat";
    public static final String EXTRA_CENTER_LNG = "centerLng";
    public static final String EXTRA_RADIUS_METERS = "radiusMeters";
    public static final String EXTRA_DURATION_MINUTES = "durationMinutes";
    public static final String EXTRA_EXPIRES_AT_MS = "expiresAtMs";
    public static final String EXTRA_SUPABASE_URL = "supabaseUrl";
    public static final String EXTRA_SUPABASE_ANON_KEY = "supabaseAnonKey";
    public static final String EXTRA_ACCESS_TOKEN = "accessToken";
    public static final String EXTRA_STOP_REASON = "stopReason";

    public static final String PREFS_NAME = "komanavi_timed_location_v1";
    public static final String KEY_ACTIVE = "active";
    public static final String KEY_EXPIRES_AT_MS = "expires_at_ms";
    public static final String KEY_DURATION_MINUTES = "duration_minutes";
    public static final String KEY_CAMPUS_NAME = "campus_name";
    public static final String KEY_USER_ID = "user_id";
    public static final String KEY_LAST_LAT = "last_lat";
    public static final String KEY_LAST_LNG = "last_lng";
    public static final String KEY_LAST_UPDATED_MS = "last_updated_ms";
    public static final String KEY_INSIDE_CAMPUS = "inside_campus";

    private static final String CHANNEL_ID = "komanavi_location_share";
    private static final int NOTIFICATION_ID = 4102;
    private static final long MIN_LOCATION_TIME_MS = 60_000L;
    private static final float MIN_LOCATION_DISTANCE_M = 50f;
    private static final long MIN_REMOTE_PING_INTERVAL_MS = 30_000L;
    private static final long TICK_INTERVAL_MS = 30_000L;
    private static final long MAX_PING_TTL_MS = 30L * 60_000L;
    private static final double EARTH_RADIUS_M = 6_371_000.0;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService networkExecutor = Executors.newSingleThreadExecutor();
    private LocationManager locationManager;
    private LocationListener locationListener;

    private String userId = "";
    private String universityId = "";
    private String campusName = "";
    private String nickname = "学生";
    private int doodleIdx = 0;
    private double centerLat = Double.NaN;
    private double centerLng = Double.NaN;
    private int radiusMeters = 1000;
    private int durationMinutes = 60;
    private long expiresAtMs = 0L;
    private String supabaseUrl = "";
    private String supabaseAnonKey = "";
    private String accessToken = "";

    private long lastRemotePingMs = 0L;
    private boolean sentOutsideClear = false;
    private boolean isRunning = false;

    private final Runnable expiryTickRunnable = new Runnable() {
        @Override
        public void run() {
            if (!isRunning) return;
            long now = System.currentTimeMillis();
            if (expiresAtMs <= now) {
                stopSharingAndSelf("expired");
                return;
            }
            updateOngoingNotification();
            long remaining = expiresAtMs - now;
            mainHandler.postDelayed(this, Math.min(TICK_INTERVAL_MS, Math.max(1_000L, remaining)));
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        ensureNotificationChannel(this);
    }

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSharingAndSelf("restarted_without_intent");
            return START_NOT_STICKY;
        }
        String action = intent.getAction();
        if (ACTION_STOP.equals(action)) {
            String reason = intent.getStringExtra(EXTRA_STOP_REASON);
            stopSharingAndSelf(reason != null && !reason.isEmpty() ? reason : "user_stopped");
            return START_NOT_STICKY;
        }

        if (ACTION_UPDATE.equals(action)) {
            if (!isRunning) {
                stopSelf();
                return START_NOT_STICKY;
            }
            applyConfigFromIntent(intent, false);
            persistActiveState();
            updateOngoingNotification();
            return START_NOT_STICKY;
        }

        // ACTION_START
        if (!hasLocationPermission(this)) {
            clearPersistedState(this);
            TimedLocationSharePlugin.dispatchStateChanged(false, 0L, 0, "", "permission_missing");
            stopSelf();
            return START_NOT_STICKY;
        }

        applyConfigFromIntent(intent, true);
        if (expiresAtMs <= System.currentTimeMillis()) {
            stopSharingAndSelf("expired");
            return START_NOT_STICKY;
        }

        Notification notification = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (SecurityException se) {
            clearPersistedState(this);
            TimedLocationSharePlugin.dispatchStateChanged(false, 0L, 0, "", "fgs_denied");
            stopSelf();
            return START_NOT_STICKY;
        }

        isRunning = true;
        lastRemotePingMs = 0L;
        sentOutsideClear = false;
        persistActiveState();
        startLocationUpdates();
        mainHandler.removeCallbacks(expiryTickRunnable);
        mainHandler.postDelayed(expiryTickRunnable, Math.min(TICK_INTERVAL_MS, Math.max(1_000L, expiresAtMs - System.currentTimeMillis())));
        TimedLocationSharePlugin.dispatchStateChanged(true, expiresAtMs, durationMinutes, campusName, "started");
        return START_NOT_STICKY;
    }

    private void applyConfigFromIntent(Intent intent, boolean isStart) {
        String nextUid = intent.getStringExtra(EXTRA_USER_ID);
        if (nextUid != null && !nextUid.isEmpty()) userId = nextUid;
        String nextUni = intent.getStringExtra(EXTRA_UNIVERSITY_ID);
        if (nextUni != null && !nextUni.isEmpty()) universityId = nextUni;
        String nextCampus = intent.getStringExtra(EXTRA_CAMPUS_NAME);
        if (nextCampus != null && !nextCampus.isEmpty()) campusName = nextCampus;
        String nextNick = intent.getStringExtra(EXTRA_NICKNAME);
        if (nextNick != null && !nextNick.isEmpty()) nickname = nextNick;
        if (intent.hasExtra(EXTRA_DOODLE_IDX)) {
            doodleIdx = intent.getIntExtra(EXTRA_DOODLE_IDX, doodleIdx);
        }
        if (intent.hasExtra(EXTRA_CENTER_LAT)) {
            centerLat = intent.getDoubleExtra(EXTRA_CENTER_LAT, centerLat);
        }
        if (intent.hasExtra(EXTRA_CENTER_LNG)) {
            centerLng = intent.getDoubleExtra(EXTRA_CENTER_LNG, centerLng);
        }
        if (intent.hasExtra(EXTRA_RADIUS_METERS)) {
            radiusMeters = Math.max(100, Math.min(5000, intent.getIntExtra(EXTRA_RADIUS_METERS, radiusMeters)));
        }
        if (intent.hasExtra(EXTRA_DURATION_MINUTES)) {
            int rawDur = intent.getIntExtra(EXTRA_DURATION_MINUTES, 60);
            durationMinutes = Math.max(15, Math.min(180, rawDur));
        }
        if (intent.hasExtra(EXTRA_EXPIRES_AT_MS)) {
            expiresAtMs = intent.getLongExtra(EXTRA_EXPIRES_AT_MS, 0L);
        } else if (isStart) {
            expiresAtMs = System.currentTimeMillis() + durationMinutes * 60_000L;
        }
        String nextUrl = intent.getStringExtra(EXTRA_SUPABASE_URL);
        if (nextUrl != null && !nextUrl.isEmpty()) supabaseUrl = nextUrl.replaceAll("/+$", "");
        String nextAnon = intent.getStringExtra(EXTRA_SUPABASE_ANON_KEY);
        if (nextAnon != null && !nextAnon.isEmpty()) supabaseAnonKey = nextAnon;
        String nextToken = intent.getStringExtra(EXTRA_ACCESS_TOKEN);
        if (nextToken != null && !nextToken.isEmpty()) accessToken = nextToken;
    }

    private void startLocationUpdates() {
        stopLocationUpdates();
        if (locationManager == null || !hasLocationPermission(this)) return;

        locationListener = new LocationListener() {
            @Override
            public void onLocationChanged(Location location) {
                handleLocation(location);
            }

            @Override
            public void onStatusChanged(String provider, int status, Bundle extras) {}

            @Override
            public void onProviderEnabled(String provider) {}

            @Override
            public void onProviderDisabled(String provider) {}
        };

        try {
            boolean requested = false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                && locationManager.hasProvider(LocationManager.FUSED_PROVIDER)) {
                locationManager.requestLocationUpdates(
                    LocationManager.FUSED_PROVIDER,
                    MIN_LOCATION_TIME_MS,
                    MIN_LOCATION_DISTANCE_M,
                    locationListener,
                    Looper.getMainLooper()
                );
                requested = true;
            }
            if (!requested) {
                if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                    locationManager.requestLocationUpdates(
                        LocationManager.GPS_PROVIDER,
                        MIN_LOCATION_TIME_MS,
                        MIN_LOCATION_DISTANCE_M,
                        locationListener,
                        Looper.getMainLooper()
                    );
                    requested = true;
                }
                if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                    locationManager.requestLocationUpdates(
                        LocationManager.NETWORK_PROVIDER,
                        MIN_LOCATION_TIME_MS,
                        MIN_LOCATION_DISTANCE_M,
                        locationListener,
                        Looper.getMainLooper()
                    );
                    requested = true;
                }
            }
            Location bestLast = getBestLastKnownLocation();
            if (bestLast != null) {
                handleLocation(bestLast);
            }
        } catch (SecurityException ignored) {
            stopSharingAndSelf("permission_revoked");
        }
    }

    @Nullable
    private Location getBestLastKnownLocation() {
        if (locationManager == null || !hasLocationPermission(this)) return null;
        Location best = null;
        String[] providers = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            ? new String[] { LocationManager.FUSED_PROVIDER, LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER }
            : new String[] { LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER };
        for (String provider : providers) {
            try {
                if (!locationManager.isProviderEnabled(provider)) continue;
                Location candidate = locationManager.getLastKnownLocation(provider);
                if (candidate == null) continue;
                if (best == null || candidate.getTime() > best.getTime()) {
                    best = candidate;
                }
            } catch (SecurityException | IllegalArgumentException ignored) {
                // Ignore provider errors
            }
        }
        return best;
    }

    private void stopLocationUpdates() {
        if (locationManager != null && locationListener != null) {
            try {
                locationManager.removeUpdates(locationListener);
            } catch (Exception ignored) {
                // Ignore
            }
        }
        locationListener = null;
    }

    private void handleLocation(@Nullable Location location) {
        if (!isRunning || location == null) return;
        long now = System.currentTimeMillis();
        if (expiresAtMs <= now) {
            stopSharingAndSelf("expired");
            return;
        }
        double lat = location.getLatitude();
        double lng = location.getLongitude();
        boolean insideCampus = isWithinCampusRadius(lat, lng);

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_LAST_LAT, Double.toString(lat))
            .putString(KEY_LAST_LNG, Double.toString(lng))
            .putLong(KEY_LAST_UPDATED_MS, now)
            .putBoolean(KEY_INSIDE_CAMPUS, insideCampus)
            .apply();

        if (insideCampus) {
            sentOutsideClear = false;
            if (now - lastRemotePingMs >= MIN_REMOTE_PING_INTERVAL_MS) {
                lastRemotePingMs = now;
                postLocationPingAsync(lat, lng, now);
            }
        } else if (!sentOutsideClear) {
            sentOutsideClear = true;
            clearRemotePingAsync();
        }
    }

    private boolean isWithinCampusRadius(double lat, double lng) {
        if (Double.isNaN(centerLat) || Double.isNaN(centerLng)) return true;
        double dLat = Math.toRadians(lat - centerLat);
        double dLng = Math.toRadians(lng - centerLng);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
            + Math.cos(Math.toRadians(centerLat))
            * Math.cos(Math.toRadians(lat))
            * Math.sin(dLng / 2)
            * Math.sin(dLng / 2);
        double dist = 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return dist <= radiusMeters;
    }

    private void postLocationPingAsync(double lat, double lng, long nowMs) {
        if (supabaseUrl.isEmpty() || supabaseAnonKey.isEmpty() || accessToken.isEmpty() || userId.isEmpty()) {
            return;
        }
        final String targetUrl = supabaseUrl + "/rest/v1/location_pings?on_conflict=user_id";
        final String anonKey = supabaseAnonKey;
        final String bearer = accessToken;
        final String uid = userId;
        final String uniId = universityId;
        final String campus = campusName;
        final String nick = nickname;
        final int doodle = doodleIdx;
        final int radius = radiusMeters;
        final long effectiveExpiry = Math.min(nowMs + MAX_PING_TTL_MS, expiresAtMs);

        networkExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                JSONObject body = new JSONObject();
                body.put("user_id", uid);
                body.put("university_id", uniId);
                body.put("campus_name", campus);
                body.put("nickname", nick);
                body.put("doodle_idx", doodle);
                body.put("lat", lat);
                body.put("lng", lng);
                body.put("radius_meters", radius);
                body.put("is_sharing", true);
                body.put("expires_at", formatIsoUtc(effectiveExpiry));
                body.put("updated_at", formatIsoUtc(nowMs));

                conn = (HttpURLConnection) new URL(targetUrl).openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(10_000);
                conn.setReadTimeout(10_000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                conn.setRequestProperty("apikey", anonKey);
                conn.setRequestProperty("Authorization", "Bearer " + bearer);
                conn.setRequestProperty("Prefer", "resolution=merge-duplicates,return=minimal");

                byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(payload);
                }
                int code = conn.getResponseCode();
                if (code == 401) {
                    mainHandler.post(() -> stopSharingAndSelf("auth_expired"));
                }
            } catch (Exception ignored) {
                // Offline or transient network error; retry on next location tick
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private void clearRemotePingAsync() {
        if (supabaseUrl.isEmpty() || supabaseAnonKey.isEmpty() || accessToken.isEmpty() || userId.isEmpty()) {
            return;
        }
        final String anonKey = supabaseAnonKey;
        final String bearer = accessToken;
        final String uid = userId;
        final String baseUrl = supabaseUrl;

        networkExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                String encodedUid = URLEncoder.encode(uid, "UTF-8");
                String targetUrl = baseUrl + "/rest/v1/location_pings?user_id=eq." + encodedUid;
                conn = (HttpURLConnection) new URL(targetUrl).openConnection();
                conn.setRequestMethod("PATCH");
                conn.setConnectTimeout(8_000);
                conn.setReadTimeout(8_000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                conn.setRequestProperty("apikey", anonKey);
                conn.setRequestProperty("Authorization", "Bearer " + bearer);
                conn.setRequestProperty("Prefer", "return=minimal");

                byte[] payload = "{\"is_sharing\":false}".getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(payload);
                }
                conn.getResponseCode();
            } catch (Exception ignored) {
                // Ignore offline errors during stop
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private void stopSharingAndSelf(String reason) {
        boolean wasRunning = isRunning;
        isRunning = false;
        mainHandler.removeCallbacks(expiryTickRunnable);
        stopLocationUpdates();
        if (wasRunning) {
            clearRemotePingAsync();
        }
        accessToken = "";
        clearPersistedState(this);
        TimedLocationSharePlugin.dispatchStateChanged(false, 0L, 0, "", reason);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        stopSelf();
    }

    private void persistActiveState() {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putBoolean(KEY_ACTIVE, true)
            .putLong(KEY_EXPIRES_AT_MS, expiresAtMs)
            .putInt(KEY_DURATION_MINUTES, durationMinutes)
            .putString(KEY_CAMPUS_NAME, campusName)
            .putString(KEY_USER_ID, userId)
            .apply();
    }

    public static void clearPersistedState(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().clear().apply();
    }

    private Notification buildNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent stopIntent = new Intent(this, TimedLocationShareService.class);
        stopIntent.setAction(ACTION_STOP);
        stopIntent.putExtra(EXTRA_STOP_REASON, "notification_stop");
        PendingIntent stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        long remainingMs = Math.max(0L, expiresAtMs - System.currentTimeMillis());
        long remainingMin = Math.max(1L, (remainingMs + 59_999L) / 60_000L);
        String remainingLabel;
        if (remainingMin >= 60L) {
            long hrs = remainingMin / 60L;
            long mins = remainingMin % 60L;
            remainingLabel = mins > 0L ? (hrs + "時間" + mins + "分") : (hrs + "時間");
        } else {
            remainingLabel = remainingMin + "分";
        }

        String title = "位置共有中（残り" + remainingLabel + "）";
        String body = (campusName.isEmpty() ? "キャンパス" : campusName)
            + "周辺 · 時間終了で自動停止します";

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_komanavi)
            .setContentTitle(title)
            .setContentText(body)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openPending)
            .addAction(0, "共有を停止", stopPending)
            .build();
    }

    private void updateOngoingNotification() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && isRunning) {
            nm.notify(NOTIFICATION_ID, buildNotification());
        }
    }

    public static void ensureNotificationChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
        if (existing != null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "時間指定の位置共有",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("設定した時間中、キャンパス周辺の現在地を共有している間のみ表示されます。");
        channel.setShowBadge(false);
        nm.createNotificationChannel(channel);
    }

    public static boolean hasLocationPermission(Context context) {
        return ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
    }

    private static String formatIsoUtc(long epochMs) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date(epochMs));
    }

    @Override
    public void onDestroy() {
        isRunning = false;
        mainHandler.removeCallbacks(expiryTickRunnable);
        stopLocationUpdates();
        networkExecutor.shutdown();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
