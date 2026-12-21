package com.qingxueban.app.focus;

import android.app.Notification;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.widget.Toast;

import com.qingxueban.app.MainActivity;

import java.util.Locale;

/**
 * 轻学伴专注守护前台服务（精简状态机版）。
 * 唤醒调度委托 FocusWakeScheduler，白名单双引擎识别委托 FocusWhitelistTracker。
 */
public class FocusGuardService extends Service implements FocusLockOverlayController.Listener {
    private static final String TAG = "FocusGuardService";
    private static final long REPEAT_ALERT_INTERVAL_MS = 15_000L;
    private static final long OVERLAY_RETRY_INTERVAL_MS = 3_000L;
    private static final long WHITELIST_ALARM_USAGE_MS = 3_000L;
    private static final long WHITELIST_ALARM_A11Y_MS = 15_000L;
    private static final long FAST_POLL_INTERVAL_MS = 400L;
    private static final long NORMAL_POLL_INTERVAL_MS = 1_000L;

    private static volatile FocusGuardService sInstance;

    public static boolean isGuardActive() {
        FocusGuardService inst = sInstance;
        return inst != null && inst.isRunning;
    }

    public static String getActiveSessionId() {
        FocusGuardService inst = sInstance;
        return (inst != null && inst.isRunning && inst.config != null) ? inst.config.sessionId : "";
    }

    public static long getActiveRemainingMs() {
        FocusGuardService inst = sInstance;
        if (inst == null || !inst.isRunning || inst.config == null || inst.config.endAtMs <= 0L) {
            return -1L;
        }
        if (inst.config.isPaused && inst.config.remainingDurationMs > 0L) {
            return inst.config.remainingDurationMs;
        }
        return inst.config.getRemainingMs(System.currentTimeMillis(), SystemClock.elapsedRealtime());
    }

    public static void notifyAppVisibility(boolean foreground) {
        notifyAppVisibility(foreground, System.currentTimeMillis());
    }

    public static void notifyAppVisibility(boolean foreground, long eventWallMs) {
        FocusGuardService inst = sInstance;
        if (inst == null || !inst.isRunning) return;
        if (Looper.myLooper() == Looper.getMainLooper()) {
            inst.handleVisibilityChange(foreground, eventWallMs);
        } else {
            inst.handler.post(() -> inst.handleVisibilityChange(foreground, eventWallMs));
        }
    }

    public static void prepareLaunchAllowedApp(String packageName) {
        FocusGuardService inst = sInstance;
        if (inst == null || !inst.isRunning || inst.config == null) return;
        inst.whitelistTracker.preparePending(inst.config, packageName);
    }

    public static void clearPendingAllowedApp() {
        FocusGuardService inst = sInstance;
        if (inst != null) inst.whitelistTracker.clearPending();
    }

    public static void pauseActive() {
        FocusGuardService inst = sInstance;
        if (inst != null && inst.isRunning) inst.handler.post(inst::handlePause);
    }

    public static void resumeActive(long newEndAtMs) {
        FocusGuardService inst = sInstance;
        if (inst != null && inst.isRunning) inst.handler.post(() -> inst.handleResume(newEndAtMs));
    }

    public static void stopActive() {
        FocusGuardService inst = sInstance;
        if (inst != null) inst.handler.post(() -> inst.stopGuardCleanly(true));
    }

    public static void updateCoopLockRequired(boolean required) {
        FocusGuardService inst = sInstance;
        if (inst == null || !inst.isRunning) return;
        inst.handler.post(() -> {
            if (inst.config == null) return;
            inst.config.coopLockRequired = required;
            inst.config.saveActiveState(inst);
            inst.overlayController.updateCoopLockMode(required);
        });
    }

    /** 同步清除内存中已消费的一次性标志，避免后续分心写回导致幽灵循环重弹 */
    public static void clearTransientFlags() {
        FocusGuardService inst = sInstance;
        if (inst == null) return;
        FocusGuardConfig cfg = inst.config;
        if (cfg != null) {
            cfg.coopUnlockRequested = false;
            cfg.unlockedEarlyByPin = false;
        }
    }

