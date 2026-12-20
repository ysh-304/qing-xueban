package com.qingxueban.app.focus;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.util.Log;

import androidx.core.app.NotificationCompat;

import com.qingxueban.app.MainActivity;

/** 使用系统级 Chronometer + 立即显示策略驱动通知栏实时倒计时，避免延迟与限流 */
public class FocusNotificationManager {
    private static final String TAG = "FocusNotifMgr";
    public static final String CHANNEL_ONGOING = "qxb_focus_ongoing";
    public static final String CHANNEL_ALERT = "qxb_focus_alert";
    public static final int NOTIF_ID_ONGOING = 4101;
    public static final int NOTIF_ID_ALERT = 4102;

    private final Context ctx;
    private final NotificationManager notificationManager;
    private String lastOngoingSignature = "";

    public FocusNotificationManager(Context ctx) {
        this.ctx = ctx;
        this.notificationManager = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        createChannels();
    }

    public void createChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || notificationManager == null) return;
        try {
            NotificationChannel ongoing = new NotificationChannel(
                CHANNEL_ONGOING,
                "专注计时常驻提醒",
                NotificationManager.IMPORTANCE_LOW
            );
            ongoing.setDescription("专注期间在通知栏使用系统时钟实时显示剩余时间");
            notificationManager.createNotificationChannel(ongoing);

            NotificationChannel alert = new NotificationChannel(
                CHANNEL_ALERT,
                "严格专注分心预警",
                NotificationManager.IMPORTANCE_HIGH
            );
            alert.setDescription("切出专注超过宽限时间时发出悬浮横幅、震动与提示音");
            alert.enableVibration(true);
            Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                .build();
            alert.setSound(soundUri, attrs);
            notificationManager.createNotificationChannel(alert);
        } catch (Throwable t) {
            Log.e(TAG, "创建通知渠道异常", t);
        }
    }

    public Notification buildAndMarkOngoing(FocusGuardConfig cfg, String statusText) {
        lastOngoingSignature = makeSignature(cfg, statusText);
        return buildOngoingNotification(cfg, statusText);
    }

    public Notification buildOngoingNotification(FocusGuardConfig cfg, String statusText) {
        PendingIntent pi = buildAppIntent(4108, Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        String ongoingTitle = cfg.forceLock
            ? "轻学伴 · 强制锁机守护中"
            : (cfg.strictMode ? "轻学伴 · 严格专注守护中" : "轻学伴 · 计时进行中");
        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL_ONGOING)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(ongoingTitle)
            .setContentText(statusText)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            // 消除 Android 12~15 默认延迟展示导致开始专注后 1~10 秒才出现通知
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(pi);

        if (!cfg.isPaused && cfg.endAtMs > 0L) {
            builder.setShowWhen(true).setWhen(cfg.endAtMs).setUsesChronometer(true);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                builder.setChronometerCountDown(true);
            }
        } else if (!cfg.isPaused && cfg.startedAtMs > 0L) {
            builder.setShowWhen(true).setWhen(cfg.startedAtMs).setUsesChronometer(true);
        } else {
            builder.setShowWhen(false).setUsesChronometer(false);
        }
        return builder.build();
    }

    /** 仅当关键状态变化时刷新常驻通知，彻底告别每秒 notify 限流 */
    public void updateOngoingIfChanged(FocusGuardConfig cfg, String statusText) {
        String sig = makeSignature(cfg, statusText);
        if (sig.equals(lastOngoingSignature)) return;
        lastOngoingSignature = sig;
        try {
            if (notificationManager != null) {
                notificationManager.notify(NOTIF_ID_ONGOING, buildOngoingNotification(cfg, statusText));
            }
        } catch (Throwable t) {
            Log.e(TAG, "刷新常驻通知失败", t);
        }
    }

    public void resetOngoingCache() {
        lastOngoingSignature = "";
    }

    public void sendDistractionAlert(FocusGuardConfig cfg, long leftSeconds, boolean firstAlert) {
        try {
            if (cfg.vibrateEnabled) {
                FocusGuardSystemHelper.vibratePattern(ctx, new long[]{0, 180, 90, 180, 90, 260});
            }
            if (notificationManager == null) return;
            PendingIntent pi = buildAppIntent(
                4109,
                Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            );
            String title = cfg.forceLock
                ? "专注强制锁机已触发"
                : (firstAlert ? "分心预警：请立即回到轻学伴！" : "仍在离开专注中，快回来吧");
            String body = "你已亮屏离开「" + cfg.taskTitle + "」" + leftSeconds + " 秒，点击立刻回到计时器。";

            NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL_ALERT)
                .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setAutoCancel(true)
                .setOnlyAlertOnce(false)
                .setContentIntent(pi);

            if (cfg.soundEnabled) {
                builder.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION));
            }
            if (cfg.vibrateEnabled) {
                builder.setVibrate(new long[]{0, 200, 100, 200});
            }
            notificationManager.notify(NOTIF_ID_ALERT, builder.build());
        } catch (Throwable t) {
            Log.e(TAG, "发送分心预警通知失败", t);
        }
    }

    public void sendCompletionNotification(FocusGuardConfig cfg) {
        try {
            if (cfg.vibrateEnabled) {
                FocusGuardSystemHelper.vibratePattern(ctx, new long[]{0, 160, 80, 160});
            }
            if (notificationManager == null) return;
            PendingIntent pi = buildAppIntent(4110, Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            boolean isBreak = cfg.taskTitle != null && cfg.taskTitle.contains("休息");
            String doneTitle = cfg.forceLock
                ? "专注已完成，已自动解锁"
                : (isBreak ? "休息时间结束" : "专注计时已完成");
            String doneBody = isBreak
                ? "短暂休息已结束，随时开启下一轮专注吧。"
                : "「" + cfg.taskTitle + "」到点啦，回来记录心得或休息一下吧。";
            Notification notif = new NotificationCompat.Builder(ctx, CHANNEL_ALERT)
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle(doneTitle)
                .setContentText(doneBody)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build();
            notificationManager.notify(NOTIF_ID_ALERT, notif);
        } catch (Throwable t) {
            Log.e(TAG, "发送完成通知失败", t);
        }
    }

    public void cancelAlert() {
        try {
            if (notificationManager != null) notificationManager.cancel(NOTIF_ID_ALERT);
        } catch (Throwable ignored) {
        }
    }

    private String makeSignature(FocusGuardConfig cfg, String statusText) {
        return cfg.sessionId + "|" + cfg.strictMode + "|" + cfg.forceLock + "|" + cfg.isPaused + "|" + cfg.endAtMs + "|" + statusText;
    }

    private PendingIntent buildAppIntent(int requestCode, int flags) {
        Intent openIntent = new Intent(ctx, MainActivity.class);
        openIntent.setFlags(flags);
        int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_UPDATE_CURRENT;
        return PendingIntent.getActivity(ctx, requestCode, openIntent, piFlags);
    }
}
