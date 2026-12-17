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
import java.util.Calendar;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Full Weekly Timetable Grid Widget displaying Monday-Friday (or Monday-Saturday)
 * across Periods 1..7 in KomaNavi's 8-color pastel palette with JST today/period highlights.
 */
public class WeeklyTimetableWidgetProvider extends AppWidgetProvider {

    private static final int MAX_DAYS = 6;
    private static final int MAX_PERIODS = 7;

    private static final int[] DAY_HEADER_IDS = {
        R.id.grid_day_0,
        R.id.grid_day_1,
        R.id.grid_day_2,
        R.id.grid_day_3,
        R.id.grid_day_4,
        R.id.grid_day_5,
    };

    private static final int[] ROW_IDS = {
        R.id.grid_row_1,
        R.id.grid_row_2,
        R.id.grid_row_3,
        R.id.grid_row_4,
        R.id.grid_row_5,
        R.id.grid_row_6,
        R.id.grid_row_7,
    };

    private static final int[] PERIOD_NUM_IDS = {
        R.id.grid_period_num_1,
        R.id.grid_period_num_2,
        R.id.grid_period_num_3,
        R.id.grid_period_num_4,
        R.id.grid_period_num_5,
        R.id.grid_period_num_6,
        R.id.grid_period_num_7,
    };

    private static final int[] PERIOD_TIME_IDS = {
        R.id.grid_period_time_1,
        R.id.grid_period_time_2,
        R.id.grid_period_time_3,
        R.id.grid_period_time_4,
        R.id.grid_period_time_5,
        R.id.grid_period_time_6,
        R.id.grid_period_time_7,
    };

    private static final int[][] CELL_IDS = {
        { R.id.grid_cell_1_0, R.id.grid_cell_1_1, R.id.grid_cell_1_2, R.id.grid_cell_1_3, R.id.grid_cell_1_4, R.id.grid_cell_1_5 },
        { R.id.grid_cell_2_0, R.id.grid_cell_2_1, R.id.grid_cell_2_2, R.id.grid_cell_2_3, R.id.grid_cell_2_4, R.id.grid_cell_2_5 },
        { R.id.grid_cell_3_0, R.id.grid_cell_3_1, R.id.grid_cell_3_2, R.id.grid_cell_3_3, R.id.grid_cell_3_4, R.id.grid_cell_3_5 },
        { R.id.grid_cell_4_0, R.id.grid_cell_4_1, R.id.grid_cell_4_2, R.id.grid_cell_4_3, R.id.grid_cell_4_4, R.id.grid_cell_4_5 },
        { R.id.grid_cell_5_0, R.id.grid_cell_5_1, R.id.grid_cell_5_2, R.id.grid_cell_5_3, R.id.grid_cell_5_4, R.id.grid_cell_5_5 },
        { R.id.grid_cell_6_0, R.id.grid_cell_6_1, R.id.grid_cell_6_2, R.id.grid_cell_6_3, R.id.grid_cell_6_4, R.id.grid_cell_6_5 },
        { R.id.grid_cell_7_0, R.id.grid_cell_7_1, R.id.grid_cell_7_2, R.id.grid_cell_7_3, R.id.grid_cell_7_4, R.id.grid_cell_7_5 },
    };

    private static final int[][] TITLE_IDS = {
        { R.id.grid_title_1_0, R.id.grid_title_1_1, R.id.grid_title_1_2, R.id.grid_title_1_3, R.id.grid_title_1_4, R.id.grid_title_1_5 },
        { R.id.grid_title_2_0, R.id.grid_title_2_1, R.id.grid_title_2_2, R.id.grid_title_2_3, R.id.grid_title_2_4, R.id.grid_title_2_5 },
        { R.id.grid_title_3_0, R.id.grid_title_3_1, R.id.grid_title_3_2, R.id.grid_title_3_3, R.id.grid_title_3_4, R.id.grid_title_3_5 },
        { R.id.grid_title_4_0, R.id.grid_title_4_1, R.id.grid_title_4_2, R.id.grid_title_4_3, R.id.grid_title_4_4, R.id.grid_title_4_5 },
        { R.id.grid_title_5_0, R.id.grid_title_5_1, R.id.grid_title_5_2, R.id.grid_title_5_3, R.id.grid_title_5_4, R.id.grid_title_5_5 },
        { R.id.grid_title_6_0, R.id.grid_title_6_1, R.id.grid_title_6_2, R.id.grid_title_6_3, R.id.grid_title_6_4, R.id.grid_title_6_5 },
        { R.id.grid_title_7_0, R.id.grid_title_7_1, R.id.grid_title_7_2, R.id.grid_title_7_3, R.id.grid_title_7_4, R.id.grid_title_7_5 },
    };

