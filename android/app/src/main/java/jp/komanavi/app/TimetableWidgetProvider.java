package jp.komanavi.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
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
 * Android Home Screen Timetable Widget showing today's schedule (up to 6 periods)
 * in KomaNavi's 8-color pastel palette with active/next class highlights in Asia/Tokyo time.
 */
public class TimetableWidgetProvider extends AppWidgetProvider {

    private static final int[] ROW_IDS = {
        R.id.widget_row_1,
        R.id.widget_row_2,
        R.id.widget_row_3,
        R.id.widget_row_4,
        R.id.widget_row_5,
        R.id.widget_row_6,
    };
    private static final int[] PERIOD_IDS = {
        R.id.widget_row_period_1,
        R.id.widget_row_period_2,
        R.id.widget_row_period_3,
        R.id.widget_row_period_4,
        R.id.widget_row_period_5,
        R.id.widget_row_period_6,
    };
    private static final int[] TITLE_IDS = {
        R.id.widget_row_title_1,
        R.id.widget_row_title_2,
        R.id.widget_row_title_3,
        R.id.widget_row_title_4,
        R.id.widget_row_title_5,
        R.id.widget_row_title_6,
    };
    private static final int[] BADGE_IDS = {
        R.id.widget_row_badge_1,
        R.id.widget_row_badge_2,
        R.id.widget_row_badge_3,
        R.id.widget_row_badge_4,
        R.id.widget_row_badge_5,
        R.id.widget_row_badge_6,
    };
    private static final int[] META_IDS = {
        R.id.widget_row_meta_1,
        R.id.widget_row_meta_2,
        R.id.widget_row_meta_3,
        R.id.widget_row_meta_4,
        R.id.widget_row_meta_5,
        R.id.widget_row_meta_6,
    };
    private static final int[] COURSE_BG_IDS = {
        R.drawable.widget_course_bg_0,
        R.drawable.widget_course_bg_1,
        R.drawable.widget_course_bg_2,
        R.drawable.widget_course_bg_3,
        R.drawable.widget_course_bg_4,
        R.drawable.widget_course_bg_5,
        R.drawable.widget_course_bg_6,
        R.drawable.widget_course_bg_7,
    };

    private static final String[] DAY_SHORT = { "月", "火", "水", "木", "金", "土" };
    private static final String[] DAY_NAMES = { "月曜", "火曜", "水曜", "木曜", "金曜", "土曜" };

    private static final int COLOR_INK_PRIMARY = Color.parseColor("#191F28");
    private static final int COLOR_INK_SECONDARY = Color.parseColor("#4E5968");
    private static final int COLOR_INK_DONE = Color.parseColor("#8B95A1");
    private static final int COLOR_INK_DONE_META = Color.parseColor("#9AA3AE");
    private static final int COLOR_BRAND = Color.parseColor("#2563EB");
    private static final int COLOR_LIVE = Color.parseColor("#027648");
    private static final int COLOR_DONE_PILL = Color.parseColor("#6B7684");
    private static final int COLOR_CANCEL = Color.parseColor("#D22030");

    private static final class CourseRow {
        final int period;
        final int spanPeriods;
        final int colorIdx;
        final String status;
        final String name;
        final String room;
        final String startTime;
        final String endTime;

        CourseRow(
            int period,
            int spanPeriods,
            int colorIdx,
            String status,
            String name,
            String room,
            String startTime,
            String endTime
        ) {
            this.period = period;
            this.spanPeriods = spanPeriods;
            this.colorIdx = colorIdx;
            this.status = status;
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

    @Override
    public void onAppWidgetOptionsChanged(
        Context context,
        AppWidgetManager appWidgetManager,
        int appWidgetId,
        Bundle newOptions
    ) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions);
        updateSingleWidget(context, appWidgetManager, appWidgetId);
    }

    private static int normalizeColorIdx(int rawIdx) {
        int count = COURSE_BG_IDS.length;
        return ((rawIdx % count) + count) % count;
    }

