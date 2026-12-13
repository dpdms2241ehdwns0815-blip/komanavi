package jp.komanavi.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Android Home Screen Timetable Widget showing today's schedule (up to 5 periods)
 * and the next upcoming class in Asia/Tokyo time.
 */
public class TimetableWidgetProvider extends AppWidgetProvider {

    private static final int[] ROW_IDS = {
        R.id.widget_row_1,
        R.id.widget_row_2,
        R.id.widget_row_3,
        R.id.widget_row_4,
        R.id.widget_row_5,
    };
    private static final int[] PERIOD_IDS = {
        R.id.widget_row_period_1,
        R.id.widget_row_period_2,
        R.id.widget_row_period_3,
        R.id.widget_row_period_4,
        R.id.widget_row_period_5,
    };
    private static final int[] TITLE_IDS = {
        R.id.widget_row_title_1,
        R.id.widget_row_title_2,
        R.id.widget_row_title_3,
        R.id.widget_row_title_4,
        R.id.widget_row_title_5,
    };
    private static final int[] META_IDS = {
        R.id.widget_row_meta_1,
        R.id.widget_row_meta_2,
        R.id.widget_row_meta_3,
        R.id.widget_row_meta_4,
        R.id.widget_row_meta_5,
    };

    private static final String[] DAY_NAMES = { "月曜", "火曜", "水曜", "木曜", "金曜", "土曜" };

    private static final class CourseRow {
        final int period;
        final String name;
        final String room;
        final String startTime;
        final String endTime;

        CourseRow(int period, String name, String room, String startTime, String endTime) {
            this.period = period;
            this.name = name;
            this.room = room;
            this.startTime = startTime;
            this.endTime = endTime;
        }
    }

    static void updateAllWidgets(Context context) {
        if (context == null) return;
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (manager == null) return;
        ComponentName provider = new ComponentName(context, TimetableWidgetProvider.class);
        int[] ids = manager.getAppWidgetIds(provider);
        if (ids != null && ids.length > 0) {
            for (int appWidgetId : ids) {
                updateSingleWidget(context, manager, appWidgetId);
            }
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        if (appWidgetIds == null) return;
        for (int appWidgetId : appWidgetIds) {
            updateSingleWidget(context, appWidgetManager, appWidgetId);
        }
    }

    private static void updateSingleWidget(Context context, AppWidgetManager manager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_timetable);

        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getActivity(context, 0, launchIntent, pendingFlags);
        views.setOnClickPendingIntent(R.id.widget_root, pendingIntent);

        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("Asia/Tokyo"));
        int todayIdx = toKomanaviDayIndex(cal.get(Calendar.DAY_OF_WEEK));
        String nowHHMM = String.format(
            Locale.US,
            "%02d:%02d",
            cal.get(Calendar.HOUR_OF_DAY),
            cal.get(Calendar.MINUTE)
        );

        String dayLabel = (todayIdx >= 0 && todayIdx < DAY_NAMES.length) ? DAY_NAMES[todayIdx] : "日曜";
        String planLabel = "Plan A";
        List<CourseRow> todayCourses = new ArrayList<>();
        boolean hasSnapshot = false;

        SharedPreferences prefs = context.getSharedPreferences(TimetableWidgetPlugin.PREFS_NAME, Context.MODE_PRIVATE);
        String rawJson = prefs.getString(TimetableWidgetPlugin.KEY_SNAPSHOT_JSON, "");

        if (rawJson != null && !rawJson.trim().isEmpty()) {
            hasSnapshot = true;
            try {
                JSONObject root = new JSONObject(rawJson);
                String activePlan = root.optString("activePlan", "A").trim();
                if (!activePlan.isEmpty()) {
                    planLabel = "Plan " + activePlan;
                }
                JSONArray courses = root.optJSONArray("courses");
                if (courses != null && todayIdx >= 0) {
                    for (int i = 0; i < courses.length(); i++) {
                        JSONObject item = courses.optJSONObject(i);
                        if (item == null) continue;
                        if (item.optInt("day", -1) != todayIdx) continue;
                        int period = item.optInt("period", 0);
                        String name = item.optString("name", "").trim();
                        if (period <= 0 || name.isEmpty()) continue;
                        String room = item.optString("room", "").trim();
                        String startTime = item.optString("startTime", "").trim();
                        String endTime = item.optString("endTime", "").trim();
                        todayCourses.add(new CourseRow(period, name, room, startTime, endTime));
                    }
                }
            } catch (Exception ignored) {
                // Keep safe fallback UI if cached JSON is malformed
            }
        }

        Collections.sort(todayCourses, Comparator.comparingInt(c -> c.period));

        views.setTextViewText(R.id.widget_header_meta, planLabel + " · " + dayLabel);

        CourseRow nextCourse = null;
        for (CourseRow row : todayCourses) {
            if (row.endTime.isEmpty() || nowHHMM.compareTo(row.endTime) <= 0) {
                nextCourse = row;
                break;
            }
        }
        if (nextCourse != null) {
            String timePrefix = !nextCourse.startTime.isEmpty() ? nextCourse.startTime + " " : "";
            views.setTextViewText(R.id.widget_next_pill, "次: " + timePrefix + nextCourse.period + "限");
        } else if (!todayCourses.isEmpty()) {
            views.setTextViewText(R.id.widget_next_pill, "本日の授業終了");
        } else {
            views.setTextViewText(R.id.widget_next_pill, "");
        }

        if (todayCourses.isEmpty()) {
            views.setViewVisibility(R.id.widget_rows_container, View.GONE);
            views.setViewVisibility(R.id.widget_empty_view, View.VISIBLE);
            String emptyMsg = !hasSnapshot
                ? "アプリを開いて時間割を同期してください"
                : (todayIdx < 0 ? "日曜日は休講・休日です\nタップして時間割を開く" : dayLabel + "日の授業はありません\nタップして時間割を開く");
            views.setTextViewText(R.id.widget_empty_view, emptyMsg);
            for (int rowId : ROW_IDS) {
                views.setViewVisibility(rowId, View.GONE);
            }
        } else {
            views.setViewVisibility(R.id.widget_rows_container, View.VISIBLE);
            views.setViewVisibility(R.id.widget_empty_view, View.GONE);
            int limit = Math.min(ROW_IDS.length, todayCourses.size());
            for (int i = 0; i < ROW_IDS.length; i++) {
                if (i < limit) {
                    CourseRow row = todayCourses.get(i);
                    views.setViewVisibility(ROW_IDS[i], View.VISIBLE);
                    views.setTextViewText(PERIOD_IDS[i], row.period + "限");
                    views.setTextViewText(TITLE_IDS[i], row.name);
                    StringBuilder meta = new StringBuilder();
                    if (!row.room.isEmpty()) meta.append(row.room);
                    if (!row.startTime.isEmpty()) {
                        if (meta.length() > 0) meta.append(" · ");
                        meta.append(row.startTime);
                    }
                    views.setTextViewText(META_IDS[i], meta.toString());
                } else {
                    views.setViewVisibility(ROW_IDS[i], View.GONE);
                }
            }
        }

        manager.updateAppWidget(appWidgetId, views);
    }

    private static int toKomanaviDayIndex(int calendarDayOfWeek) {
        switch (calendarDayOfWeek) {
            case Calendar.MONDAY:
                return 0;
            case Calendar.TUESDAY:
                return 1;
            case Calendar.WEDNESDAY:
                return 2;
            case Calendar.THURSDAY:
                return 3;
            case Calendar.FRIDAY:
                return 4;
            case Calendar.SATURDAY:
                return 5;
            default:
                return -1;
        }
    }
}
