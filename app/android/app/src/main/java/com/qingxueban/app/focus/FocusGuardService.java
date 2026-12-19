package com.qingxueban.app.focus;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;
import android.widget.Toast;

import com.qingxueban.app.MainActivity;

import java.util.Locale;

/**
 * 轻学伴专注守护前台服务（状态机精简版）。
 * 反冻结三重保险：Chronometer 原生倒计时通知 + PARTIAL_WAKE_LOCK + AlarmManager 精准唤醒。
 */
public class FocusGuardService extends Service implements FocusLockOverlayController.Listener {
    private static final String TAG = "FocusGuardService";
    private static final long REPEAT_ALERT_INTERVAL_MS = 15_000L;
    private static final long OVERLAY_RETRY_INTERVAL_MS = 3_000L;
    private static final int REQ_ALARM_CHECK = 4201;
    private static final int REQ_ALARM_FINISH = 4202;

    private static volatile FocusGuardService sInstance;

    public static boolean isGuardActive() {
        FocusGuardService inst = sInstance;
        return inst != null && inst.isRunning;
    }

    public static String getActiveSessionId() {
        FocusGuardService inst = sInstance;
        return (inst != null && inst.isRunning && inst.config != null) ? inst.config.sessionId : "";
    }

    public static void notifyAppVisibility(boolean foreground) {
        FocusGuardService inst = sInstance;
        if (inst == null || !inst.isRunning) return;
        inst.handler.post(() -> inst.handleVisibilityChange(foreground));
    }

    public static void pauseActive() {
        FocusGuardService inst = sInstance;
        if (inst == null || !inst.isRunning) return;
        inst.handler.post(inst::handlePause);
    }

    public static void resumeActive(long newEndAtMs) {
        FocusGuardService inst = sInstance;
        if (inst == null || !inst.isRunning) return;
        inst.handler.post(() -> inst.handleResume(newEndAtMs));
    }

    public static void stopActive() {
        FocusGuardService inst = sInstance;
        if (inst == null) return;
        inst.handler.post(inst::stopGuardCleanly);
    }

