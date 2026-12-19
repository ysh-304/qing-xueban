package com.qingxueban.app.focus;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

import androidx.core.content.ContextCompat;

/** 接收 AlarmManager 精准唤醒广播，防止国产 ROM 冻结后台导致锁机失效 */
public class FocusGuardAlarmReceiver extends BroadcastReceiver {
    private static final String TAG = "FocusGuardAlarm";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();
        if (FocusGuardService.triggerImmediateCheckFromAlarm(action)) {
            return;
        }
        FocusGuardConfig saved = FocusGuardConfig.loadActiveState(context);
        if (saved == null || saved.isPaused) return;
        try {
            Intent svc = new Intent(context, FocusGuardService.class);
            svc.setAction(action);
            ContextCompat.startForegroundService(context, svc);
        } catch (Throwable t) {
            Log.e(TAG, "闹钟唤醒守护服务失败", t);
        }
    }
}
