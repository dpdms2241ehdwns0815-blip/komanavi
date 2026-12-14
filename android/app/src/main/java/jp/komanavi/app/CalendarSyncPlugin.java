package jp.komanavi.app;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.CalendarContract;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * Directly creates/updates a dedicated "KomaNavi 時間割" local calendar via Android CalendarContract
 * so students can sync recurring weekly classes in one tap without .ics export/import.
 */
@CapacitorPlugin(
    name = "CalendarSync",
    permissions = {
        @Permission(
            strings = {
                Manifest.permission.READ_CALENDAR,
                Manifest.permission.WRITE_CALENDAR,
            },
            alias = "calendar"
        )
    }
)
public class CalendarSyncPlugin extends Plugin {

    private static final String DEFAULT_CALENDAR_NAME = "KomaNavi 時間割";
    private static final String LOCAL_ACCOUNT_NAME = "komanavi@local";
    private static final String LOCAL_INTERNAL_NAME = "komanavi_timetable";
    private static final String DEFAULT_TIMEZONE = "Asia/Tokyo";
    private static final ExecutorService SYNC_EXECUTOR = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void syncTimetable(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable", "UNAVAILABLE");
            return;
        }

        JSArray events = call.getArray("events");
        if (events == null || events.length() == 0) {
            JSObject emptyRes = new JSObject();
            emptyRes.put("syncedCount", 0);
            emptyRes.put("calendarName", call.getString("calendarName", DEFAULT_CALENDAR_NAME));
            call.resolve(emptyRes);
            return;
        }

        if (!hasCalendarPermissions(context)) {
            requestPermissionForAlias("calendar", call, "handleCalendarPermission");
            return;
        }