    public static boolean triggerImmediateCheckFromAlarm(String action) {
        FocusGuardService inst = sInstance;
        if (inst == null || !inst.isRunning) return false;
        inst.handler.post(() -> {
            if (FocusGuardConfig.ACTION_ALARM_FINISH.equals(action)) {
                inst.handleFinishIfDue();
            } else {
                inst.safeOnTick();
            }
        });
        return true;
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private FocusNotificationManager notifManager;
    private FocusLockOverlayController overlayController;
    private PowerManager.WakeLock wakeLock;

    private FocusGuardConfig config;
    private boolean isRunning = false;
    private boolean inForeground = true;
    private long leftElapsedAtMs = 0L;
    private long backgroundedAtWallMs = 0L;
    private String lastExternalPkg = "";
    private boolean inAllowedApp = false;
    private boolean alertedThisLeave = false;
    private long lastAlertElapsedMs = 0L;
    private long lastOverlayTryElapsedMs = 0L;

    private final Runnable tickRunnable = new Runnable() {
        @Override
        public void run() {
            if (!isRunning) return;
            try {
                safeOnTick();
            } finally {
                if (isRunning) handler.postDelayed(this, 1000L);
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        sInstance = this;
        notifManager = new FocusNotificationManager(this);
        overlayController = new FocusLockOverlayController(this, this);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getAction() == null) {
            FocusGuardConfig saved = FocusGuardConfig.loadActiveState(this);
            if (saved != null) {
                activateConfig(saved, false);
            } else {
                FocusGuardConfig dummy = new FocusGuardConfig();
                startAsForeground(notifManager.buildOngoingNotification(dummy, "正在同步专注状态"));
                stopGuardCleanly();
            }
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (FocusGuardConfig.ACTION_START.equals(action)) {
            activateConfig(FocusGuardConfig.fromStartIntent(intent), true);
        } else if (FocusGuardConfig.ACTION_ALARM_CHECK.equals(action) || FocusGuardConfig.ACTION_ALARM_FINISH.equals(action)) {
            if (!isRunning) {
                FocusGuardConfig saved = FocusGuardConfig.loadActiveState(this);
                if (saved == null) {
                    startAsForeground(notifManager.buildOngoingNotification(new FocusGuardConfig(), "守护已结束"));
                    stopGuardCleanly();
                    return START_NOT_STICKY;
                }
                activateConfig(saved, false);
            }
            if (FocusGuardConfig.ACTION_ALARM_FINISH.equals(action)) handleFinishIfDue();
            else safeOnTick();
        } else if (FocusGuardConfig.ACTION_PAUSE.equals(action)) {
            handlePause();
        } else if (FocusGuardConfig.ACTION_RESUME.equals(action)) {
            handleResume(intent.getLongExtra(FocusGuardConfig.EXTRA_END_AT_MS, config != null ? config.endAtMs : 0L));
        } else if (FocusGuardConfig.ACTION_STOP.equals(action)) {
            stopGuardCleanly();
        }
        return START_STICKY;
    }

    private void activateConfig(FocusGuardConfig next, boolean freshStart) {
        this.config = next;
        this.isRunning = true;
        this.leftElapsedAtMs = 0L;
        this.backgroundedAtWallMs = 0L;
        this.lastExternalPkg = "";
        this.inAllowedApp = false;
        this.alertedThisLeave = false;
        this.lastAlertElapsedMs = 0L;
        this.lastOverlayTryElapsedMs = 0L;

        // 绝不硬编码 inForeground = true，彻底修复快速切后台竞态
        this.inForeground = MainActivity.isAppInForeground();
        if (freshStart) {
            config.saveActiveState(this);
        }

        notifManager.resetOngoingCache();
        startAsForeground(notifManager.buildOngoingNotification(config, buildStatusText(false)));
        scheduleFinishAlarmIfNeeded();

        if (!inForeground && !config.isPaused && FocusGuardSystemHelper.isScreenInteractive(this)) {
            beginBackgroundGraceTimer();
        }

        handler.removeCallbacks(tickRunnable);
        handler.postDelayed(tickRunnable, 1000L);
    }

    private void handleVisibilityChange(boolean foreground) {
        if (!isRunning || config == null) return;
        this.inForeground = foreground;
        if (foreground) {
            cancelCheckAlarm();
            releaseWakeLock();
            if (leftElapsedAtMs > 0L && alertedThisLeave) {
                config.distractionTotalMs += Math.max(0L, SystemClock.elapsedRealtime() - leftElapsedAtMs);
                config.persistStats(this);
            }
            resetLeaveState();
            inAllowedApp = false;
            lastExternalPkg = "";
            overlayController.hide();
            notifManager.cancelAlert();
            notifManager.updateOngoingIfChanged(config, buildStatusText(false));
        } else if (!config.isPaused && FocusGuardSystemHelper.isScreenInteractive(this)) {
            beginBackgroundGraceTimer();
        }
    }

    private void beginBackgroundGraceTimer() {
        leftElapsedAtMs = SystemClock.elapsedRealtime();
        backgroundedAtWallMs = System.currentTimeMillis();
        lastExternalPkg = "";
        inAllowedApp = false;
        alertedThisLeave = false;
        lastAlertElapsedMs = 0L;
        lastOverlayTryElapsedMs = 0L;
        acquireWakeLock();
        scheduleCheckAlarm(Math.max(5, config.leaveGraceSec) * 1000L + 150L);
    }

    private void handlePause() {
        if (!isRunning || config == null) return;
        config.isPaused = true;
        config.saveActiveState(this);
        resetLeaveState();
        cancelCheckAlarm();
        cancelFinishAlarm();
        releaseWakeLock();
        overlayController.hide();
        notifManager.cancelAlert();
        notifManager.updateOngoingIfChanged(config, "已暂停 · " + config.taskTitle);
    }

    private void handleResume(long newEndAtMs) {
        if (!isRunning || config == null) return;
        config.isPaused = false;
        if (newEndAtMs > 0L) config.endAtMs = newEndAtMs;
        config.saveActiveState(this);
        scheduleFinishAlarmIfNeeded();
        notifManager.updateOngoingIfChanged(config, buildStatusText(false));
        if (!inForeground && FocusGuardSystemHelper.isScreenInteractive(this)) {
            beginBackgroundGraceTimer();
        }
    }

    private void handleFinishIfDue() {
        if (!isRunning || config == null || config.isPaused || config.endAtMs <= 0L) return;
        if (System.currentTimeMillis() >= config.endAtMs) {
            overlayController.hide();
            notifManager.cancelAlert();
            notifManager.sendCompletionNotification(config);
            stopGuardCleanly();
        }
    }

    private void safeOnTick() {
        try {
            onTick();
        } catch (Throwable t) {
            Log.e(TAG, "守护定时检查异常（已捕获避免循环中断）", t);
        }
    }

    private void onTick() {
        if (!isRunning || config == null) return;
        long nowWall = System.currentTimeMillis();
        long nowElapsed = SystemClock.elapsedRealtime();

        if (!config.isPaused && config.endAtMs > 0L && nowWall >= config.endAtMs) {
            handleFinishIfDue();
            return;
        }
        if (overlayController.isShowing()) {
            overlayController.updateCountdown(formatRemaining(nowWall));
        }
        if (config.isPaused || inForeground || (!config.strictMode && !config.forceLock)) {
            return;
        }

        if (!FocusGuardSystemHelper.isScreenInteractive(this)) {
            resetLeaveState();
            releaseWakeLock();
            cancelCheckAlarm();
            return;
        }
        if (FocusGuardSystemHelper.isPhoneCallActive(this)) {
            overlayController.hide();
            notifManager.cancelAlert();
            resetLeaveState();
            return;
        }

        if (handleAllowedAppsWhitelist(nowWall, nowElapsed)) {
            return;
        }

        if (leftElapsedAtMs == 0L) {
            beginBackgroundGraceTimer();
            return;
        }

        long elapsedLeaveMs = nowElapsed - leftElapsedAtMs;
        long graceMs = Math.max(5, config.leaveGraceSec) * 1000L;
        if (elapsedLeaveMs < graceMs) {
            return;
        }

        // 先强锁遮罩、后发通知（独立异常隔离，绝不因通知失败阻断锁屏）
        if (!alertedThisLeave) {
            alertedThisLeave = true;
            lastAlertElapsedMs = nowElapsed;
            lastOverlayTryElapsedMs = nowElapsed;
            config.distractionCount += 1;
            config.persistStats(this);

            if (config.forceLock && FocusGuardSystemHelper.hasOverlayPermission(this)) {
                overlayController.show(config, formatRemaining(nowWall));
            }
            notifManager.sendDistractionAlert(config, elapsedLeaveMs / 1000L, true);
        } else {
            if (config.forceLock && FocusGuardSystemHelper.hasOverlayPermission(this)
                && !overlayController.isShowing()
                && nowElapsed - lastOverlayTryElapsedMs >= OVERLAY_RETRY_INTERVAL_MS) {
                lastOverlayTryElapsedMs = nowElapsed;
                overlayController.show(config, formatRemaining(nowWall));
            }
            if (!config.forceLock && nowElapsed - lastAlertElapsedMs >= REPEAT_ALERT_INTERVAL_MS) {
                lastAlertElapsedMs = nowElapsed;
                notifManager.sendDistractionAlert(config, elapsedLeaveMs / 1000L, false);
            }
        }
    }

    private boolean handleAllowedAppsWhitelist(long nowWall, long nowElapsed) {
        if (config.allowedPackages.isEmpty() || !FocusGuardSystemHelper.hasUsageStatsPermission(this)) {
            return false;
        }
        String externalPkg = FocusGuardSystemHelper.detectExternalForegroundPackage(
            this,
            backgroundedAtWallMs,
            nowWall,
            lastExternalPkg
        );
        lastExternalPkg = externalPkg;

        if (!externalPkg.isEmpty() && config.allowedPackages.contains(externalPkg)) {
            inAllowedApp = true;
            resetLeaveState();
            cancelCheckAlarm();
            overlayController.hide();
            notifManager.cancelAlert();
            notifManager.updateOngoingIfChanged(config, buildStatusText(true));
            return true;
        }

        if (inAllowedApp) {
            inAllowedApp = false;
            leftElapsedAtMs = nowElapsed;
            backgroundedAtWallMs = nowWall;
            alertedThisLeave = false;
            lastAlertElapsedMs = 0L;
            notifManager.updateOngoingIfChanged(config, buildStatusText(false));
            scheduleCheckAlarm(Math.max(5, config.leaveGraceSec) * 1000L + 150L);
            return true;
        }
        return false;
    }

    private void resetLeaveState() {
        leftElapsedAtMs = 0L;
        alertedThisLeave = false;
        lastAlertElapsedMs = 0L;
        lastOverlayTryElapsedMs = 0L;
    }

    private String buildStatusText(boolean allowMode) {
        if (config == null) return "专注进行中";
        if (config.isPaused) return "已暂停 · " + config.taskTitle;
        if (allowMode) return "白名单应用放行中 · " + config.taskTitle;
        return "专注中 · " + config.taskTitle;
    }

    private String formatRemaining(long nowMs) {
        if (config == null || config.endAtMs <= 0L) return "专注进行中";
        long sec = Math.max(0L, (config.endAtMs - nowMs + 999L) / 1000L);
        long h = sec / 3600L;
        long m = (sec % 3600L) / 60L;
        long s = sec % 60L;
        return h > 0
            ? String.format(Locale.US, "%02d:%02d:%02d", h, m, s)
            : String.format(Locale.US, "%02d:%02d", m, s);
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "qingxueban:focus_guard");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                long remainMs = (config != null && config.endAtMs > 0L)
                    ? Math.max(0L, config.endAtMs - System.currentTimeMillis())
                    : 15 * 60_000L;
                long timeoutMs = Math.min(Math.max(remainMs + 60_000L, 120_000L), 60 * 60_000L);
                wakeLock.acquire(timeoutMs);
            }
        } catch (Throwable t) {
            Log.w(TAG, "获取 WakeLock 失败", t);
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Throwable t) {
            Log.w(TAG, "释放 WakeLock 异常", t);
        }
    }