    private static final int[][] ROOM_IDS = {
        { R.id.grid_room_1_0, R.id.grid_room_1_1, R.id.grid_room_1_2, R.id.grid_room_1_3, R.id.grid_room_1_4, R.id.grid_room_1_5 },
        { R.id.grid_room_2_0, R.id.grid_room_2_1, R.id.grid_room_2_2, R.id.grid_room_2_3, R.id.grid_room_2_4, R.id.grid_room_2_5 },
        { R.id.grid_room_3_0, R.id.grid_room_3_1, R.id.grid_room_3_2, R.id.grid_room_3_3, R.id.grid_room_3_4, R.id.grid_room_3_5 },
        { R.id.grid_room_4_0, R.id.grid_room_4_1, R.id.grid_room_4_2, R.id.grid_room_4_3, R.id.grid_room_4_4, R.id.grid_room_4_5 },
        { R.id.grid_room_5_0, R.id.grid_room_5_1, R.id.grid_room_5_2, R.id.grid_room_5_3, R.id.grid_room_5_4, R.id.grid_room_5_5 },
        { R.id.grid_room_6_0, R.id.grid_room_6_1, R.id.grid_room_6_2, R.id.grid_room_6_3, R.id.grid_room_6_4, R.id.grid_room_6_5 },
        { R.id.grid_room_7_0, R.id.grid_room_7_1, R.id.grid_room_7_2, R.id.grid_room_7_3, R.id.grid_room_7_4, R.id.grid_room_7_5 },
    };

    private static final int[] CELL_BG_IDS = {
        R.drawable.widget_grid_cell_0,
        R.drawable.widget_grid_cell_1,
        R.drawable.widget_grid_cell_2,
        R.drawable.widget_grid_cell_3,
        R.drawable.widget_grid_cell_4,
        R.drawable.widget_grid_cell_5,
        R.drawable.widget_grid_cell_6,
        R.drawable.widget_grid_cell_7,
    };

    private static final int COLOR_INK_PRIMARY = Color.parseColor("#191F28");
    private static final int COLOR_INK_SECONDARY = Color.parseColor("#4E5968");
    private static final int COLOR_INK_MUTED = Color.parseColor("#6B7684");
    private static final int COLOR_INK_SUBTLE = Color.parseColor("#8B95A1");
    private static final int COLOR_GREEN = Color.parseColor("#059669");
    private static final int COLOR_BRAND = Color.parseColor("#2563EB");
    private static final int COLOR_CANCEL = Color.parseColor("#D22030");

    private static final class GridSlot {
        final String name;
        final String room;
        final int colorIdx;
        final boolean cancelled;
        final boolean continuation;

        GridSlot(String name, String room, int colorIdx, boolean cancelled, boolean continuation) {
            this.name = name;
            this.room = room;
            this.colorIdx = colorIdx;
            this.cancelled = cancelled;
            this.continuation = continuation;
        }
    }

