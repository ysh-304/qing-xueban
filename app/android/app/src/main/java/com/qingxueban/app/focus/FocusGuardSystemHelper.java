package com.qingxueban.app.focus;

import android.Manifest;
import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.os.Build;
import android.os.PowerManager;
import android.os.Process;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.util.TypedValue;

import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

/** 集中封装权限检查、亮屏/通话检测、震动与白名单前台应用精准识别 */
public final class FocusGuardSystemHelper {
    private static final long PAUSE_CONFIRM_MS = 1_500L;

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

    public static boolean isScreenInteractive(Context ctx) {
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        return pm == null || pm.isInteractive();
    }

    public static boolean isPhoneCallActive(Context ctx) {
        try {
            AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return false;
            int mode = am.getMode();
            return mode == AudioManager.MODE_RINGTONE
                || mode == AudioManager.MODE_IN_CALL
                || mode == AudioManager.MODE_IN_COMMUNICATION;
        } catch (Exception ignored) {
            return false;
        }
    }

    /**
     * 仅扫描 sinceWallMs 之后的新前台/后台事件，跳过自身包名与 systemui，
     * 杜绝切去桌面时读到旧的「仍在轻学伴」历史事件造成永不锁机。
     */
    public static String detectExternalForegroundPackage(
        Context ctx,
        long sinceWallMs,
        long nowWallMs,
        String prevPkg
    ) {
        try {
            UsageStatsManager usm = (UsageStatsManager) ctx.getSystemService(Context.USAGE_STATS_SERVICE);
            if (usm == null) return prevPkg;

            long queryStart = Math.max(sinceWallMs, nowWallMs - 60_000L);
            UsageEvents events = usm.queryEvents(queryStart, nowWallMs);
            if (events == null) return prevPkg;

            String selfPkg = ctx.getPackageName();
            UsageEvents.Event event = new UsageEvents.Event();
            String activePkg = prevPkg == null ? "" : prevPkg;
            long activePausedAtMs = 0L;
            boolean sawRelevantEvent = false;

            int resumeType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? UsageEvents.Event.ACTIVITY_RESUMED
                : UsageEvents.Event.MOVE_TO_FOREGROUND;
            int pauseType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? UsageEvents.Event.ACTIVITY_PAUSED
                : UsageEvents.Event.MOVE_TO_BACKGROUND;

            while (events.hasNextEvent()) {
                events.getNextEvent(event);
                if (event.getTimeStamp() <= sinceWallMs) continue;
                String pkg = event.getPackageName();
                if (pkg == null || pkg.isEmpty() || "com.android.systemui".equals(pkg) || selfPkg.equals(pkg)) {
                    continue;
                }
                int type = event.getEventType();
                if (type == resumeType || type == UsageEvents.Event.MOVE_TO_FOREGROUND) {
                    activePkg = pkg;
                    activePausedAtMs = 0L;
                    sawRelevantEvent = true;
                } else if ((type == pauseType || type == UsageEvents.Event.MOVE_TO_BACKGROUND) && pkg.equals(activePkg)) {
                    activePausedAtMs = event.getTimeStamp();
                    sawRelevantEvent = true;
                }
            }

            if (!sawRelevantEvent) {
                return prevPkg == null ? "" : prevPkg;
            }
            if (activePausedAtMs > 0L && nowWallMs - activePausedAtMs >= PAUSE_CONFIRM_MS) {
                return "";
            }
            return activePkg;
        } catch (Exception ignored) {
            return prevPkg == null ? "" : prevPkg;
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