    private void scheduleCheckAlarm(long delayMs) {
        scheduleElapsedAlarm(REQ_ALARM_CHECK, FocusGuardConfig.ACTION_ALARM_CHECK, delayMs);
    }

    private void cancelCheckAlarm() {
        cancelAlarm(REQ_ALARM_CHECK, FocusGuardConfig.ACTION_ALARM_CHECK);
    }

    private void scheduleFinishAlarmIfNeeded() {
        if (config == null || config.isPaused || config.endAtMs <= 0L) {
            cancelFinishAlarm();
            return;
        }
        long delayMs = Math.max(1_000L, config.endAtMs - System.currentTimeMillis() + 200L);
        scheduleElapsedAlarm(REQ_ALARM_FINISH, FocusGuardConfig.ACTION_ALARM_FINISH, delayMs);
    }

    private void cancelFinishAlarm() {
        cancelAlarm(REQ_ALARM_FINISH, FocusGuardConfig.ACTION_ALARM_FINISH);
    }

    private void scheduleElapsedAlarm(int requestCode, String action, long delayMs) {
        try {
            AlarmManager am = (AlarmManager) getSystemService(ALARM_SERVICE);
            if (am == null) return;
            Intent intent = new Intent(this, FocusGuardAlarmReceiver.class);
            intent.setAction(action);
            PendingIntent pi = PendingIntent.getBroadcast(this, requestCode, intent, immutableFlags());
            long triggerAt = SystemClock.elapsedRealtime() + Math.max(1_000L, delayMs);
            boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
            if (canExact) {
                am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            } else {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            }
        } catch (Throwable t) {
            Log.w(TAG, "调度唤醒闹钟失败: " + action, t);
        }
    }