    static void updateAllWidgets(Context context) {
        if (context == null) return;
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (manager == null) return;
        ComponentName provider = new ComponentName(context, WeeklyTimetableWidgetProvider.class);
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
        int count = CELL_BG_IDS.length;
        return ((rawIdx % count) + count) % count;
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

    private static void updateSingleWidget(Context context, AppWidgetManager manager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_timetable_grid);

        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getActivity(context, 1, launchIntent, pendingFlags);
        views.setOnClickPendingIntent(R.id.widget_grid_root, pendingIntent);

        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("Asia/Tokyo"));
        int todayIdx = toKomanaviDayIndex(cal.get(Calendar.DAY_OF_WEEK));
        String nowHHMM = String.format(
            Locale.US,
            "%02d:%02d",
            cal.get(Calendar.HOUR_OF_DAY),
            cal.get(Calendar.MINUTE)
        );

        String planLabel = "Plan A";
        GridSlot[][] grid = new GridSlot[MAX_PERIODS][MAX_DAYS];
        String[] periodStarts = new String[MAX_PERIODS];
        String[] periodEnds = new String[MAX_PERIODS];
        for (int i = 0; i < MAX_PERIODS; i++) {
            periodStarts[i] = "";
            periodEnds[i] = "";
        }

        boolean hasSnapshot = false;
        boolean hasSaturday = false;
        int highestPeriod = 5;
        int totalCourses = 0;
        double totalCredits = 0;
        int currentPeriodOneBased = -1;
        int nextTodayPeriod = -1;
        String nextTodayStart = "";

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

                JSONArray periodTimes = root.optJSONArray("periodTimes");
                if (periodTimes != null) {
                    int ptLen = Math.min(MAX_PERIODS, periodTimes.length());
                    for (int p = 0; p < ptLen; p++) {
                        JSONArray slot = periodTimes.optJSONArray(p);
                        if (slot == null) continue;
                        periodStarts[p] = slot.optString(0, "").trim();
                        periodEnds[p] = slot.optString(1, "").trim();
                    }
                }

