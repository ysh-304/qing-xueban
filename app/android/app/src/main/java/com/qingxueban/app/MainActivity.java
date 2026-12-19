package com.qingxueban.app;

import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;
import com.qingxueban.app.focus.FocusGuardPlugin;
import com.qingxueban.app.focus.FocusGuardService;
import com.qingxueban.app.widget.TodoListWidgetProvider;
import com.qingxueban.app.widget.WidgetBridgePlugin;
import com.qingxueban.app.widget.WidgetStorage;

public class MainActivity extends BridgeActivity {
    private static volatile boolean sAppInForeground = false;
    private static volatile long sLastForegroundedWallMs = 0L;

    public static boolean isAppInForeground() {
        return sAppInForeground;
    }

    public static long getLastForegroundedWallMs() {
        return sLastForegroundedWallMs;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(WidgetBridgePlugin.class);
        registerPlugin(ApkUpdaterPlugin.class);
        registerPlugin(FocusGuardPlugin.class);
        super.onCreate(savedInstanceState);
        handleWidgetLaunchIntent(getIntent());
    }

    @Override
    public void onResume() {
        super.onResume();
        long now = System.currentTimeMillis();
        sAppInForeground = true;
        sLastForegroundedWallMs = now;
        FocusGuardService.notifyAppVisibility(true, now);
    }

    @Override
    public void onPause() {
        super.onPause();
        long now = System.currentTimeMillis();
        sAppInForeground = false;
        FocusGuardService.notifyAppVisibility(false, now);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleWidgetLaunchIntent(intent);
    }

    private void handleWidgetLaunchIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getStringExtra(TodoListWidgetProvider.EXTRA_LAUNCH_ACTION);
        if (action != null && !action.isEmpty()) {
            WidgetStorage.saveLaunchAction(this, action);
            intent.removeExtra(TodoListWidgetProvider.EXTRA_LAUNCH_ACTION);
        }
    }
}
