package com.qingxueban.app.focus;

import android.content.Context;
import android.os.SystemClock;

/** 封装白名单跨线程启动交接、无障碍实时状态与增量滑动窗口探测 */
public class FocusWhitelistTracker {
    private static final long PENDING_ALLOWED_TTL_MS = 6_000L;
    private static final long ALLOWED_UNCONFIRMED_GRACE_MS = 8_000L;

    public static final class PendingLaunch {
        public final String packageName;
        public final long launchWallMs;

        PendingLaunch(String packageName, long launchWallMs) {
            this.packageName = packageName;
            this.launchWallMs = launchWallMs;
        }
    }

    public static final class EvalResult {
        public final boolean hasTrackingCapability;
        public final boolean allowed;
        public final String packageName;
        public final long eventWallMs;

        EvalResult(boolean hasTrackingCapability, boolean allowed, String packageName, long eventWallMs) {
            this.hasTrackingCapability = hasTrackingCapability;
            this.allowed = allowed;
            this.packageName = packageName;
            this.eventWallMs = eventWallMs;
        }
    }

    private final Context ctx;
    private final Object pendingLock = new Object();
    private String pendingAllowedPkg = "";
    private long pendingAllowedWallMs = 0L;
    private long pendingAllowedUntilElapsedMs = 0L;

    private static final class A11ySnapshot {
        static final A11ySnapshot EMPTY = new A11ySnapshot("", "", 0L);
        final String pkg;
        final String cls;
        final long eventWallMs;

        A11ySnapshot(String pkg, String cls, long eventWallMs) {
            this.pkg = pkg;
            this.cls = cls;
            this.eventWallMs = eventWallMs;
        }
    }

    private long leaveWindowStartWallMs = 0L;
    private long allowedUnconfirmedUntilElapsedMs = 0L;
    private FocusGuardSystemHelper.ForegroundAppState lastExternalState = FocusGuardSystemHelper.ForegroundAppState.EMPTY;
    private volatile A11ySnapshot a11ySnapshot = A11ySnapshot.EMPTY;

    public FocusWhitelistTracker(Context ctx) {
        this.ctx = ctx;
    }

    public void resetAll() {
        clearPending();
        clearAccessibility();
        leaveWindowStartWallMs = 0L;
        allowedUnconfirmedUntilElapsedMs = 0L;
        lastExternalState = FocusGuardSystemHelper.ForegroundAppState.EMPTY;
    }

    public void onEnterForeground() {
        clearPending();
        clearAccessibility();
        allowedUnconfirmedUntilElapsedMs = 0L;
        lastExternalState = FocusGuardSystemHelper.ForegroundAppState.EMPTY;
    }

    public void onBeginBackground(long lastForegroundWallMs, long eventWallMs) {
        long bgWall = eventWallMs > 0L ? eventWallMs : System.currentTimeMillis();
        leaveWindowStartWallMs = Math.max(lastForegroundWallMs, bgWall - 1_500L);
        allowedUnconfirmedUntilElapsedMs = 0L;
        lastExternalState = FocusGuardSystemHelper.ForegroundAppState.EMPTY;
        clearAccessibility();
    }

    public void onEnterLaunchedAllowed(String packageName, long launchWallMs) {
        lastExternalState = new FocusGuardSystemHelper.ForegroundAppState(packageName, "", false);
        clearAccessibility();
        // 绝不回拨早于 launchWallMs，避免旧 selfPkg 事件清空刚设置的放行状态
        leaveWindowStartWallMs = launchWallMs > 0L ? launchWallMs : System.currentTimeMillis();
        allowedUnconfirmedUntilElapsedMs = SystemClock.elapsedRealtime() + ALLOWED_UNCONFIRMED_GRACE_MS;
    }

    public void onLeftAllowedApp(long nowWall) {
        allowedUnconfirmedUntilElapsedMs = 0L;
        leaveWindowStartWallMs = nowWall;
    }