                JSONArray courses = root.optJSONArray("courses");
                if (courses != null) {
                    for (int i = 0; i < courses.length(); i++) {
                        JSONObject item = courses.optJSONObject(i);
                        if (item == null) continue;
                        int day = item.optInt("day", -1);
                        int period = item.optInt("period", 0);
                        String name = item.optString("name", "").trim();
                        if (day < 0 || day >= MAX_DAYS || period < 1 || period > MAX_PERIODS || name.isEmpty()) {
                            continue;
                        }
                        int span = Math.max(1, Math.min(item.optInt("spanPeriods", 1), MAX_PERIODS - period + 1));
                        int colorIdx = normalizeColorIdx(item.has("colorIdx") ? item.optInt("colorIdx", period - 1) : (period - 1));
                        String room = item.optString("room", "").trim();
                        String status = item.optString("status", "normal").trim();
                        boolean cancelled = "cancelled".equals(status);
                        String startTime = item.optString("startTime", "").trim();
                        String endTime = item.optString("endTime", "").trim();
                        double credits = item.optDouble("credits", 0);

                        totalCourses += 1;
                        if (!Double.isNaN(credits) && credits > 0) totalCredits += credits;
                        if (day == 5) hasSaturday = true;
                        int endPeriod = Math.min(MAX_PERIODS, period + span - 1);
                        if (endPeriod > highestPeriod) highestPeriod = endPeriod;

                        if (!startTime.isEmpty() && periodStarts[period - 1].isEmpty()) {
                            periodStarts[period - 1] = startTime;
                        }
                        if (!endTime.isEmpty() && periodEnds[endPeriod - 1].isEmpty()) {
                            periodEnds[endPeriod - 1] = endTime;
                        }

                        if (!cancelled && day == todayIdx && !startTime.isEmpty() && !endTime.isEmpty()) {
                            if (nowHHMM.compareTo(startTime) >= 0 && nowHHMM.compareTo(endTime) <= 0) {
                                currentPeriodOneBased = period;
                            } else if (nowHHMM.compareTo(startTime) < 0 && (nextTodayPeriod < 0 || period < nextTodayPeriod)) {
                                nextTodayPeriod = period;
                                nextTodayStart = startTime;
                            }
                        }

                        for (int offset = 0; offset < span; offset++) {
                            int pIdx = period - 1 + offset;
                            if (pIdx >= MAX_PERIODS) break;
                            if (grid[pIdx][day] == null || offset == 0) {
                                grid[pIdx][day] = new GridSlot(name, room, colorIdx, cancelled, offset > 0);
                            }
                        }
                    }
                }
            } catch (Exception ignored) {
                // Keep safe fallback UI if cached JSON is malformed
            }
        }

        if (currentPeriodOneBased < 0) {
            for (int p = 0; p < MAX_PERIODS; p++) {
                if (!periodStarts[p].isEmpty() && !periodEnds[p].isEmpty()
                    && nowHHMM.compareTo(periodStarts[p]) >= 0 && nowHHMM.compareTo(periodEnds[p]) <= 0) {
                    currentPeriodOneBased = p + 1;
                    break;
                }
            }
        }

        views.setTextViewText(R.id.widget_grid_header_meta, "時間割 · " + planLabel);

        if (currentPeriodOneBased > 0) {
            views.setViewVisibility(R.id.widget_grid_status_pill, View.VISIBLE);
            views.setInt(R.id.widget_grid_status_pill, "setBackgroundResource", R.drawable.widget_status_live_bg);
            views.setTextColor(R.id.widget_grid_status_pill, COLOR_GREEN);
            views.setTextViewText(R.id.widget_grid_status_pill, "授業中 · " + currentPeriodOneBased + "限");
        } else if (nextTodayPeriod > 0) {
            views.setViewVisibility(R.id.widget_grid_status_pill, View.VISIBLE);
            views.setInt(R.id.widget_grid_status_pill, "setBackgroundResource", R.drawable.widget_status_next_bg);
            views.setTextColor(R.id.widget_grid_status_pill, COLOR_BRAND);
            views.setTextViewText(R.id.widget_grid_status_pill, "次 " + nextTodayStart + " · " + nextTodayPeriod + "限");
        } else if (totalCourses > 0) {
            views.setViewVisibility(R.id.widget_grid_status_pill, View.VISIBLE);
            views.setInt(R.id.widget_grid_status_pill, "setBackgroundResource", R.drawable.widget_status_done_bg);
            views.setTextColor(R.id.widget_grid_status_pill, COLOR_INK_MUTED);
            String creditText = (Math.abs(totalCredits - Math.round(totalCredits)) < 0.05)
                ? String.format(Locale.US, "%d科目 · %d単位", totalCourses, Math.round(totalCredits))
                : String.format(Locale.US, "%d科目 · %.1f単位", totalCourses, totalCredits);
            views.setTextViewText(R.id.widget_grid_status_pill, creditText);
        } else {
            views.setViewVisibility(R.id.widget_grid_status_pill, View.GONE);
        }

        if (totalCourses == 0) {
            views.setViewVisibility(R.id.widget_grid_body, View.GONE);
            views.setViewVisibility(R.id.widget_grid_empty_container, View.VISIBLE);
            if (!hasSnapshot) {
                views.setTextViewText(R.id.widget_grid_empty_title, "時間割を同期してください");
                views.setTextViewText(R.id.widget_grid_empty_subtitle, "アプリを開くと自動で反映されます");
            } else {
                views.setTextViewText(R.id.widget_grid_empty_title, planLabel + " に授業がまだありません");
                views.setTextViewText(R.id.widget_grid_empty_subtitle, "タップして時間割を登録できます");
            }
            manager.updateAppWidget(appWidgetId, views);
            return;
        }

        views.setViewVisibility(R.id.widget_grid_body, View.VISIBLE);
        views.setViewVisibility(R.id.widget_grid_empty_container, View.GONE);

        int visibleDays = hasSaturday ? 6 : 5;
        for (int d = 0; d < MAX_DAYS; d++) {
            boolean showDay = d < visibleDays;
            views.setViewVisibility(DAY_HEADER_IDS[d], showDay ? View.VISIBLE : View.GONE);
            if (!showDay) continue;
            boolean isToday = d == todayIdx;
            views.setInt(
                DAY_HEADER_IDS[d],
                "setBackgroundResource",
                isToday ? R.drawable.widget_grid_day_today_bg : R.drawable.widget_grid_day_normal_bg
            );
            views.setTextColor(DAY_HEADER_IDS[d], isToday ? COLOR_GREEN : COLOR_INK_MUTED);
        }

        int visiblePeriods = Math.max(5, Math.min(MAX_PERIODS, highestPeriod));
        boolean compactHeight = isCompactHeight(manager, appWidgetId, visiblePeriods);

        for (int p = 0; p < MAX_PERIODS; p++) {
            boolean showRow = p < visiblePeriods;
            views.setViewVisibility(ROW_IDS[p], showRow ? View.VISIBLE : View.GONE);
            if (!showRow) continue;

            boolean isCurrentPeriod = (p + 1) == currentPeriodOneBased;
            views.setTextColor(PERIOD_NUM_IDS[p], isCurrentPeriod ? COLOR_GREEN : COLOR_INK_PRIMARY);
            if (!periodStarts[p].isEmpty() && !compactHeight) {
                views.setViewVisibility(PERIOD_TIME_IDS[p], View.VISIBLE);
                views.setTextViewText(PERIOD_TIME_IDS[p], periodStarts[p]);
                views.setTextColor(PERIOD_TIME_IDS[p], isCurrentPeriod ? COLOR_GREEN : COLOR_INK_SUBTLE);
            } else {
                views.setViewVisibility(PERIOD_TIME_IDS[p], View.GONE);
            }

            for (int d = 0; d < MAX_DAYS; d++) {
                boolean showCell = d < visibleDays;
                views.setViewVisibility(CELL_IDS[p][d], showCell ? View.VISIBLE : View.GONE);
                if (!showCell) continue;

                GridSlot slot = grid[p][d];
                if (slot == null) {
                    views.setInt(CELL_IDS[p][d], "setBackgroundResource", R.drawable.widget_grid_cell_empty);
                    views.setTextViewText(TITLE_IDS[p][d], "");
                    views.setViewVisibility(ROOM_IDS[p][d], View.GONE);
                    continue;
                }

                if (slot.cancelled) {
                    views.setInt(CELL_IDS[p][d], "setBackgroundResource", R.drawable.widget_grid_cell_cancel);
                    views.setTextColor(TITLE_IDS[p][d], COLOR_INK_MUTED);
                    views.setTextViewText(TITLE_IDS[p][d], slot.continuation ? "↳ 休講" : slot.name);
                    views.setViewVisibility(ROOM_IDS[p][d], View.VISIBLE);
                    views.setTextColor(ROOM_IDS[p][d], COLOR_CANCEL);
                    views.setTextViewText(ROOM_IDS[p][d], "休講");
                } else {
                    views.setInt(CELL_IDS[p][d], "setBackgroundResource", CELL_BG_IDS[slot.colorIdx]);
                    views.setTextColor(TITLE_IDS[p][d], slot.continuation ? COLOR_INK_SECONDARY : COLOR_INK_PRIMARY);
                    views.setTextViewText(TITLE_IDS[p][d], slot.continuation ? "↳ 同講義" : slot.name);
                    if (!slot.room.isEmpty() && !compactHeight) {
                        views.setViewVisibility(ROOM_IDS[p][d], View.VISIBLE);
                        views.setTextColor(ROOM_IDS[p][d], COLOR_INK_SECONDARY);
                        views.setTextViewText(ROOM_IDS[p][d], slot.room);
                    } else {
                        views.setViewVisibility(ROOM_IDS[p][d], View.GONE);
                    }
                }
            }
        }

        manager.updateAppWidget(appWidgetId, views);
    }

    private static boolean isCompactHeight(AppWidgetManager manager, int appWidgetId, int visiblePeriods) {
        try {
            Bundle options = manager.getAppWidgetOptions(appWidgetId);
            if (options == null) return false;
            int maxHeight = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
            if (maxHeight <= 0) return false;
            return maxHeight < (visiblePeriods >= 6 ? 255 : 215);
        } catch (Exception ignored) {
            return false;
        }
    }
}
