package com.qingxueban.app.focus;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

import androidx.core.content.ContextCompat;

/** 系统开机后自动恢复未结束且未暂停的严格专注守护 */
public class FocusBootReceiver extends BroadcastReceiver {
    private static final String TAG = "FocusBootReceiver";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) {
            return;
        }
        FocusGuardConfig saved = FocusGuardConfig.loadActiveState(context);
        if (saved == null || saved.isPaused) return;
        if (saved.endAtMs > 0L && System.currentTimeMillis() >= saved.endAtMs) {
            FocusGuardConfig.clearActiveState(context);
            return;
        }
        try {
            Intent svc = new Intent(context, FocusGuardService.class);
            svc.setAction(FocusGuardConfig.ACTION_ALARM_CHECK);
            ContextCompat.startForegroundService(context, svc);
        } catch (Throwable t) {
            Log.e(TAG, "开机恢复专注守护服务失败", t);
        }
    }
}
