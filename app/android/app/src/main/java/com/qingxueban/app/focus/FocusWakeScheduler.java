package com.qingxueban.app.focus;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

import androidx.core.content.ContextCompat;

import com.qingxueban.app.MainActivity;

/** 集中管理 WakeLock、setAlarmClock 硬件防冻结闹钟与亮屏唤醒广播 */
public class FocusWakeScheduler {
    private static final String TAG = "FocusWakeScheduler";
    private static final int REQ_ALARM_CHECK = 4201;
    private static final int REQ_ALARM_FINISH = 4202;
    private static final int REQ_ALARM_SHOW = 4209;

    private final Context ctx;
    private PowerManager.WakeLock wakeLock;
    private long nextCheckAlarmElapsedMs = 0L;
    private BroadcastReceiver screenReceiver;
    private boolean screenReceiverRegistered = false;

    public FocusWakeScheduler(Context ctx) {
        this.ctx = ctx;
    }

    public void registerScreenListener(Runnable onScreenWake) {
        if (screenReceiverRegistered) return;
        screenReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                onScreenWake.run();
            }
        };
        try {
            IntentFilter filter = new IntentFilter();
            filter.addAction(Intent.ACTION_SCREEN_ON);
            filter.addAction(Intent.ACTION_USER_PRESENT);
            ContextCompat.registerReceiver(ctx, screenReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
            screenReceiverRegistered = true;
        } catch (Throwable t) {
            Log.w(TAG, "注册亮屏唤醒监听失败", t);
        }
    }

    public void unregisterScreenListener() {
        if (!screenReceiverRegistered || screenReceiver == null) return;
        try {
            ctx.unregisterReceiver(screenReceiver);
        } catch (Throwable ignored) {
        }
        screenReceiverRegistered = false;
        screenReceiver = null;
    }

    public void acquireWakeLock(long endAtMs) {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "qingxueban:focus_guard");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                long remainMs = endAtMs > 0L ? Math.max(0L, endAtMs - System.currentTimeMillis()) : 15 * 60_000L;
                long timeoutMs = Math.min(Math.max(remainMs + 60_000L, 120_000L), 60 * 60_000L);
                wakeLock.acquire(timeoutMs);
            }
        } catch (Throwable t) {
            Log.w(TAG, "获取 WakeLock 失败", t);
        }
    }

    public void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Throwable t) {
            Log.w(TAG, "释放 WakeLock 异常", t);
        }
    }

    public void onCheckAlarmFired() {
        nextCheckAlarmElapsedMs = 0L;
    }

    public void resetTracking() {
        nextCheckAlarmElapsedMs = 0L;
    }

    public void scheduleCheckAlarm(long delayMs) {
        long safeDelay = Math.max(500L, delayMs);
        nextCheckAlarmElapsedMs = SystemClock.elapsedRealtime() + safeDelay;
        try {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
            if (canExact && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                PendingIntent opPi = buildServicePi(REQ_ALARM_CHECK, FocusGuardConfig.ACTION_ALARM_CHECK);
                Intent showIntent = new Intent(ctx, MainActivity.class);
                showIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                PendingIntent showPi = PendingIntent.getActivity(ctx, REQ_ALARM_SHOW, showIntent, immutableFlags());
                long triggerWallMs = System.currentTimeMillis() + safeDelay;
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(triggerWallMs, showPi), opPi);
            } else {
                // Android 12+ 无精确闹钟权限时改走 BroadcastReceiver，避免后台 getForegroundService 抛异常崩溃
                PendingIntent opPi = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                    ? buildBroadcastPi(REQ_ALARM_CHECK, FocusGuardConfig.ACTION_ALARM_CHECK)
                    : buildServicePi(REQ_ALARM_CHECK, FocusGuardConfig.ACTION_ALARM_CHECK);
                am.setAndAllowWhileIdle(
                    AlarmManager.ELAPSED_REALTIME_WAKEUP,
                    SystemClock.elapsedRealtime() + safeDelay,
                    opPi
                );
            }
        } catch (Throwable t) {
            Log.w(TAG, "调度硬件唤醒闹钟失败", t);
        }
    }

    public void ensurePollAlarm(long nowElapsed, long intervalMs) {
        if (nextCheckAlarmElapsedMs <= nowElapsed + 350L
            || nextCheckAlarmElapsedMs > nowElapsed + intervalMs + 1_500L) {
            scheduleCheckAlarm(intervalMs);
        }
    }

    public void cancelCheckAlarm() {
        nextCheckAlarmElapsedMs = 0L;
        cancelServiceAlarm(REQ_ALARM_CHECK, FocusGuardConfig.ACTION_ALARM_CHECK);
        cancelLegacyBroadcastAlarm(REQ_ALARM_CHECK, FocusGuardConfig.ACTION_ALARM_CHECK);
    }

    public void scheduleFinishAlarm(long endAtMs, boolean isPaused) {
        if (isPaused || endAtMs <= 0L) {
            cancelFinishAlarm();
            return;
        }
        try {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            long triggerWallMs = Math.max(System.currentTimeMillis() + 1_000L, endAtMs + 200L);
            boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
            if (canExact && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                PendingIntent pi = buildServicePi(REQ_ALARM_FINISH, FocusGuardConfig.ACTION_ALARM_FINISH);
                Intent showIntent = new Intent(ctx, MainActivity.class);
                showIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                PendingIntent showPi = PendingIntent.getActivity(ctx, REQ_ALARM_SHOW, showIntent, immutableFlags());
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(triggerWallMs, showPi), pi);
            } else {
                PendingIntent pi = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                    ? buildBroadcastPi(REQ_ALARM_FINISH, FocusGuardConfig.ACTION_ALARM_FINISH)
                    : buildServicePi(REQ_ALARM_FINISH, FocusGuardConfig.ACTION_ALARM_FINISH);
                long delayMs = Math.max(1_000L, triggerWallMs - System.currentTimeMillis());
                am.setAndAllowWhileIdle(
                    AlarmManager.ELAPSED_REALTIME_WAKEUP,
                    SystemClock.elapsedRealtime() + delayMs,
                    pi
                );
            }
        } catch (Throwable t) {
            Log.w(TAG, "调度结束唤醒闹钟失败", t);
        }
    }

    public void cancelFinishAlarm() {
        cancelServiceAlarm(REQ_ALARM_FINISH, FocusGuardConfig.ACTION_ALARM_FINISH);
        cancelLegacyBroadcastAlarm(REQ_ALARM_FINISH, FocusGuardConfig.ACTION_ALARM_FINISH);
    }

    private PendingIntent buildServicePi(int requestCode, String action) {
        Intent intent = new Intent(ctx, FocusGuardService.class);
        intent.setAction(action);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return PendingIntent.getForegroundService(ctx, requestCode, intent, immutableFlags());
        }
        return PendingIntent.getService(ctx, requestCode, intent, immutableFlags());
    }

    private PendingIntent buildBroadcastPi(int requestCode, String action) {
        Intent intent = new Intent(ctx, FocusGuardAlarmReceiver.class);
        intent.setAction(action);
        return PendingIntent.getBroadcast(ctx, requestCode, intent, immutableFlags());
    }

    private void cancelServiceAlarm(int requestCode, String action) {
        try {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            if (am != null) am.cancel(buildServicePi(requestCode, action));
        } catch (Throwable ignored) {
        }
    }

    private void cancelLegacyBroadcastAlarm(int requestCode, String action) {
        try {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent intent = new Intent(ctx, FocusGuardAlarmReceiver.class);
            intent.setAction(action);
            am.cancel(PendingIntent.getBroadcast(ctx, requestCode, intent, immutableFlags()));
        } catch (Throwable ignored) {
        }
    }

    private int immutableFlags() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_UPDATE_CURRENT;
    }
}