        executeSyncAsync(call);
    }

    @PermissionCallback
    private void handleCalendarPermission(PluginCall call) {
        Context context = getContext();
        if (context == null || !hasCalendarPermissions(context)) {
            call.reject("Calendar permission denied", "PERMISSION_DENIED");
            return;
        }
        executeSyncAsync(call);
    }

    private boolean hasCalendarPermissions(Context context) {
        return (
            ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALENDAR)
                == PackageManager.PERMISSION_GRANTED &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_CALENDAR)
                == PackageManager.PERMISSION_GRANTED
        );
    }

    private void executeSyncAsync(PluginCall call) {
        final Context appContext = getContext().getApplicationContext();
        final String rawCalendarName = call.getString("calendarName", DEFAULT_CALENDAR_NAME);
        final String calendarName =
            rawCalendarName != null && !rawCalendarName.trim().isEmpty()
                ? rawCalendarName.trim()
                : DEFAULT_CALENDAR_NAME;
        final JSArray events = call.getArray("events");

        SYNC_EXECUTOR.execute(() -> {
            try {
                ContentResolver resolver = appContext.getContentResolver();
                long calendarId = getOrCreateDedicatedCalendar(resolver, calendarName);
                if (calendarId <= 0L) {
                    call.reject("Failed to access device calendar", "CALENDAR_UNAVAILABLE");
                    return;
                }

                // Clear prior KomaNavi timetable events in the dedicated calendar without touching personal events.
                resolver.delete(
                    CalendarContract.Events.CONTENT_URI,
                    CalendarContract.Events.CALENDAR_ID + " = ?",
                    new String[] { String.valueOf(calendarId) }
                );

                List<ContentValues> batchValues = new ArrayList<>();
                if (events != null) {
                    for (int i = 0; i < events.length(); i++) {
                        JSONObject item = events.optJSONObject(i);
                        if (item == null) continue;

                        String title = item.optString("title", "").trim();
                        if (title.isEmpty()) continue;

                        long startMs = item.optLong("startMs", 0L);
                        long endMs = item.optLong("endMs", 0L);
                        if (startMs <= 0L || endMs <= startMs) continue;

                        String location = item.optString("location", "").trim();
                        String description = item.optString("description", "").trim();
                        String rrule = item.optString("rrule", "").trim();
                        String timezone = item.optString("timezone", DEFAULT_TIMEZONE).trim();
                        if (timezone.isEmpty()) timezone = DEFAULT_TIMEZONE;

                        ContentValues cv = new ContentValues();
                        cv.put(CalendarContract.Events.CALENDAR_ID, calendarId);
                        cv.put(CalendarContract.Events.TITLE, title);
                        cv.put(CalendarContract.Events.EVENT_LOCATION, location);
                        cv.put(CalendarContract.Events.DESCRIPTION, description);
                        cv.put(CalendarContract.Events.DTSTART, startMs);
                        cv.put(CalendarContract.Events.EVENT_TIMEZONE, timezone);
                        cv.put(CalendarContract.Events.AVAILABILITY, CalendarContract.Events.AVAILABILITY_BUSY);

                        if (!rrule.isEmpty()) {
                            // Android CalendarContract forbids setting DTEND together with RRULE; use ISO-8601 DURATION instead.
                            long durationMinutes = Math.max(15L, Math.round((endMs - startMs) / 60000.0));
                            cv.put(CalendarContract.Events.DURATION, "PT" + durationMinutes + "M");
                            cv.put(CalendarContract.Events.RRULE, rrule);
                        } else {
                            cv.put(CalendarContract.Events.DTEND, endMs);
                        }
                        batchValues.add(cv);
                    }
                }

                int insertedCount = 0;
                if (!batchValues.isEmpty()) {
                    insertedCount = resolver.bulkInsert(
                        CalendarContract.Events.CONTENT_URI,
                        batchValues.toArray(new ContentValues[0])
                    );
                }

                JSObject result = new JSObject();
                result.put("syncedCount", insertedCount > 0 ? insertedCount : batchValues.size());
                result.put("calendarName", calendarName);
                call.resolve(result);
            } catch (SecurityException secErr) {
                call.reject("Calendar permission denied", "PERMISSION_DENIED", secErr);
            } catch (Exception err) {
                call.reject("Failed to sync timetable to Android calendar: " + err.getMessage(), "SYNC_FAILED", err);
            }
        });
    }

    private long getOrCreateDedicatedCalendar(ContentResolver resolver, String calendarName) {
        String[] projection = new String[] { CalendarContract.Calendars._ID };
        String selection =
            "(" +
            CalendarContract.Calendars.ACCOUNT_NAME +
            " = ? AND " +
            CalendarContract.Calendars.ACCOUNT_TYPE +
            " = ? AND " +
            CalendarContract.Calendars.NAME +
            " = ?) OR " +
            CalendarContract.Calendars.CALENDAR_DISPLAY_NAME +
            " = ?";
        String[] selectionArgs = new String[] {
            LOCAL_ACCOUNT_NAME,
            CalendarContract.ACCOUNT_TYPE_LOCAL,
            LOCAL_INTERNAL_NAME,
            calendarName,
        };

        try (Cursor cursor = resolver.query(
            CalendarContract.Calendars.CONTENT_URI,
            projection,
            selection,
            selectionArgs,
            null
        )) {
            if (cursor != null && cursor.moveToFirst()) {
                return cursor.getLong(0);
            }
        }

        Uri syncUri = CalendarContract.Calendars.CONTENT_URI
            .buildUpon()
            .appendQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER, "true")
            .appendQueryParameter(CalendarContract.Calendars.ACCOUNT_NAME, LOCAL_ACCOUNT_NAME)
            .appendQueryParameter(CalendarContract.Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL)
            .build();

        ContentValues calValues = new ContentValues();
        calValues.put(CalendarContract.Calendars.ACCOUNT_NAME, LOCAL_ACCOUNT_NAME);
        calValues.put(CalendarContract.Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL);
        calValues.put(CalendarContract.Calendars.NAME, LOCAL_INTERNAL_NAME);
        calValues.put(CalendarContract.Calendars.CALENDAR_DISPLAY_NAME, calendarName);
        calValues.put(CalendarContract.Calendars.CALENDAR_COLOR, 0xFF111111);
        calValues.put(CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL, CalendarContract.Calendars.CAL_ACCESS_OWNER);
        calValues.put(CalendarContract.Calendars.OWNER_ACCOUNT, LOCAL_ACCOUNT_NAME);
        calValues.put(CalendarContract.Calendars.VISIBLE, 1);
        calValues.put(CalendarContract.Calendars.SYNC_EVENTS, 1);
        calValues.put(CalendarContract.Calendars.CALENDAR_TIME_ZONE, DEFAULT_TIMEZONE);

        Uri createdUri = resolver.insert(syncUri, calValues);
        if (createdUri == null) return -1L;
        return ContentUris.parseId(createdUri);
    }
}
