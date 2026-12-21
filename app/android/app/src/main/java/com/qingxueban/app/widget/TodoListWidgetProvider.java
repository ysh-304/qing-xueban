package com.qingxueban.app.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.widget.RemoteViews;

import com.qingxueban.app.MainActivity;
import com.qingxueban.app.R;

import org.json.JSONArray;
import org.json.JSONObject;

public class TodoListWidgetProvider extends AppWidgetProvider {
    public static final String ACTION_TOGGLE_TASK = "com.qingxueban.app.widget.ACTION_TOGGLE_TASK";
    public static final String ACTION_MANUAL_REFRESH = "com.qingxueban.app.widget.ACTION_MANUAL_REFRESH";
    public static final String EXTRA_TASK_ID = "qxb_task_id";
    public static final String EXTRA_LAUNCH_ACTION = "qxb_action";
    public static final String EXTRA_WIDGET_TOKEN = "qxb_widget_token";

    private static int immutableFlags() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.FLAG_UPDATE_CURRENT;
    }

    private static int mutableFlags() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE;
        }
        return PendingIntent.FLAG_UPDATE_CURRENT;
    }

    private static PendingIntent buildActivityIntent(Context ctx, int reqCode, String action) {
        Intent intent = new Intent(ctx, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (action != null) {
            intent.putExtra(EXTRA_LAUNCH_ACTION, action);
        }
        return PendingIntent.getActivity(ctx, reqCode, intent, immutableFlags());
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_TOGGLE_TASK.equals(action)) {
            if (!WidgetStorage.isValidAuthToken(context, intent.getStringExtra(EXTRA_WIDGET_TOKEN))) {
                return;
            }
            String taskId = intent.getStringExtra(EXTRA_TASK_ID);
            if (taskId != null && !taskId.isEmpty()) {
                WidgetStorage.toggleTaskAndEnqueue(context, taskId);
                WidgetStorage.refreshAllWidgets(context);
            }
        } else if (ACTION_MANUAL_REFRESH.equals(action)) {
            if (!WidgetStorage.isValidAuthToken(context, intent.getStringExtra(EXTRA_WIDGET_TOKEN))) {
                return;
            }
            WidgetStorage.refreshAllWidgets(context);
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        if (appWidgetIds != null && appWidgetIds.length > 0) {
            appWidgetManager.notifyAppWidgetViewDataChanged(appWidgetIds, R.id.widget_task_list);
        }
        for (int widgetId : appWidgetIds) {
            updateWidget(context, appWidgetManager, widgetId);
        }
    }

    private void updateWidget(Context ctx, AppWidgetManager manager, int widgetId) {
        RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.widget_todo_list);
        JSONObject snap = WidgetStorage.getSnapshot(ctx);

        boolean isDark = snap != null && snap.optBoolean("isDark", false);
        views.setInt(
            R.id.widget_todo_root,
            "setBackgroundResource",
            isDark ? R.drawable.widget_bg_dark : R.drawable.widget_bg_light
        );

        if (snap != null) {
            boolean isToday = WidgetStorage.isSnapshotForToday(snap);
            int done = isToday ? snap.optInt("completedTodayTasks", 0) : 0;
            int total = isToday ? snap.optInt("totalTodayTasks", 0) : 0;
            int focusMin = isToday ? snap.optInt("todayEffectiveMin", 0) : 0;
            String cdTitle = snap.optString("countdownTitle", "");
            int cdDays = WidgetStorage.computeDaysUntil(
                snap.optString("countdownTargetDate", ""),
                snap.optInt("countdownDays", -1)
            );

            String sub;
            if (!cdTitle.isEmpty() && cdDays >= 0) {
                sub = cdTitle + " " + cdDays + "天 · " + (isToday ? "已专注 " + focusMin + "分" : "新的一天已开启");
            } else if (!isToday) {
                sub = "新的一天 · 点击同步今日计划";
            } else {
                sub = "已完成 " + done + "/" + total + " · 今日专注 " + focusMin + "分";
            }
            views.setTextViewText(R.id.widget_todo_subtitle, sub);
            JSONArray arr = isToday ? snap.optJSONArray("tasks") : null;
            boolean empty = arr == null || arr.length() == 0;
            String emptyText = !isToday
                ? "新的一天开始了，点击打开同步或添加今日计划"
                : (empty ? "今天还没有待办，点右上角 + 快速添加" : "");
            views.setTextViewText(R.id.widget_todo_empty, emptyText);
        } else {
            views.setTextViewText(R.id.widget_todo_subtitle, "打开轻学伴即可同步今日待办");
            views.setTextViewText(R.id.widget_todo_empty, "点击此处打开轻学伴");
        }

        // 顶部标题与空状态直达 App
        PendingIntent openAppPi = buildActivityIntent(ctx, 1001, null);
        views.setOnClickPendingIntent(R.id.widget_header_title_area, openAppPi);
        views.setOnClickPendingIntent(R.id.widget_todo_empty, openAppPi);

        // 快捷操作按钮：5分起步 / + 加待办 / 刷新
        views.setOnClickPendingIntent(R.id.widget_btn_micro5, buildActivityIntent(ctx, 1002, "micro5"));
        views.setOnClickPendingIntent(R.id.widget_btn_add, buildActivityIntent(ctx, 1003, "new_task"));

        String authToken = WidgetStorage.getOrCreateAuthToken(ctx);
        Intent refreshIntent = new Intent(ctx, TodoListWidgetProvider.class);
        refreshIntent.setAction(ACTION_MANUAL_REFRESH);
        refreshIntent.putExtra(EXTRA_WIDGET_TOKEN, authToken);
        views.setOnClickPendingIntent(
            R.id.widget_btn_refresh,
            PendingIntent.getBroadcast(ctx, 1004, refreshIntent, immutableFlags())
        );

        // 绑定 ListView 数据源
        Intent svcIntent = new Intent(ctx, TodoWidgetService.class);
        svcIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        svcIntent.setData(Uri.parse(svcIntent.toUri(Intent.URI_INTENT_SCHEME)));
        views.setRemoteAdapter(R.id.widget_task_list, svcIntent);
        views.setEmptyView(R.id.widget_task_list, R.id.widget_todo_empty);

        // 绑定列表点击模板：点击待办行直接原地打勾完成（按 widgetId 隔离 requestCode）
        Intent toggleTemplate = new Intent(ctx, TodoListWidgetProvider.class);
        toggleTemplate.setAction(ACTION_TOGGLE_TASK);
        toggleTemplate.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        toggleTemplate.putExtra(EXTRA_WIDGET_TOKEN, authToken);
        PendingIntent togglePi = PendingIntent.getBroadcast(ctx, 1005 + widgetId, toggleTemplate, mutableFlags());
        views.setPendingIntentTemplate(R.id.widget_task_list, togglePi);

        manager.updateAppWidget(widgetId, views);
    }

    public static void forceUpdate(Context ctx) {
        AppWidgetManager manager = AppWidgetManager.getInstance(ctx);
        int[] ids = manager.getAppWidgetIds(new ComponentName(ctx, TodoListWidgetProvider.class));
        if (ids != null && ids.length > 0) {
            new TodoListWidgetProvider().onUpdate(ctx, manager, ids);
        }
    }
}
