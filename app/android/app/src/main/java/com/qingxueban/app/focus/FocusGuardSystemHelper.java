package com.qingxueban.app.focus;

import android.Manifest;
import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.os.Build;
import android.os.PowerManager;
import android.os.Process;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.TypedValue;

import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import java.util.List;
import java.util.Locale;

/** 集中封装权限检查、亮屏/通话检测、震动与白名单前台应用精准识别 */
public final class FocusGuardSystemHelper {
    private static final long PAUSE_CONFIRM_MS = 800L;
    private static final long FALLBACK_QUERY_INTERVAL_MS = 2_000L;
    private static volatile long sLastUsageStatsFallbackElapsedMs = 0L;

    public static final class ForegroundAppState {
        public static final ForegroundAppState EMPTY = new ForegroundAppState("", "", false, 0L, 0L, 0L);

        public final String packageName;
        public final String className;
        public final boolean confirmedBySystem;
        public final long eventWallMs;
        public final long pausedAtWallMs;
        public final long scannedUntilWallMs;

        public ForegroundAppState(String packageName, String className) {
            this(packageName, className, false, 0L, 0L, 0L);
        }

        public ForegroundAppState(String packageName, String className, boolean confirmedBySystem) {
            this(packageName, className, confirmedBySystem, 0L, 0L, 0L);
        }

        public ForegroundAppState(
            String packageName,
            String className,
            boolean confirmedBySystem,
            long eventWallMs,
            long pausedAtWallMs,
            long scannedUntilWallMs
        ) {
            this.packageName = packageName == null ? "" : packageName;
            this.className = className == null ? "" : className;
            this.confirmedBySystem = confirmedBySystem;
            this.eventWallMs = eventWallMs;
            this.pausedAtWallMs = pausedAtWallMs;
            this.scannedUntilWallMs = scannedUntilWallMs;
        }

        public boolean isEmpty() {
            return packageName.isEmpty();
        }
    }

    private FocusGuardSystemHelper() {}