    private static int resolveMaxVisibleRows(AppWidgetManager manager, int appWidgetId) {
        try {
            Bundle options = manager.getAppWidgetOptions(appWidgetId);
            if (options == null) return ROW_IDS.length;
            int maxHeight = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
            if (maxHeight <= 0) return ROW_IDS.length;
            if (maxHeight < 145) return 2;
            if (maxHeight < 180) return 3;
            if (maxHeight < 215) return 4;
            if (maxHeight < 250) return 5;
            return ROW_IDS.length;
        } catch (Exception ignored) {
            return ROW_IDS.length;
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
        int month = cal.get(Calendar.MONTH) + 1;
        int dayOfMonth = cal.get(Calendar.DAY_OF_MONTH);
        String nowHHMM = String.format(
            Locale.US,
            "%02d:%02d",
            cal.get(Calendar.HOUR_OF_DAY),
            cal.get(Calendar.MINUTE)
        );

        String dayShort = (todayIdx >= 0 && todayIdx < DAY_SHORT.length) ? DAY_SHORT[todayIdx] : "日";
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
                        int spanPeriods = Math.max(1, item.optInt("spanPeriods", 1));
                        int colorIdx = item.has("colorIdx")
                            ? normalizeColorIdx(item.optInt("colorIdx", period - 1))
                            : normalizeColorIdx(period - 1);
                        String status = item.optString("status", "normal").trim();
                        String room = item.optString("room", "").trim();
                        String startTime = item.optString("startTime", "").trim();
                        String endTime = item.optString("endTime", "").trim();
                        todayCourses.add(new CourseRow(period, spanPeriods, colorIdx, status, name, room, startTime, endTime));
                    }
                }
            } catch (Exception ignored) {
                // Keep safe fallback UI if cached JSON is malformed
            }
        }

        Collections.sort(todayCourses, Comparator.comparingInt(c -> c.period));

        views.setTextViewText(R.id.widget_header_meta, month + "/" + dayOfMonth + "(" + dayShort + ") · " + planLabel);

        CourseRow currentCourse = null;
        CourseRow nextCourse = null;
        int focusIdx = -1;
        for (int i = 0; i < todayCourses.size(); i++) {
            CourseRow row = todayCourses.get(i);
            boolean cancelled = "cancelled".equals(row.status);
            if (cancelled) continue;
            if (!row.startTime.isEmpty() && !row.endTime.isEmpty()
                && nowHHMM.compareTo(row.startTime) >= 0 && nowHHMM.compareTo(row.endTime) <= 0) {
                if (currentCourse == null) {
                    currentCourse = row;
                    focusIdx = i;
                }
            } else if (row.endTime.isEmpty() || nowHHMM.compareTo(row.endTime) <= 0) {
                if (nextCourse == null) {
                    nextCourse = row;
                    if (focusIdx < 0) focusIdx = i;
                }
            }
        }

        if (currentCourse != null) {
            views.setViewVisibility(R.id.widget_next_pill, View.VISIBLE);
            views.setInt(R.id.widget_next_pill, "setBackgroundResource", R.drawable.widget_status_live_bg);
            views.setTextColor(R.id.widget_next_pill, COLOR_LIVE);
            views.setTextViewText(R.id.widget_next_pill, "授業中 · " + currentCourse.period + "限");
        } else if (nextCourse != null) {
            views.setViewVisibility(R.id.widget_next_pill, View.VISIBLE);
            views.setInt(R.id.widget_next_pill, "setBackgroundResource", R.drawable.widget_status_next_bg);
            views.setTextColor(R.id.widget_next_pill, COLOR_BRAND);
            String timePrefix = !nextCourse.startTime.isEmpty() ? nextCourse.startTime + " · " : "";
            views.setTextViewText(R.id.widget_next_pill, "次 " + timePrefix + nextCourse.period + "限");
        } else if (!todayCourses.isEmpty()) {
            views.setViewVisibility(R.id.widget_next_pill, View.VISIBLE);
            views.setInt(R.id.widget_next_pill, "setBackgroundResource", R.drawable.widget_status_done_bg);
            views.setTextColor(R.id.widget_next_pill, COLOR_DONE_PILL);
            views.setTextViewText(R.id.widget_next_pill, "本日の授業終了");
        } else {
            views.setViewVisibility(R.id.widget_next_pill, View.GONE);
        }

        if (todayCourses.isEmpty()) {
            views.setViewVisibility(R.id.widget_rows_container, View.GONE);
            views.setViewVisibility(R.id.widget_empty_container, View.VISIBLE);
            if (!hasSnapshot) {
                views.setTextViewText(R.id.widget_empty_title, "時間割を同期してください");
                views.setTextViewText(R.id.widget_empty_subtitle, "アプリを開くと自動で反映されます");
            } else if (todayIdx < 0) {
                views.setTextViewText(R.id.widget_empty_title, "日曜日は休講・休日です");
                views.setTextViewText(R.id.widget_empty_subtitle, "タップして時間割を確認 · " + planLabel);
            } else {
                views.setTextViewText(R.id.widget_empty_title, dayLabel + "日の授業はありません");
                views.setTextViewText(R.id.widget_empty_subtitle, "タップして時間割を開く · " + planLabel);
            }
            for (int rowId : ROW_IDS) {
                views.setViewVisibility(rowId, View.GONE);
            }
        } else {
            views.setViewVisibility(R.id.widget_rows_container, View.VISIBLE);
            views.setViewVisibility(R.id.widget_empty_container, View.GONE);

            int maxRows = resolveMaxVisibleRows(manager, appWidgetId);
            int total = todayCourses.size();
            int startIdx = 0;
            if (total > maxRows) {
                if (focusIdx >= 0) {
                    startIdx = Math.max(0, Math.min(focusIdx, total - maxRows));
                } else {
                    startIdx = Math.max(0, total - maxRows);
                }
            }
            int limit = Math.min(maxRows, total - startIdx);

            for (int i = 0; i < ROW_IDS.length; i++) {
                if (i < limit) {
                    CourseRow row = todayCourses.get(startIdx + i);
                    views.setViewVisibility(ROW_IDS[i], View.VISIBLE);

                    boolean isCancelled = "cancelled".equals(row.status);
                    boolean isCurrent = row == currentCourse;
                    boolean isNext = row == nextCourse;
                    boolean isDone = !isCurrent && !row.endTime.isEmpty() && nowHHMM.compareTo(row.endTime) > 0;

                    String periodLabel = row.spanPeriods > 1
                        ? row.period + "-" + (row.period + row.spanPeriods - 1) + "限"
                        : row.period + "限";
                    views.setTextViewText(PERIOD_IDS[i], periodLabel);
                    views.setTextViewText(TITLE_IDS[i], row.name);

                    StringBuilder meta = new StringBuilder();
                    if (!row.room.isEmpty()) meta.append(row.room);
                    if (!row.startTime.isEmpty()) {
                        if (meta.length() > 0) meta.append(" · ");
                        meta.append(row.startTime);
                    }
                    views.setTextViewText(META_IDS[i], meta.toString());

                    if (isDone) {
                        views.setInt(ROW_IDS[i], "setBackgroundResource", R.drawable.widget_course_done_bg);
                        views.setInt(PERIOD_IDS[i], "setBackgroundResource", R.drawable.widget_period_done_bg);
                        views.setTextColor(PERIOD_IDS[i], COLOR_INK_DONE);
                        views.setTextColor(TITLE_IDS[i], COLOR_INK_DONE);
                        views.setTextColor(META_IDS[i], COLOR_INK_DONE_META);
                    } else {
                        views.setInt(ROW_IDS[i], "setBackgroundResource", COURSE_BG_IDS[normalizeColorIdx(row.colorIdx)]);
                        views.setInt(PERIOD_IDS[i], "setBackgroundResource", R.drawable.widget_period_chip_bg);
                        views.setTextColor(PERIOD_IDS[i], COLOR_INK_PRIMARY);
                        views.setTextColor(TITLE_IDS[i], COLOR_INK_PRIMARY);
                        views.setTextColor(META_IDS[i], COLOR_INK_SECONDARY);
                    }

                    if (isCancelled) {
                        views.setViewVisibility(BADGE_IDS[i], View.VISIBLE);
                        views.setInt(BADGE_IDS[i], "setBackgroundResource", R.drawable.widget_tag_cancel_bg);
                        views.setTextColor(BADGE_IDS[i], COLOR_CANCEL);
                        views.setTextViewText(BADGE_IDS[i], "休講");
                    } else if (isCurrent) {
                        views.setViewVisibility(BADGE_IDS[i], View.VISIBLE);
                        views.setInt(BADGE_IDS[i], "setBackgroundResource", R.drawable.widget_tag_chip_bg);
                        views.setTextColor(BADGE_IDS[i], COLOR_LIVE);
                        views.setTextViewText(BADGE_IDS[i], "授業中");
                    } else if (isNext && currentCourse == null) {
                        views.setViewVisibility(BADGE_IDS[i], View.VISIBLE);
                        views.setInt(BADGE_IDS[i], "setBackgroundResource", R.drawable.widget_tag_chip_bg);
                        views.setTextColor(BADGE_IDS[i], COLOR_BRAND);
                        views.setTextViewText(BADGE_IDS[i], "次");
                    } else {
                        views.setViewVisibility(BADGE_IDS[i], View.GONE);
                    }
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
