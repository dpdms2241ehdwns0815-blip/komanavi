package jp.komanavi.app;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Receives serialized timetable snapshots from Capacitor WebView,
 * persists them into SharedPreferences, and triggers Android AppWidget refresh.
 */
@CapacitorPlugin(name = "TimetableWidget")
public class TimetableWidgetPlugin extends Plugin {

    static final String PREFS_NAME = "komanavi_widget_prefs_v1";
    static final String KEY_SNAPSHOT_JSON = "timetable_snapshot_json";

    @PluginMethod
    public void updateSnapshot(PluginCall call) {
        String snapshotJson = call.getString("snapshotJson", "");
        Context context = getContext();
        if (context == null) {
            call.resolve();
            return;
        }
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_SNAPSHOT_JSON, snapshotJson != null ? snapshotJson : "").apply();
        TimetableWidgetProvider.updateAllWidgets(context);
        WeeklyTimetableWidgetProvider.updateAllWidgets(context);
        call.resolve();
    }

    @PluginMethod
    public void clearSnapshot(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.resolve();
            return;
        }
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().remove(KEY_SNAPSHOT_JSON).apply();
        TimetableWidgetProvider.updateAllWidgets(context);
        WeeklyTimetableWidgetProvider.updateAllWidgets(context);
        call.resolve();
    }
}