    public static boolean hasNotificationPermission(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        }
        return NotificationManagerCompat.from(ctx).areNotificationsEnabled();
    }

    public static boolean hasOverlayPermission(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return Settings.canDrawOverlays(ctx);
        }
        return true;
    }

    public static boolean hasUsageStatsPermission(Context ctx) {
        try {
            AppOpsManager appOps = (AppOpsManager) ctx.getSystemService(Context.APP_OPS_SERVICE);
            if (appOps == null) return false;
            int mode;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                mode = appOps.unsafeCheckOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    ctx.getPackageName()
                );
            } else {
                //noinspection deprecation
                mode = appOps.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    ctx.getPackageName()
                );
            }
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Exception ignored) {
            return false;
        }
    }

    public static boolean isIgnoringBatteryOptimizations(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        try {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        } catch (Exception ignored) {
            return false;
        }
    }

    public static boolean isAccessibilityGuardEnabled(Context ctx) {
        if (FocusAccessibilityService.isConnected()) return true;
        try {
            String enabled = Settings.Secure.getString(
                ctx.getContentResolver(),
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            );
            if (TextUtils.isEmpty(enabled)) return false;
            String pkg = ctx.getPackageName();
            String fullName = pkg + "/" + FocusAccessibilityService.class.getName();
            String shortName = pkg + "/.focus.FocusAccessibilityService";
            return enabled.contains(fullName) || enabled.contains(shortName);
        } catch (Exception ignored) {
            return false;
        }
    }

    public static boolean isXiaomiDevice() {
        String info = (Build.MANUFACTURER + " " + Build.BRAND).toLowerCase(Locale.US);
        return info.contains("xiaomi") || info.contains("redmi") || info.contains("poco");
    }

    public static boolean isScreenInteractive(Context ctx) {
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        return pm == null || pm.isInteractive();
    }

    public static boolean isPhoneCallActive(Context ctx) {
        try {
            AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return false;
            int mode = am.getMode();
            // 仅豁免真实电话振铃与通话，防止微信语音/开麦游戏永久绕过锁机
            return mode == AudioManager.MODE_RINGTONE || mode == AudioManager.MODE_IN_CALL;
        } catch (Exception ignored) {
            return false;
        }
    }

    /**
     * 增量滑动窗口扫描前台/后台事件（仅查上次游标附近约 1.2s+ 增量区间），
     * 遇自身包名回前台立即清零，按 Activity 类名匹配暂停事件并回传真实变化时间戳。
     */
    public static ForegroundAppState detectExternalForeground(
        Context ctx,
        long sinceWallMs,
        long nowWallMs,
        ForegroundAppState prevState
    ) {
        ForegroundAppState fallback = prevState == null ? ForegroundAppState.EMPTY : prevState;
        try {
            UsageStatsManager usm = (UsageStatsManager) ctx.getSystemService(Context.USAGE_STATS_SERVICE);
            if (usm == null) return fallback;

            long safeSince = (sinceWallMs > 0L && sinceWallMs <= nowWallMs)
                ? sinceWallMs
                : Math.max(0L, nowWallMs - 60_000L);
            long cursorStart = fallback.scannedUntilWallMs > 0L
                ? Math.max(safeSince, fallback.scannedUntilWallMs - 1_200L)
                : safeSince;
            long queryStart = Math.max(cursorStart, Math.max(0L, nowWallMs - 60_000L));
            UsageEvents events = usm.queryEvents(queryStart, nowWallMs + 1_500L);
            if (events == null) return fallback;

            String selfPkg = ctx.getPackageName();
            UsageEvents.Event event = new UsageEvents.Event();
            String activePkg = fallback.packageName;
            String activeClass = fallback.className;
            long activePausedAtMs = fallback.pausedAtWallMs;
            long latestEventWallMs = fallback.eventWallMs;
            boolean sawRelevantEvent = false;

            int resumeType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? UsageEvents.Event.ACTIVITY_RESUMED
                : UsageEvents.Event.MOVE_TO_FOREGROUND;
            int pauseType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? UsageEvents.Event.ACTIVITY_PAUSED
                : UsageEvents.Event.MOVE_TO_BACKGROUND;

            while (events.hasNextEvent()) {
                events.getNextEvent(event);
                if (event.getTimeStamp() < safeSince) continue;
                String pkg = event.getPackageName();
                if (pkg == null || pkg.isEmpty() || "com.android.systemui".equals(pkg)) {
                    continue;
                }
                int type = event.getEventType();
                boolean isResume = (type == resumeType || type == UsageEvents.Event.MOVE_TO_FOREGROUND);
                boolean isStopped = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    && type == UsageEvents.Event.ACTIVITY_STOPPED;
                boolean isPause = (type == pauseType || type == UsageEvents.Event.MOVE_TO_BACKGROUND || isStopped);

                if (selfPkg.equals(pkg)) {
                    if (isResume) {
                        activePkg = "";
                        activeClass = "";
                        activePausedAtMs = 0L;
                        latestEventWallMs = event.getTimeStamp();
                        sawRelevantEvent = true;
                    }
                    continue;
                }

                String cls = event.getClassName() == null ? "" : event.getClassName();
                if (isResume) {
                    activePkg = pkg;
                    activeClass = cls;
                    activePausedAtMs = 0L;
                    latestEventWallMs = event.getTimeStamp();
                    sawRelevantEvent = true;
                } else if (isPause && pkg.equals(activePkg)) {
                    if (activeClass.isEmpty() || cls.isEmpty() || cls.equals(activeClass)) {
                        activePausedAtMs = event.getTimeStamp();
                        latestEventWallMs = event.getTimeStamp();
                        sawRelevantEvent = true;
                    }
                }
            }

            if (!sawRelevantEvent) {
                if (activePausedAtMs > 0L && nowWallMs - activePausedAtMs >= PAUSE_CONFIRM_MS) {
                    return new ForegroundAppState("", "", true, activePausedAtMs, 0L, nowWallMs);
                }
                long nowElapsed = SystemClock.elapsedRealtime();
                if (nowElapsed - sLastUsageStatsFallbackElapsedMs >= FALLBACK_QUERY_INTERVAL_MS) {
                    sLastUsageStatsFallbackElapsedMs = nowElapsed;
                    UsageHit fallbackHit = detectByUsageStatsFallback(usm, selfPkg, queryStart, nowWallMs);
                    if (!fallbackHit.pkg.isEmpty()
                        && (!fallback.confirmedBySystem || !fallbackHit.pkg.equals(fallback.packageName))) {
                        return new ForegroundAppState(fallbackHit.pkg, "", true, fallbackHit.timeMs, 0L, nowWallMs);
                    }
                }
                return new ForegroundAppState(
                    fallback.packageName,
                    fallback.className,
                    fallback.confirmedBySystem,
                    fallback.eventWallMs,
                    fallback.pausedAtWallMs,
                    nowWallMs
                );
            }
            if (activePausedAtMs > 0L && nowWallMs - activePausedAtMs >= PAUSE_CONFIRM_MS) {
                return new ForegroundAppState("", "", true, activePausedAtMs, 0L, nowWallMs);
            }
            if (activePkg.isEmpty()) {
                return new ForegroundAppState("", "", true, latestEventWallMs, 0L, nowWallMs);
            }
            return new ForegroundAppState(activePkg, activeClass, true, latestEventWallMs, activePausedAtMs, nowWallMs);
        } catch (Exception ignored) {
            return fallback;
        }
    }

    private static final class UsageHit {
        final String pkg;
        final long timeMs;
        UsageHit(String pkg, long timeMs) {
            this.pkg = pkg;
            this.timeMs = timeMs;
        }
    }

    private static UsageHit detectByUsageStatsFallback(
        UsageStatsManager usm,
        String selfPkg,
        long queryStart,
        long nowWallMs
    ) {
        try {
            List<UsageStats> stats = usm.queryUsageStats(
                UsageStatsManager.INTERVAL_BEST,
                Math.max(0L, queryStart - 5_000L),
                nowWallMs + 1_500L
            );
            if (stats == null || stats.isEmpty()) return new UsageHit("", 0L);
            String bestPkg = "";
            long bestTime = 0L;
            for (UsageStats s : stats) {
                if (s == null) continue;
                String pkg = s.getPackageName();
                if (pkg == null || pkg.isEmpty() || selfPkg.equals(pkg) || "com.android.systemui".equals(pkg)) {
                    continue;
                }
                long lastUsed = s.getLastTimeUsed();
                if (lastUsed >= queryStart && lastUsed <= nowWallMs + 1_500L && lastUsed > bestTime) {
                    bestTime = lastUsed;
                    bestPkg = pkg;
                }
            }
            return new UsageHit(bestPkg, bestTime);
        } catch (Exception ignored) {
            return new UsageHit("", 0L);
        }
    }

    public static void vibratePattern(Context ctx, long[] pattern) {
        try {
            Vibrator vib = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
            if (vib == null || !vib.hasVibrator()) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vib.vibrate(VibrationEffect.createWaveform(pattern, -1));
            } else {
                //noinspection deprecation
                vib.vibrate(pattern, -1);
            }
        } catch (Exception ignored) {
        }
    }

    public static int dpToPx(Context ctx, int dp) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            dp,
            ctx.getResources().getDisplayMetrics()
        ));
    }
}
