package com.qingxueban.app.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.widget.RemoteViews;

import com.qingxueban.app.MainActivity;
import com.qingxueban.app.R;

import org.json.JSONObject;

public class FocusSummaryWidgetProvider extends AppWidgetProvider {

    private static int immutableFlags() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.FLAG_UPDATE_CURRENT;
    }

    private static PendingIntent buildActivityIntent(Context ctx, int reqCode, String action) {
        Intent intent = new Intent(ctx, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (action != null) {
            intent.putExtra(TodoListWidgetProvider.EXTRA_LAUNCH_ACTION, action);
        }
        return PendingIntent.getActivity(ctx, reqCode, intent, immutableFlags());
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int widgetId : appWidgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_focus_summary);
            JSONObject snap = WidgetStorage.getSnapshot(context);

            if (snap != null) {
                boolean isToday = WidgetStorage.isSnapshotForToday(snap);
                String cdTitle = snap.optString("countdownTitle", "");
                int cdDays = WidgetStorage.computeDaysUntil(
                    snap.optString("countdownTargetDate", ""),
                    snap.optInt("countdownDays", -1)
                );
                int focusMin = isToday ? snap.optInt("todayEffectiveMin", 0) : 0;
                int goalMin = Math.max(1, snap.optInt("dailyGoalMin", 30));
                int streak = WidgetStorage.isSnapshotFromYesterdayOrToday(snap)
                    ? snap.optInt("streakDays", 0)
                    : 0;

                if (!cdTitle.isEmpty() && cdDays >= 0) {
                    views.setTextViewText(R.id.summary_cd_title, cdTitle);
                    views.setTextViewText(R.id.summary_cd_days, cdDays + " 天");
                } else {
                    views.setTextViewText(R.id.summary_cd_title, "今日自律");
                    views.setTextViewText(R.id.summary_cd_days, focusMin + " 分");
                }
                views.setTextViewText(
                    R.id.summary_focus_stat,
                    "专注 " + focusMin + "/" + goalMin + "分 · 🔥" + streak + "天"
                );
            } else {
                views.setTextViewText(R.id.summary_cd_title, "轻学伴");
                views.setTextViewText(R.id.summary_cd_days, "-- 天");
                views.setTextViewText(R.id.summary_focus_stat, "点击打开同步数据");
            }

            views.setOnClickPendingIntent(R.id.summary_root, buildActivityIntent(context, 2001, null));
            views.setOnClickPendingIntent(R.id.summary_btn_focus, buildActivityIntent(context, 2003, "start_focus"));
            views.setOnClickPendingIntent(R.id.summary_btn_micro5, buildActivityIntent(context, 2002, "micro5"));
            appWidgetManager.updateAppWidget(widgetId, views);
        }
    }
}