    public void preparePending(FocusGuardConfig cfg, String packageName) {
        String pkg = packageName == null ? "" : packageName.trim();
        if (pkg.isEmpty() || !cfg.isPackageAllowed(pkg)) return;
        synchronized (pendingLock) {
            pendingAllowedPkg = pkg;
            pendingAllowedWallMs = System.currentTimeMillis();
            pendingAllowedUntilElapsedMs = SystemClock.elapsedRealtime() + PENDING_ALLOWED_TTL_MS;
        }
    }

    public void clearPending() {
        synchronized (pendingLock) {
            pendingAllowedPkg = "";
            pendingAllowedWallMs = 0L;
            pendingAllowedUntilElapsedMs = 0L;
        }
    }

    public PendingLaunch consumePendingIfValid(FocusGuardConfig cfg) {
        String pkg;
        long wall;
        long until;
        synchronized (pendingLock) {
            pkg = pendingAllowedPkg;
            wall = pendingAllowedWallMs;
            until = pendingAllowedUntilElapsedMs;
            pendingAllowedPkg = "";
            pendingAllowedWallMs = 0L;
            pendingAllowedUntilElapsedMs = 0L;
        }
        if (!pkg.isEmpty()
            && SystemClock.elapsedRealtime() <= until
            && cfg.isPackageAllowed(pkg)
            && canTrackForeground()) {
            return new PendingLaunch(pkg, wall);
        }
        return null;
    }

    public boolean canTrackForeground() {
        return FocusAccessibilityService.isConnected() || FocusGuardSystemHelper.hasUsageStatsPermission(ctx);
    }

    public void onAccessibilityPackage(String pkg, String cls) {
        this.a11ySnapshot = new A11ySnapshot(
            pkg == null ? "" : pkg,
            cls == null ? "" : cls,
            System.currentTimeMillis()
        );
    }

    private void clearAccessibility() {
        this.a11ySnapshot = A11ySnapshot.EMPTY;
    }

    public String getCurrentPackage() {
        return lastExternalState.packageName;
    }

    /** 双引擎判定：无障碍实时推送优先，其次 UsageEvents + UsageStats 增量滑动扫描 */
    public EvalResult evaluate(FocusGuardConfig cfg, long nowWall, long nowElapsed) {
        if (cfg.allowedPackages.isEmpty()) {
            return new EvalResult(false, false, "", 0L);
        }
        A11ySnapshot snap = this.a11ySnapshot;
        if (FocusAccessibilityService.isConnected() && !snap.pkg.isEmpty()) {
            lastExternalState = new FocusGuardSystemHelper.ForegroundAppState(
                snap.pkg,
                snap.cls,
                true,
                snap.eventWallMs,
                0L,
                nowWall
            );
        } else if (FocusGuardSystemHelper.hasUsageStatsPermission(ctx)) {
            lastExternalState = FocusGuardSystemHelper.detectExternalForeground(
                ctx,
                leaveWindowStartWallMs,
                nowWall,
                lastExternalState
            );
        } else {
            return new EvalResult(false, false, "", 0L);
        }

        if (!lastExternalState.isEmpty() && cfg.isPackageAllowed(lastExternalState.packageName, lastExternalState.className)) {
            if (!lastExternalState.confirmedBySystem
                && allowedUnconfirmedUntilElapsedMs > 0L
                && nowElapsed > allowedUnconfirmedUntilElapsedMs) {
                // 超过 8 秒仍未证实白名单应用在前台，自动回退避免永久放水
                lastExternalState = FocusGuardSystemHelper.ForegroundAppState.EMPTY;
                return new EvalResult(true, false, "", nowWall);
            }
            if (lastExternalState.confirmedBySystem) {
                allowedUnconfirmedUntilElapsedMs = 0L;
            }
            return new EvalResult(true, true, lastExternalState.packageName, lastExternalState.eventWallMs);
        }
        return new EvalResult(true, false, lastExternalState.packageName, lastExternalState.eventWallMs);
    }
}