    public static void onAccessibilityPackageChanged(String pkg, String cls) {
        FocusGuardService inst = sInstance;
        if (inst == null || !inst.isRunning) return;
        inst.whitelistTracker.onAccessibilityPackage(pkg, cls);
        inst.acquireWakeLock();
        if (Looper.myLooper() == Looper.getMainLooper()) {
            inst.safeOnTick();
        } else {
            inst.handler.post(inst::safeOnTick);
        }
    }

    public static boolean triggerImmediateCheckFromAlarm(String action) {
        FocusGuardService inst = sInstance;
        if (inst == null || !inst.isRunning) return false;
        inst.acquireWakeLock();
        if (Looper.myLooper() == Looper.getMainLooper()) {
            inst.onAlarmTriggered(action);
        } else {
            inst.handler.post(() -> inst.onAlarmTriggered(action));
        }
        return true;
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private FocusNotificationManager notifManager;
    private FocusLockOverlayController overlayController;
    private FocusWakeScheduler wakeScheduler;
    private FocusWhitelistTracker whitelistTracker;

    private volatile FocusGuardConfig config;
    private volatile boolean isRunning = false;
    private boolean inForeground = true;
    private long lastForegroundedWallMs = 0L;
    private long leftElapsedAtMs = 0L;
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
                if (isRunning) handler.postDelayed(this, computeNextTickDelayMs());
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        sInstance = this;
        notifManager = new FocusNotificationManager(this);
        overlayController = new FocusLockOverlayController(this, this);
        wakeScheduler = new FocusWakeScheduler(this);
        whitelistTracker = new FocusWhitelistTracker(this);
        wakeScheduler.registerScreenListener(() -> {
            if (!isRunning || inForeground || config == null || config.isPaused) return;
            acquireWakeLock();
            safeOnTick();
            rescheduleTick();
        });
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
                return START_STICKY;
            }
            startAsForeground(notifManager.buildAndMarkOngoing(new FocusGuardConfig(), "正在同步专注状态"));
            stopGuardCleanly(true);
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (FocusGuardConfig.ACTION_START.equals(action)) {
            activateConfig(FocusGuardConfig.fromStartIntent(intent), true);
        } else if (FocusGuardConfig.ACTION_ALARM_CHECK.equals(action)
            || FocusGuardConfig.ACTION_ALARM_FINISH.equals(action)) {
            if (!isRunning) {
                FocusGuardConfig saved = FocusGuardConfig.loadActiveState(this);
                if (saved == null) {
                    startAsForeground(notifManager.buildAndMarkOngoing(new FocusGuardConfig(), "守护已结束"));
                    stopGuardCleanly(true);
                    return START_NOT_STICKY;
                }
                activateConfig(saved, false);
            } else {
                // Android 8~15 硬要求：每次 getForegroundService 唤醒都必须第一时间调 startForeground
                startAsForeground(
                    notifManager.buildAndMarkOngoing(config, buildStatusText(inAllowedApp, leftElapsedAtMs > 0L))
                );
            }
            acquireWakeLock();
            onAlarmTriggered(action);
        } else if (FocusGuardConfig.ACTION_PAUSE.equals(action)) {
            handlePause();
        } else if (FocusGuardConfig.ACTION_RESUME.equals(action)) {
            handleResume(intent.getLongExtra(FocusGuardConfig.EXTRA_END_AT_MS, config != null ? config.endAtMs : 0L));
        } else if (FocusGuardConfig.ACTION_STOP.equals(action)) {
            stopGuardCleanly(true);
        }
        return START_STICKY;
    }

    private void onAlarmTriggered(String action) {
        if (!isRunning) return;
        if (FocusGuardConfig.ACTION_ALARM_CHECK.equals(action)) wakeScheduler.onCheckAlarmFired();
        if (FocusGuardConfig.ACTION_ALARM_FINISH.equals(action)) handleFinishIfDue();
        else safeOnTick();
        rescheduleTick();
    }

    private void activateConfig(FocusGuardConfig next, boolean freshStart) {
        this.config = next;
        this.isRunning = true;
        long mainFgAt = MainActivity.getLastForegroundedWallMs();
        this.lastForegroundedWallMs = mainFgAt > 0L ? mainFgAt : System.currentTimeMillis();
        this.inAllowedApp = false;
        this.inForeground = MainActivity.isAppInForeground();
        resetLeaveState();
        overlayController.resetCooldownForSession(next.sessionId);
        wakeScheduler.resetTracking();
        whitelistTracker.resetAll();
        if (!freshStart && next.endAtMs > 0L && !next.isMonotonicValid(SystemClock.elapsedRealtime())) {
            long remainMs = next.isPaused && next.remainingDurationMs > 0L
                ? next.remainingDurationMs
                : Math.max(0L, next.endAtMs - System.currentTimeMillis());
            next.rebaseMonotonic(remainMs);
            next.saveActiveState(this);
        } else if (freshStart) {
            config.saveActiveState(this);
        }

        notifManager.resetOngoingCache();
        startAsForeground(notifManager.buildAndMarkOngoing(config, buildStatusText(false, false)));
        long finishWallMs = config.endAtMs > 0L
            ? System.currentTimeMillis() + config.getRemainingMs(System.currentTimeMillis(), SystemClock.elapsedRealtime())
            : 0L;
        wakeScheduler.scheduleFinishAlarm(finishWallMs, config.isPaused);
        if (!inForeground && !config.isPaused && (config.strictMode || config.forceLock)
            && FocusGuardSystemHelper.isScreenInteractive(this)) {
            beginBackgroundGraceTimer(System.currentTimeMillis());
        }
        rescheduleTick();
    }

    private void handleVisibilityChange(boolean foreground, long eventWallMs) {
        if (!isRunning || config == null) return;
        this.inForeground = foreground;
        if (foreground) {
            lastForegroundedWallMs = eventWallMs > 0L ? eventWallMs : System.currentTimeMillis();
            wakeScheduler.cancelCheckAlarm();
            wakeScheduler.releaseWakeLock();
            settleOngoingDistractionDuration();
            resetLeaveState();
            inAllowedApp = false;
            whitelistTracker.onEnterForeground();
            overlayController.hide();
            notifManager.cancelAlert();
            notifManager.updateOngoingIfChanged(config, buildStatusText(false, false));
        } else if (!config.isPaused && (config.strictMode || config.forceLock)
            && FocusGuardSystemHelper.isScreenInteractive(this)) {
            FocusWhitelistTracker.PendingLaunch pending = whitelistTracker.consumePendingIfValid(config);
            if (pending != null) {
                enterAllowedAppFromLaunch(pending.packageName, pending.launchWallMs);
            } else {
                beginBackgroundGraceTimer(eventWallMs);
            }
        }
        rescheduleTick();
    }

    private void enterAllowedAppFromLaunch(String packageName, long launchWallMs) {
        whitelistTracker.onEnterLaunchedAllowed(packageName, launchWallMs);
        inAllowedApp = true;
        resetLeaveState();
        acquireWakeLock();
        overlayController.hide();
        notifManager.cancelAlert();
        notifManager.updateOngoingIfChanged(config, buildStatusText(true, false));
        wakeScheduler.scheduleCheckAlarm(getWhitelistAlarmIntervalMs());
    }

    private void beginBackgroundGraceTimer(long eventWallMs) {
        leftElapsedAtMs = SystemClock.elapsedRealtime();
        inAllowedApp = false;
        alertedThisLeave = false;
        lastAlertElapsedMs = 0L;
        lastOverlayTryElapsedMs = 0L;
        whitelistTracker.onBeginBackground(lastForegroundedWallMs, eventWallMs);
        acquireWakeLock();
        notifManager.updateOngoingIfChanged(config, buildStatusText(false, true));
        wakeScheduler.scheduleCheckAlarm(getGraceMs() + 150L);
    }

    private void handlePause() {
        if (!isRunning || config == null) return;
        settleOngoingDistractionDuration();
        config.isPaused = true;
        if (config.endAtMs > 0L) {
            config.remainingDurationMs = config.getRemainingMs(System.currentTimeMillis(), SystemClock.elapsedRealtime());
            config.endElapsedAtMs = 0L;
        }
        config.saveActiveState(this);
        resetLeaveState();
        handler.removeCallbacks(tickRunnable);
        whitelistTracker.onEnterForeground();
        wakeScheduler.cancelCheckAlarm();
        wakeScheduler.cancelFinishAlarm();
        wakeScheduler.releaseWakeLock();
        overlayController.hide();
        notifManager.cancelAlert();
        notifManager.updateOngoingIfChanged(config, "已暂停 · " + config.taskTitle);
    }

    private void handleResume(long newEndAtMs) {
        if (!isRunning || config == null) return;
        long nowWall = System.currentTimeMillis();
        config.isPaused = false;
        if (config.endAtMs > 0L || newEndAtMs > 0L) {
            long fromJsRemain = newEndAtMs > 0L ? Math.max(0L, newEndAtMs - nowWall) : 0L;
            long remainMs = config.remainingDurationMs > 0L
                ? Math.max(config.remainingDurationMs, fromJsRemain)
                : fromJsRemain;
            config.rebaseMonotonic(remainMs);
            config.endAtMs = nowWall + remainMs;
        }
        config.saveActiveState(this);
        wakeScheduler.scheduleFinishAlarm(config.endAtMs, false);
        notifManager.updateOngoingIfChanged(config, buildStatusText(false, false));
        if (!inForeground && (config.strictMode || config.forceLock)
            && FocusGuardSystemHelper.isScreenInteractive(this)) {
            beginBackgroundGraceTimer(System.currentTimeMillis());
        }
        rescheduleTick();
    }

    private void handleFinishIfDue() {
        if (!isRunning || config == null || config.isPaused || config.endAtMs <= 0L) return;
        long nowWall = System.currentTimeMillis();
        long nowElapsed = SystemClock.elapsedRealtime();
        if (config.isDue(nowWall, nowElapsed)) {
            FocusGuardConfig finishedCfg = config;
            settleOngoingDistractionDuration();
            overlayController.hide();
            stopGuardCleanly(false);
            notifManager.sendCompletionNotification(finishedCfg);
            return;
        }
        // 系统墙钟被调快导致闹钟提前触发时，拒绝解除锁机并按单调剩余时长重设闹钟
        long remainMs = config.getRemainingMs(nowWall, nowElapsed);
        config.endAtMs = nowWall + remainMs;
        config.saveActiveState(this);
        wakeScheduler.scheduleFinishAlarm(config.endAtMs, false);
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

        if (!config.isPaused && config.endAtMs > 0L && config.isDue(nowWall, nowElapsed)) {
            handleFinishIfDue();
            return;
        }
        if (overlayController.isShowing()) {
            overlayController.updateCountdown(formatRemaining(nowWall));
        }
        if (config.isPaused || inForeground || (!config.strictMode && !config.forceLock)) return;

        if (!FocusGuardSystemHelper.isScreenInteractive(this)) {
            settleOngoingDistractionDuration();
            if (overlayController.isShowing()) {
                // 锁屏遮罩仍在展示时保留 alertedThisLeave，防反复息亮屏重复 +1 分心
                leftElapsedAtMs = 0L;
                lastAlertElapsedMs = 0L;
            } else {
                resetLeaveState();
            }
            wakeScheduler.releaseWakeLock();
            wakeScheduler.cancelCheckAlarm();
            return;
        }
        if (FocusGuardSystemHelper.isPhoneCallActive(this)) {
            settleOngoingDistractionDuration();
            overlayController.hide();
            notifManager.cancelAlert();
            resetLeaveState();
            return;
        }

        if (handleAllowedAppsWhitelist(nowWall, nowElapsed)) return;
        if (leftElapsedAtMs == 0L) {
            beginBackgroundGraceTimer(nowWall);
            return;
        }

        long elapsedLeaveMs = nowElapsed - leftElapsedAtMs;
        long graceMs = getGraceMs();
        if (elapsedLeaveMs < graceMs) {
            wakeScheduler.ensurePollAlarm(nowElapsed, Math.max(500L, graceMs - elapsedLeaveMs + 150L));
            return;
        }

        boolean canOverlay = config.forceLock && FocusGuardSystemHelper.hasOverlayPermission(this);
        if (!alertedThisLeave) {
            alertedThisLeave = true;
            lastAlertElapsedMs = nowElapsed;
            lastOverlayTryElapsedMs = nowElapsed;
            config.distractionCount += 1;
            config.persistStats(this);
            if (canOverlay) overlayController.show(config, formatRemaining(nowWall));
            notifManager.sendDistractionAlert(config, elapsedLeaveMs / 1000L, true);
        } else {
            if (canOverlay && !overlayController.isShowing()
                && nowElapsed - lastOverlayTryElapsedMs >= OVERLAY_RETRY_INTERVAL_MS) {
                lastOverlayTryElapsedMs = nowElapsed;
                overlayController.show(config, formatRemaining(nowWall));
            }
            if (canOverlay && !overlayController.isShowing()) {
                wakeScheduler.ensurePollAlarm(nowElapsed, OVERLAY_RETRY_INTERVAL_MS);
            }
            if (!config.forceLock && nowElapsed - lastAlertElapsedMs >= REPEAT_ALERT_INTERVAL_MS) {
                lastAlertElapsedMs = nowElapsed;
                notifManager.sendDistractionAlert(config, elapsedLeaveMs / 1000L, false);
            }
        }
    }

    private boolean handleAllowedAppsWhitelist(long nowWall, long nowElapsed) {
        FocusWhitelistTracker.EvalResult res = whitelistTracker.evaluate(config, nowWall, nowElapsed);
        if (!res.hasTrackingCapability) return false;

        if (res.allowed) {
            settleOngoingDistractionDuration();
            inAllowedApp = true;
            resetLeaveState();
            acquireWakeLock();
            overlayController.hide();
            notifManager.cancelAlert();
            notifManager.updateOngoingIfChanged(config, buildStatusText(true, false));
            wakeScheduler.ensurePollAlarm(nowElapsed, getWhitelistAlarmIntervalMs());
            return true;
        }

        if (inAllowedApp) {
            inAllowedApp = false;
            long graceMs = getGraceMs();
            // 根据真实暂停/切换时间戳回溯已离开时长，消除检测延迟对锁屏倒计时的拖慢
            long alreadyLeftMs = (res.eventWallMs > 0L && nowWall > res.eventWallMs)
                ? Math.max(0L, Math.min(nowWall - res.eventWallMs, graceMs))
                : 0L;
            leftElapsedAtMs = nowElapsed - alreadyLeftMs;
            whitelistTracker.onLeftAllowedApp(nowWall);
            alertedThisLeave = false;
            lastAlertElapsedMs = 0L;
            lastOverlayTryElapsedMs = 0L;
            notifManager.updateOngoingIfChanged(config, buildStatusText(false, true));
            if (alreadyLeftMs < graceMs) {
                wakeScheduler.scheduleCheckAlarm(Math.max(500L, graceMs - alreadyLeftMs + 150L));
                return true;
            }
            // 已超过宽限时间，直接落入锁屏分支即时锁定
            return false;
        }
        return false;
    }

    private long computeNextTickDelayMs() {
        if (!inForeground && config != null && !config.isPaused
            && (config.strictMode || config.forceLock)
            && !FocusAccessibilityService.isConnected()
            && FocusGuardSystemHelper.hasUsageStatsPermission(this)) {
            return FAST_POLL_INTERVAL_MS;
        }
        return NORMAL_POLL_INTERVAL_MS;
    }

    private long getWhitelistAlarmIntervalMs() {
        return FocusAccessibilityService.isConnected() ? WHITELIST_ALARM_A11Y_MS : WHITELIST_ALARM_USAGE_MS;
    }

    private long getGraceMs() {
        return Math.max(5, config != null ? config.leaveGraceSec : 5) * 1000L;
    }

    private void rescheduleTick() {
        handler.removeCallbacks(tickRunnable);
        if (isRunning) handler.postDelayed(tickRunnable, computeNextTickDelayMs());
    }

    private void acquireWakeLock() {
        long wakeEndWallMs = 0L;
        if (config != null && config.endAtMs > 0L) {
            long nowWall = System.currentTimeMillis();
            wakeEndWallMs = nowWall + config.getRemainingMs(nowWall, SystemClock.elapsedRealtime());
        }
        wakeScheduler.acquireWakeLock(wakeEndWallMs);
    }

    private void settleOngoingDistractionDuration() {
        if (config != null && leftElapsedAtMs > 0L && alertedThisLeave) {
            config.distractionTotalMs += Math.max(0L, SystemClock.elapsedRealtime() - leftElapsedAtMs);
            config.persistStats(this);
            leftElapsedAtMs = 0L;
            alertedThisLeave = false;
        }
    }

    private void resetLeaveState() {
        leftElapsedAtMs = 0L;
        alertedThisLeave = false;
        lastAlertElapsedMs = 0L;
        lastOverlayTryElapsedMs = 0L;
    }

    private String buildStatusText(boolean allowMode, boolean leavingMode) {
        if (config == null) return "专注进行中";
        if (config.isPaused) return "已暂停 · " + config.taskTitle;
        if (!config.strictMode && !config.forceLock) return config.taskTitle;
        if (allowMode) {
            String label = config.getAllowedAppLabel(whitelistTracker.getCurrentPackage());
            return label.isEmpty()
                ? "白名单放行中 · " + config.taskTitle
                : "白名单放行中（" + label + "）· " + config.taskTitle;
        }
        if (leavingMode) return "已离开专注，即将锁机 · " + config.taskTitle;
        return "专注中 · " + config.taskTitle;
    }

    private String formatRemaining(long nowMs) {
        if (config == null || config.endAtMs <= 0L) return "专注进行中";
        long remainMs = config.getRemainingMs(nowMs, SystemClock.elapsedRealtime());
        long sec = Math.max(0L, (remainMs + 999L) / 1000L);
        long h = sec / 3600L;
        long m = (sec % 3600L) / 60L;
        long s = sec % 60L;
        return h > 0
            ? String.format(Locale.US, "%02d:%02d:%02d", h, m, s)
            : String.format(Locale.US, "%02d:%02d", m, s);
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

    private void stopGuardCleanly(boolean cancelAlertNotif) {
        settleOngoingDistractionDuration();
        isRunning = false;
        handler.removeCallbacks(tickRunnable);
        whitelistTracker.resetAll();
        wakeScheduler.cancelCheckAlarm();
        wakeScheduler.cancelFinishAlarm();
        wakeScheduler.releaseWakeLock();
        FocusGuardConfig.clearActiveState(this);
        overlayController.hide();
        if (cancelAlertNotif) {
            notifManager.cancelAlert();
        }
        stopForeground(true);
        stopSelf();
    }

    @Override
    public void onReturnToApp() {
        Intent intent = new Intent(this, MainActivity.class);
        intent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
        );
        try {
            startActivity(intent);
            overlayController.hide();
        } catch (Throwable t) {
            Log.w(TAG, "后台拉起轻学伴失败，保留锁屏遮罩", t);
            Toast.makeText(this, "请从桌面或通知栏点击轻学伴返回", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    public void onUnlockedByPin() {
        if (config != null) {
            settleOngoingDistractionDuration();
            config.unlockedEarlyByPin = true;
            config.persistStats(this);
        }
        onReturnToApp();
        stopGuardCleanly(true);
    }

    @Override
    public void onRequestCoopUnlock() {
        // 联锁模式严禁停止守护：仅标记拉起轻学伴发起定向双人解锁申请
        if (config != null) {
            config.coopUnlockRequested = true;
            config.persistStats(this);
        }
        onReturnToApp();
    }

    @Override
    public void onLaunchAllowedApp(String packageName) {
        if (!whitelistTracker.canTrackForeground()) {
            Toast.makeText(
                this,
                "请先返回轻学伴开启「极速窗口守护」或「使用情况访问权限」以安全放行允许应用",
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
            enterAllowedAppFromLaunch(packageName, System.currentTimeMillis());
            startActivity(launch);
        } catch (Throwable ignored) {
            inAllowedApp = false;
            beginBackgroundGraceTimer(System.currentTimeMillis());
            Toast.makeText(this, "暂时无法打开该应用", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        isRunning = false;
        if (sInstance == this) sInstance = null;
        handler.removeCallbacks(tickRunnable);
        whitelistTracker.resetAll();
        wakeScheduler.unregisterScreenListener();
        // 仅在守护已正常结束时取消闹钟；异常被杀时保留硬件闹钟以便自愈拉起
        if (!FocusGuardConfig.hasActiveState(this)) {
            wakeScheduler.cancelCheckAlarm();
            wakeScheduler.cancelFinishAlarm();
        }
        wakeScheduler.releaseWakeLock();
        overlayController.hide();
    }
}
