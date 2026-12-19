package com.qingxueban.app.focus;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;
import android.widget.Toast;

import androidx.core.content.ContextCompat;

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
    private static final long PENDING_ALLOWED_TTL_MS = 6_000L;
    private static final long WHITELIST_POLL_ALARM_MS = 5_000L;
    private static final long ALLOWED_UNCONFIRMED_GRACE_MS = 8_000L;
    private static final int REQ_ALARM_CHECK = 4201;
    private static final int REQ_ALARM_FINISH = 4202;
    private static final int REQ_ALARM_SHOW = 4209;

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
        notifyAppVisibility(foreground, System.currentTimeMillis());
    }

    public static void notifyAppVisibility(boolean foreground, long eventWallMs) {
        FocusGuardService inst = sInstance;
        if (inst == null || !inst.isRunning) return;
        inst.handler.post(() -> inst.handleVisibilityChange(foreground, eventWallMs));
    }

    /** 由软件内插件在 startActivity 前同步登记白名单启动意图，消除与 onPause 的竞态 */
    public static void prepareLaunchAllowedApp(String packageName) {
        FocusGuardService inst = sInstance;
        if (inst == null || !inst.isRunning || inst.config == null) return;
        String pkg = packageName == null ? "" : packageName.trim();
        if (pkg.isEmpty() || !inst.config.isPackageAllowed(pkg)) return;
        synchronized (inst.pendingLock) {
            inst.pendingAllowedPkg = pkg;
            inst.pendingAllowedWallMs = System.currentTimeMillis();
            inst.pendingAllowedUntilElapsedMs = SystemClock.elapsedRealtime() + PENDING_ALLOWED_TTL_MS;
        }
    }

    public static void clearPendingAllowedApp() {
        FocusGuardService inst = sInstance;
        if (inst == null) return;
        inst.clearPendingState();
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

    /** 接收无障碍服务 50ms 级前台窗口包名推送（不依赖轮询与 UsageEvents） */
    public static void onAccessibilityPackageChanged(String pkg, String cls) {
        FocusGuardService inst = sInstance;
        if (inst == null || !inst.isRunning) return;
        inst.accessibilityPkg = pkg == null ? "" : pkg;
        inst.accessibilityClass = cls == null ? "" : cls;
        inst.accessibilityUpdatedElapsedMs = SystemClock.elapsedRealtime();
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

    private void onAlarmTriggered(String action) {
        if (!isRunning) return;
        if (FocusGuardConfig.ACTION_ALARM_CHECK.equals(action)) {
            nextCheckAlarmElapsedMs = 0L;
        }
        if (FocusGuardConfig.ACTION_ALARM_FINISH.equals(action)) {
            handleFinishIfDue();
        } else {
            safeOnTick();
        }
        if (isRunning) {
            handler.removeCallbacks(tickRunnable);
            handler.postDelayed(tickRunnable, 1000L);
        }
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private FocusNotificationManager notifManager;
    private FocusLockOverlayController overlayController;
    private PowerManager.WakeLock wakeLock;

    private final Object pendingLock = new Object();
    private String pendingAllowedPkg = "";
    private long pendingAllowedWallMs = 0L;
    private long pendingAllowedUntilElapsedMs = 0L;

    private FocusGuardConfig config;
    private boolean isRunning = false;
    private boolean inForeground = true;
    private long lastForegroundedWallMs = 0L;
    private long leftElapsedAtMs = 0L;
    private long leaveWindowStartWallMs = 0L;
    private FocusGuardSystemHelper.ForegroundAppState lastExternalState = FocusGuardSystemHelper.ForegroundAppState.EMPTY;
    private boolean inAllowedApp = false;
    private boolean alertedThisLeave = false;
    private long lastAlertElapsedMs = 0L;
    private long lastOverlayTryElapsedMs = 0L;
    private long nextCheckAlarmElapsedMs = 0L;
    private long allowedUnconfirmedUntilElapsedMs = 0L;
    private volatile String accessibilityPkg = "";
    private volatile String accessibilityClass = "";
    private volatile long accessibilityUpdatedElapsedMs = 0L;
    private boolean screenReceiverRegistered = false;

    private final BroadcastReceiver screenReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (!isRunning || inForeground || config == null || config.isPaused) return;
            acquireWakeLock();
            safeOnTick();
            if (isRunning) {
                handler.removeCallbacks(tickRunnable);
                handler.postDelayed(tickRunnable, 1000L);
            }
        }
    };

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
        try {
            IntentFilter filter = new IntentFilter();
            filter.addAction(Intent.ACTION_SCREEN_ON);
            filter.addAction(Intent.ACTION_USER_PRESENT);
            ContextCompat.registerReceiver(this, screenReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
            screenReceiverRegistered = true;
        } catch (Throwable t) {
            Log.w(TAG, "注册亮屏唤醒监听失败", t);
        }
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
            } else {
                // Android 8~15 硬要求：每次 getForegroundService 唤醒都必须第一时间调 startForeground
                startAsForeground(
                    notifManager.buildOngoingNotification(config, buildStatusText(inAllowedApp, leftElapsedAtMs > 0L))
                );
            }
            acquireWakeLock();
            onAlarmTriggered(action);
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
        long mainFgAt = MainActivity.getLastForegroundedWallMs();
        this.lastForegroundedWallMs = mainFgAt > 0L ? mainFgAt : System.currentTimeMillis();
        this.leftElapsedAtMs = 0L;
        this.leaveWindowStartWallMs = 0L;
        this.lastExternalState = FocusGuardSystemHelper.ForegroundAppState.EMPTY;
        this.inAllowedApp = false;
        this.alertedThisLeave = false;
        this.lastAlertElapsedMs = 0L;
        this.lastOverlayTryElapsedMs = 0L;
        this.allowedUnconfirmedUntilElapsedMs = 0L;
        this.nextCheckAlarmElapsedMs = 0L;
        clearAccessibilityState();
        clearPendingState();

        // 绝不硬编码 inForeground = true，彻底修复快速切后台竞态
        this.inForeground = MainActivity.isAppInForeground();
        if (freshStart) {
            config.saveActiveState(this);
        }

        notifManager.resetOngoingCache();
        startAsForeground(notifManager.buildOngoingNotification(config, buildStatusText(false, false)));
        scheduleFinishAlarmIfNeeded();

        if (!inForeground && !config.isPaused && FocusGuardSystemHelper.isScreenInteractive(this)) {
            beginBackgroundGraceTimer(System.currentTimeMillis());
        }

        handler.removeCallbacks(tickRunnable);
        handler.postDelayed(tickRunnable, 1000L);
    }

    private void handleVisibilityChange(boolean foreground, long eventWallMs) {
        if (!isRunning || config == null) return;
        this.inForeground = foreground;
        if (foreground) {
            lastForegroundedWallMs = eventWallMs > 0L ? eventWallMs : System.currentTimeMillis();
            clearPendingState();
            cancelCheckAlarm();
            releaseWakeLock();
            if (leftElapsedAtMs > 0L && alertedThisLeave) {
                config.distractionTotalMs += Math.max(0L, SystemClock.elapsedRealtime() - leftElapsedAtMs);
                config.persistStats(this);
            }
            resetLeaveState();
            inAllowedApp = false;
            allowedUnconfirmedUntilElapsedMs = 0L;
            lastExternalState = FocusGuardSystemHelper.ForegroundAppState.EMPTY;
            clearAccessibilityState();
            overlayController.hide();
            notifManager.cancelAlert();
            notifManager.updateOngoingIfChanged(config, buildStatusText(false, false));
        } else if (!config.isPaused && FocusGuardSystemHelper.isScreenInteractive(this)) {
            String pendingPkg;
            long pendingWall;
            long pendingUntil;
            synchronized (pendingLock) {
                pendingPkg = pendingAllowedPkg;
                pendingWall = pendingAllowedWallMs;
                pendingUntil = pendingAllowedUntilElapsedMs;
                pendingAllowedPkg = "";
                pendingAllowedWallMs = 0L;
                pendingAllowedUntilElapsedMs = 0L;
            }
            boolean canTrack = FocusGuardSystemHelper.hasUsageStatsPermission(this)
                || FocusAccessibilityService.isConnected();
            if (!pendingPkg.isEmpty()
                && SystemClock.elapsedRealtime() <= pendingUntil
                && config.isPackageAllowed(pendingPkg)
                && canTrack) {
                enterAllowedAppFromLaunch(pendingPkg, pendingWall);
            } else {
                beginBackgroundGraceTimer(eventWallMs);
            }
        }
    }

    private void enterAllowedAppFromLaunch(String packageName, long launchWallMs) {
        lastExternalState = new FocusGuardSystemHelper.ForegroundAppState(packageName, "", false);
        clearAccessibilityState();
        // 绝不回拨早于 launchWallMs，避免 UsageEvents 延迟时旧的 selfPkg 事件清空放行状态
        leaveWindowStartWallMs = launchWallMs > 0L ? launchWallMs : System.currentTimeMillis();
        allowedUnconfirmedUntilElapsedMs = SystemClock.elapsedRealtime() + ALLOWED_UNCONFIRMED_GRACE_MS;
        inAllowedApp = true;
        resetLeaveState();
        acquireWakeLock();
        overlayController.hide();
        notifManager.cancelAlert();
        notifManager.updateOngoingIfChanged(config, buildStatusText(true, false));
        // 白名单期间使用 setAlarmClock 硬件闹钟持续防冻结，绕开 9 分钟限流与广播拦截
        scheduleCheckAlarm(WHITELIST_POLL_ALARM_MS);
    }

    private void clearAccessibilityState() {
        accessibilityPkg = "";
        accessibilityClass = "";
        accessibilityUpdatedElapsedMs = 0L;
    }

    private void clearPendingState() {
        synchronized (pendingLock) {
            pendingAllowedPkg = "";
            pendingAllowedWallMs = 0L;
            pendingAllowedUntilElapsedMs = 0L;
        }
    }

    private void beginBackgroundGraceTimer(long eventWallMs) {
        long bgWall = eventWallMs > 0L ? eventWallMs : System.currentTimeMillis();
        leftElapsedAtMs = SystemClock.elapsedRealtime();
        leaveWindowStartWallMs = Math.max(lastForegroundedWallMs, bgWall - 1_500L);
        lastExternalState = FocusGuardSystemHelper.ForegroundAppState.EMPTY;
        clearAccessibilityState();
        inAllowedApp = false;
        alertedThisLeave = false;
        lastAlertElapsedMs = 0L;
        lastOverlayTryElapsedMs = 0L;
        acquireWakeLock();
        notifManager.updateOngoingIfChanged(config, buildStatusText(false, true));
        scheduleCheckAlarm(Math.max(5, config.leaveGraceSec) * 1000L + 150L);
    }

    private void handlePause() {
        if (!isRunning || config == null) return;
        config.isPaused = true;
        config.saveActiveState(this);
        resetLeaveState();
        allowedUnconfirmedUntilElapsedMs = 0L;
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
        notifManager.updateOngoingIfChanged(config, buildStatusText(false, false));
        if (!inForeground && FocusGuardSystemHelper.isScreenInteractive(this)) {
            beginBackgroundGraceTimer(System.currentTimeMillis());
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
            beginBackgroundGraceTimer(nowWall);
            return;
        }

        long elapsedLeaveMs = nowElapsed - leftElapsedAtMs;
        long graceMs = Math.max(5, config.leaveGraceSec) * 1000L;
        if (elapsedLeaveMs < graceMs) {
            ensurePollAlarm(nowElapsed, Math.max(1_000L, graceMs - elapsedLeaveMs + 150L));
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
            if (config.forceLock && FocusGuardSystemHelper.hasOverlayPermission(this) && !overlayController.isShowing()) {
                ensurePollAlarm(nowElapsed, OVERLAY_RETRY_INTERVAL_MS);
            }
            if (!config.forceLock && nowElapsed - lastAlertElapsedMs >= REPEAT_ALERT_INTERVAL_MS) {
                lastAlertElapsedMs = nowElapsed;
                notifManager.sendDistractionAlert(config, elapsedLeaveMs / 1000L, false);
            }
        }
    }

    private boolean handleAllowedAppsWhitelist(long nowWall, long nowElapsed) {
        if (config.allowedPackages.isEmpty()) {
            return false;
        }
        // 双引擎：优先使用无障碍实时窗口推送，其次回退 UsageEvents + UsageStats
        if (FocusAccessibilityService.isConnected() && !accessibilityPkg.isEmpty()) {
            lastExternalState = new FocusGuardSystemHelper.ForegroundAppState(
                accessibilityPkg,
                accessibilityClass,
                true
            );
        } else if (FocusGuardSystemHelper.hasUsageStatsPermission(this)) {
            lastExternalState = FocusGuardSystemHelper.detectExternalForeground(
                this,
                leaveWindowStartWallMs,
                nowWall,
                lastExternalState
            );
        } else {
            return false;
        }

        if (!lastExternalState.isEmpty() && config.isPackageAllowed(lastExternalState.packageName)) {
            if (!lastExternalState.confirmedBySystem
                && allowedUnconfirmedUntilElapsedMs > 0L
                && nowElapsed > allowedUnconfirmedUntilElapsedMs) {
                // 超过 8 秒系统仍未证实白名单应用在前台，回退为离开状态避免永久放水
                lastExternalState = FocusGuardSystemHelper.ForegroundAppState.EMPTY;
            } else {
                if (lastExternalState.confirmedBySystem) {
                    allowedUnconfirmedUntilElapsedMs = 0L;
                }
                inAllowedApp = true;
                resetLeaveState();
                acquireWakeLock();
                overlayController.hide();
                notifManager.cancelAlert();
                notifManager.updateOngoingIfChanged(config, buildStatusText(true, false));
                ensurePollAlarm(nowElapsed, WHITELIST_POLL_ALARM_MS);
                return true;
            }
        }

        if (inAllowedApp) {
            inAllowedApp = false;
            allowedUnconfirmedUntilElapsedMs = 0L;
            leftElapsedAtMs = nowElapsed;
            leaveWindowStartWallMs = nowWall;
            alertedThisLeave = false;
            lastAlertElapsedMs = 0L;
            lastOverlayTryElapsedMs = 0L;
            notifManager.updateOngoingIfChanged(config, buildStatusText(false, true));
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

    private String buildStatusText(boolean allowMode, boolean leavingMode) {
        if (config == null) return "专注进行中";
        if (config.isPaused) return "已暂停 · " + config.taskTitle;
        if (allowMode) {
            String label = config.getAllowedAppLabel(lastExternalState.packageName);
            if (!label.isEmpty()) {
                return "白名单放行中（" + label + "）· " + config.taskTitle;
            }
            return "白名单放行中 · " + config.taskTitle;
        }
        if (leavingMode) return "已离开专注，即将锁机 · " + config.taskTitle;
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
        long safeDelay = Math.max(1_000L, delayMs);
        nextCheckAlarmElapsedMs = SystemClock.elapsedRealtime() + safeDelay;
        scheduleClockCheckAlarm(safeDelay);
    }

    private void ensurePollAlarm(long nowElapsed, long intervalMs) {
        if (nextCheckAlarmElapsedMs <= nowElapsed + 400L
            || nextCheckAlarmElapsedMs > nowElapsed + intervalMs + 1_500L) {
            scheduleCheckAlarm(intervalMs);
        }
    }

    private void cancelCheckAlarm() {
        nextCheckAlarmElapsedMs = 0L;
        cancelServiceAlarm(REQ_ALARM_CHECK, FocusGuardConfig.ACTION_ALARM_CHECK);
        cancelLegacyBroadcastAlarm(REQ_ALARM_CHECK, FocusGuardConfig.ACTION_ALARM_CHECK);
    }

    private void scheduleFinishAlarmIfNeeded() {
        if (config == null || config.isPaused || config.endAtMs <= 0L) {
            cancelFinishAlarm();
            return;
        }
        long delayMs = Math.max(1_000L, config.endAtMs - System.currentTimeMillis() + 200L);
        scheduleFinishServiceAlarm(delayMs);
    }

    private void cancelFinishAlarm() {
        cancelServiceAlarm(REQ_ALARM_FINISH, FocusGuardConfig.ACTION_ALARM_FINISH);
        cancelLegacyBroadcastAlarm(REQ_ALARM_FINISH, FocusGuardConfig.ACTION_ALARM_FINISH);
    }

    private PendingIntent buildAlarmServicePendingIntent(int requestCode, String action) {
        Intent intent = new Intent(this, FocusGuardService.class);
        intent.setAction(action);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return PendingIntent.getForegroundService(this, requestCode, intent, immutableFlags());
        }
        return PendingIntent.getService(this, requestCode, intent, immutableFlags());
    }

    /** 使用 setAlarmClock + 墙钟时间 + ForegroundService 直接唤醒，突破 9 分钟 Quota 限流与广播拦截 */
    private void scheduleClockCheckAlarm(long safeDelay) {
        try {
            AlarmManager am = (AlarmManager) getSystemService(ALARM_SERVICE);
            if (am == null) return;
            PendingIntent opPi = buildAlarmServicePendingIntent(REQ_ALARM_CHECK, FocusGuardConfig.ACTION_ALARM_CHECK);
            boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
            if (canExact && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                Intent showIntent = new Intent(this, MainActivity.class);
                showIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                PendingIntent showPi = PendingIntent.getActivity(this, REQ_ALARM_SHOW, showIntent, immutableFlags());
                long triggerWallMs = System.currentTimeMillis() + safeDelay;
                AlarmManager.AlarmClockInfo info = new AlarmManager.AlarmClockInfo(triggerWallMs, showPi);
                am.setAlarmClock(info, opPi);
            } else {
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

    private void scheduleFinishServiceAlarm(long delayMs) {
        try {
            AlarmManager am = (AlarmManager) getSystemService(ALARM_SERVICE);
            if (am == null) return;
            PendingIntent pi = buildAlarmServicePendingIntent(REQ_ALARM_FINISH, FocusGuardConfig.ACTION_ALARM_FINISH);
            long triggerAt = SystemClock.elapsedRealtime() + Math.max(1_000L, delayMs);
            boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
            if (canExact) {
                am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            } else {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            }
        } catch (Throwable t) {
            Log.w(TAG, "调度结束唤醒闹钟失败", t);
        }
    }

    private void cancelServiceAlarm(int requestCode, String action) {
        try {
            AlarmManager am = (AlarmManager) getSystemService(ALARM_SERVICE);
            if (am == null) return;
            am.cancel(buildAlarmServicePendingIntent(requestCode, action));
        } catch (Throwable ignored) {
        }
    }

    private void cancelLegacyBroadcastAlarm(int requestCode, String action) {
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
        allowedUnconfirmedUntilElapsedMs = 0L;
        clearPendingState();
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
        boolean canTrack = FocusGuardSystemHelper.hasUsageStatsPermission(this)
            || FocusAccessibilityService.isConnected();
        if (!canTrack) {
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
            lastExternalState = FocusGuardSystemHelper.ForegroundAppState.EMPTY;
            beginBackgroundGraceTimer(System.currentTimeMillis());
            Toast.makeText(this, "暂时无法打开该应用", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        isRunning = false;
        allowedUnconfirmedUntilElapsedMs = 0L;
        clearPendingState();
        if (screenReceiverRegistered) {
            try {
                unregisterReceiver(screenReceiver);
            } catch (Throwable ignored) {
            }
            screenReceiverRegistered = false;
        }
        if (sInstance == this) sInstance = null;
        handler.removeCallbacks(tickRunnable);
        cancelCheckAlarm();
        cancelFinishAlarm();
        releaseWakeLock();
        overlayController.hide();
    }
}