    private void cancelAlarm(int requestCode, String action) {
        try {
            AlarmManager am = (AlarmManager) getSystemService(ALARM_SERVICE);
            if (am == null) return;
            Intent intent = new Intent(this, FocusGuardAlarmReceiver.class);
            intent.setAction(action);
            PendingIntent pi = PendingIntent.getBroadcast(this, requestCode, intent, immutableFlags());
            am.cancel(pi);
        } catch (Throwable ignored) {
        }
    }

    private void startAsForeground(Notification notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                FocusNotificationManager.NOTIF_ID_ONGOING,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            );
        } else {
            startForeground(FocusNotificationManager.NOTIF_ID_ONGOING, notification);
        }
    }

    private void stopGuardCleanly() {
        isRunning = false;
        handler.removeCallbacks(tickRunnable);
        cancelCheckAlarm();
        cancelFinishAlarm();
        releaseWakeLock();
        FocusGuardConfig.clearActiveState(this);
        overlayController.hide();
        notifManager.cancelAlert();
        stopForeground(true);
        stopSelf();
    }

    private int immutableFlags() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_UPDATE_CURRENT;
    }

    @Override
    public void onReturnToApp() {
        overlayController.hide();
        Intent intent = new Intent(this, MainActivity.class);
        intent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
        );
        startActivity(intent);
    }

    @Override
    public void onUnlockedByPin() {
        if (config != null) {
            config.unlockedEarlyByPin = true;
            config.persistStats(this);
        }
        onReturnToApp();
        stopGuardCleanly();
    }

    @Override
    public void onLaunchAllowedApp(String packageName) {
        if (!FocusGuardSystemHelper.hasUsageStatsPermission(this)) {
            Toast.makeText(
                this,
                "请先返回轻学伴授予「使用情况访问权限」以安全放行允许应用",
                Toast.LENGTH_LONG
            ).show();
            return;
        }
        try {
            Intent launch = getPackageManager().getLaunchIntentForPackage(packageName);
            if (launch == null) {
                Toast.makeText(this, "未找到该应用的启动入口", Toast.LENGTH_SHORT).show();
                return;
            }
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            lastExternalPkg = packageName;
            backgroundedAtWallMs = System.currentTimeMillis();
            inAllowedApp = true;
            resetLeaveState();
            cancelCheckAlarm();
            overlayController.hide();
            notifManager.cancelAlert();
            notifManager.updateOngoingIfChanged(config, buildStatusText(true));
            startActivity(launch);
        } catch (Throwable ignored) {
            Toast.makeText(this, "暂时无法打开该应用", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        isRunning = false;
        if (sInstance == this) sInstance = null;
        handler.removeCallbacks(tickRunnable);
        cancelCheckAlarm();
        cancelFinishAlarm();
        releaseWakeLock();
        overlayController.hide();
    }
}
