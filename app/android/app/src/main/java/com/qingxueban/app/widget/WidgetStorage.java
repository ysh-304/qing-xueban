package com.qingxueban.app.widget;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import com.qingxueban.app.R;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import java.util.UUID;

public final class WidgetStorage {
    private static final Object LOCK = new Object();
    private static final String PREFS_NAME = "qingxueban_widget_prefs";
    private static final String KEY_SNAPSHOT = "snapshot_json";
    private static final String KEY_PENDING_TOGGLES = "pending_toggles_json";
    private static final String KEY_LAUNCH_ACTION = "pending_launch_action";
    private static final String KEY_AUTH_TOKEN = "widget_auth_token";

    private WidgetStorage() {}

    private static SharedPreferences getPrefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static String getOrCreateAuthToken(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences prefs = getPrefs(ctx);
            String existing = prefs.getString(KEY_AUTH_TOKEN, null);
            if (existing != null && !existing.isEmpty()) {
                return existing;
            }
            String token = UUID.randomUUID().toString();
            prefs.edit().putString(KEY_AUTH_TOKEN, token).apply();
            return token;
        }
    }

    public static boolean isValidAuthToken(Context ctx, String token) {
        if (token == null || token.isEmpty()) return false;
        synchronized (LOCK) {
            String stored = getPrefs(ctx).getString(KEY_AUTH_TOKEN, null);
            return stored != null && !stored.isEmpty() && stored.equals(token);
        }
    }

    public static void saveSnapshot(Context ctx, String snapshotJson) {
        synchronized (LOCK) {
            getPrefs(ctx).edit().putString(KEY_SNAPSHOT, snapshotJson).apply();
        }
    }

    public static JSONObject getSnapshot(Context ctx) {
        String raw;
        synchronized (LOCK) {
            raw = getPrefs(ctx).getString(KEY_SNAPSHOT, null);
        }
        if (raw == null || raw.isEmpty()) return null;
        try {
            return new JSONObject(raw);
        } catch (JSONException e) {
            return null;
        }
    }

    public static String getTodayDateKey() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    public static String getYesterdayDateKey() {
        Calendar cal = Calendar.getInstance();
        cal.add(Calendar.DAY_OF_MONTH, -1);
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(cal.getTime());
    }

    public static boolean isSnapshotForToday(JSONObject snap) {
        if (snap == null) return false;
        String dateKey = snap.optString("dateKey", "");
        return !dateKey.isEmpty() && dateKey.equals(getTodayDateKey());
    }

    public static boolean isSnapshotFromYesterdayOrToday(JSONObject snap) {
        if (snap == null) return false;
        String dateKey = snap.optString("dateKey", "");
        if (dateKey.isEmpty()) return false;
        return dateKey.equals(getTodayDateKey()) || dateKey.equals(getYesterdayDateKey());
    }

    /** 基于本地日历午夜实时计算倒计时剩余天数，跨零点未开 App 也能准确更新 */
    public static int computeDaysUntil(String targetDateKey, int fallbackDays) {
        if (targetDateKey == null || targetDateKey.trim().isEmpty()) {
            return fallbackDays;
        }
        try {
            SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            sdf.setLenient(false);
            Date targetDate = sdf.parse(targetDateKey.trim());
            if (targetDate == null) return fallbackDays;

            Calendar target = Calendar.getInstance();
            target.setTime(targetDate);
            target.set(Calendar.HOUR_OF_DAY, 0);
            target.set(Calendar.MINUTE, 0);
            target.set(Calendar.SECOND, 0);
            target.set(Calendar.MILLISECOND, 0);

            Calendar today = Calendar.getInstance();
            today.set(Calendar.HOUR_OF_DAY, 0);
            today.set(Calendar.MINUTE, 0);
            today.set(Calendar.SECOND, 0);
            today.set(Calendar.MILLISECOND, 0);

            long diffDays = Math.round((target.getTimeInMillis() - today.getTimeInMillis()) / 86_400_000.0);
            return (int) Math.max(0L, diffDays);
        } catch (ParseException ignored) {
            return fallbackDays;
        }
    }

    public static void toggleTaskAndEnqueue(Context ctx, String taskId) {
        if (taskId == null || taskId.isEmpty()) return;
        synchronized (LOCK) {
            SharedPreferences prefs = getPrefs(ctx);
            String rawSnap = prefs.getString(KEY_SNAPSHOT, null);
            if (rawSnap == null || rawSnap.isEmpty()) return;

            try {
                JSONObject snap = new JSONObject(rawSnap);
                // 跨零点未刷新前禁止篡改昨日任务状态
                if (!isSnapshotForToday(snap)) return;
                JSONArray tasks = snap.optJSONArray("tasks");
                if (tasks == null) return;

                boolean found = false;
                boolean nextCompleted = false;
                int completedCount = 0;

                for (int i = 0; i < tasks.length(); i++) {
                    JSONObject t = tasks.optJSONObject(i);
                    if (t == null) continue;
                    if (taskId.equals(t.optString("id"))) {
                        nextCompleted = !t.optBoolean("completed", false);
                        t.put("completed", nextCompleted);
                        found = true;
                    }
                    if (t.optBoolean("completed", false)) {
                        completedCount++;
                    }
                }

                if (!found) return;
                snap.put("completedTodayTasks", completedCount);

                String rawPending = prefs.getString(KEY_PENDING_TOGGLES, "[]");
                JSONArray pending;
                try {
                    pending = new JSONArray(rawPending);
                } catch (JSONException e) {
                    pending = new JSONArray();
                }

                JSONObject evt = new JSONObject();
                evt.put("taskId", taskId);
                evt.put("completed", nextCompleted);
                evt.put("toggledAt", System.currentTimeMillis());
                pending.put(evt);

                prefs.edit()
                    .putString(KEY_SNAPSHOT, snap.toString())
                    .putString(KEY_PENDING_TOGGLES, pending.toString())
                    .apply();
            } catch (JSONException ignored) {
                // 忽略异常快照
            }
        }
    }

    public static JSONArray consumePendingToggles(Context ctx) {
        String raw;
        synchronized (LOCK) {
            SharedPreferences prefs = getPrefs(ctx);
            raw = prefs.getString(KEY_PENDING_TOGGLES, "[]");
            prefs.edit().remove(KEY_PENDING_TOGGLES).apply();
        }
        try {
            return new JSONArray(raw);
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    public static void saveLaunchAction(Context ctx, String actionType) {
        if (actionType == null || actionType.isEmpty()) return;
        try {
            JSONObject obj = new JSONObject();
            obj.put("type", actionType);
            obj.put("ts", System.currentTimeMillis());
            synchronized (LOCK) {
                getPrefs(ctx).edit().putString(KEY_LAUNCH_ACTION, obj.toString()).apply();
            }
        } catch (JSONException ignored) {
        }
    }

    public static String consumeLaunchAction(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences prefs = getPrefs(ctx);
            String raw = prefs.getString(KEY_LAUNCH_ACTION, null);
            if (raw != null) {
                prefs.edit().remove(KEY_LAUNCH_ACTION).apply();
            }
            return raw;
        }
    }

    public static void refreshAllWidgets(Context ctx) {
        Context appCtx = ctx.getApplicationContext();
        AppWidgetManager manager = AppWidgetManager.getInstance(appCtx);

        ComponentName todoComp = new ComponentName(appCtx, TodoListWidgetProvider.class);
        int[] todoIds = manager.getAppWidgetIds(todoComp);
        if (todoIds != null && todoIds.length > 0) {
            manager.notifyAppWidgetViewDataChanged(todoIds, R.id.widget_task_list);
            Intent intent = new Intent(appCtx, TodoListWidgetProvider.class);
            intent.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
            intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, todoIds);
            appCtx.sendBroadcast(intent);
        }

        ComponentName sumComp = new ComponentName(appCtx, FocusSummaryWidgetProvider.class);
        int[] sumIds = manager.getAppWidgetIds(sumComp);
        if (sumIds != null && sumIds.length > 0) {
            Intent intent = new Intent(appCtx, FocusSummaryWidgetProvider.class);
            intent.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
            intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, sumIds);
            appCtx.sendBroadcast(intent);
        }
    }
}
