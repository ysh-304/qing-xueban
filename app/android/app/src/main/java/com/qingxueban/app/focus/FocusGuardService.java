package com.qingxueban.app.focus;

import android.app.AppOpsManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.Process;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.LayoutInflater;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.app.NotificationCompat;

import com.qingxueban.app.MainActivity;
import com.qingxueban.app.R;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

public class FocusGuardService extends Service {
    public static final String ACTION_START = "com.qingxueban.app.focus.START";
    public static final String ACTION_PAUSE = "com.qingxueban.app.focus.PAUSE";
    public static final String ACTION_RESUME = "com.qingxueban.app.focus.RESUME";
    public static final String ACTION_STOP = "com.qingxueban.app.focus.STOP";
    public static final String ACTION_APP_FOREGROUND = "com.qingxueban.app.focus.FG";
    public static final String ACTION_APP_BACKGROUND = "com.qingxueban.app.focus.BG";

    public static final String EXTRA_SESSION_ID = "sessionId";
    public static final String EXTRA_TASK_TITLE = "taskTitle";
    public static final String EXTRA_END_AT_MS = "endAtMs";
    public static final String EXTRA_STRICT_MODE = "strictMode";
    public static final String EXTRA_FORCE_LOCK = "forceLock";
    public static final String EXTRA_LEAVE_GRACE_SEC = "leaveGraceSec";
    public static final String EXTRA_LOCK_PIN = "lockPin";
    public static final String EXTRA_PIN_MODE = "pinMode";
    public static final String EXTRA_LOCK_MOTTO = "lockMotto";
    public static final String EXTRA_ALLOWED_PACKAGES = "allowedPackages";
    public static final String EXTRA_ALLOWED_APP_NAMES = "allowedAppNames";
    public static final String EXTRA_SOUND_ENABLED = "soundEnabled";
    public static final String EXTRA_VIBRATE_ENABLED = "vibrateEnabled";

    private static final String DEFAULT_LOCK_MOTTO = "此刻稳住心神，离目标就更近一步";

    public static final String PREFS_NAME = "qxb_focus_guard_prefs";
    public static final String KEY_DISTRACTION_COUNT = "distractionCount";
    public static final String KEY_DISTRACTION_TOTAL_MS = "distractionTotalMs";
    public static final String KEY_UNLOCKED_EARLY = "unlockedEarlyByPin";
    public static final String KEY_SESSION_ID = "lastSessionId";

    private static final String CHANNEL_ONGOING = "qxb_focus_ongoing";
    private static final String CHANNEL_ALERT = "qxb_focus_alert";
    private static final int NOTIF_ID_ONGOING = 4101;
    private static final int NOTIF_ID_ALERT = 4102;
    private static final long REPEAT_ALERT_INTERVAL_MS = 15_000L;

    private static volatile boolean sGuardActive = false;

    public static boolean isGuardActive() {
        return sGuardActive;
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean isRunning = false;
    private boolean isPaused = false;
    private String sessionId = "";
    private String taskTitle = "专注学习";
    private long endAtMs = 0L;
    private boolean strictMode = true;
    private boolean forceLock = false;
    private int leaveGraceSec = 20;
    private String lockPin = "";
    private String pinMode = "custom";
    private String lockMotto = DEFAULT_LOCK_MOTTO;
    private final Set<String> allowedPackages = new HashSet<>();
    private final List<String> allowedPkgList = new ArrayList<>();
    private final List<String> allowedNameList = new ArrayList<>();
    private String lastKnownForegroundPkg = "";
    private boolean inAllowedApp = false;
    private boolean soundEnabled = true;
    private boolean vibrateEnabled = true;

    private boolean inForeground = true;
    private long leftInteractiveAtMs = 0L;
    private boolean alertedThisLeave = false;
    private long lastAlertAtMs = 0L;
    private int distractionCount = 0;
    private long distractionTotalMs = 0L;
    private boolean unlockedEarlyByPin = false;

    private WindowManager windowManager;
    private FrameLayout overlayRoot;
    private TextView overlayCountdownText;
    private TextView overlayPinDisplay;
    private TextView overlayPinError;
    private View overlayMainPanel;
    private View overlayPinPanel;
    private final StringBuilder pinInput = new StringBuilder();

    private final Runnable tickRunnable = new Runnable() {
        @Override
        public void run() {
            if (!isRunning) return;
            onTick();
            handler.postDelayed(this, 1000L);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        createNotificationChannels();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getAction() == null) return START_STICKY;
        String action = intent.getAction();

        if (ACTION_START.equals(action)) {
            sessionId = safeStr(intent.getStringExtra(EXTRA_SESSION_ID), "");
            taskTitle = safeStr(intent.getStringExtra(EXTRA_TASK_TITLE), "专注学习");
            endAtMs = intent.getLongExtra(EXTRA_END_AT_MS, 0L);
            strictMode = intent.getBooleanExtra(EXTRA_STRICT_MODE, true);
            forceLock = intent.getBooleanExtra(EXTRA_FORCE_LOCK, false);
            leaveGraceSec = Math.max(5, intent.getIntExtra(EXTRA_LEAVE_GRACE_SEC, 20));
            lockPin = safeStr(intent.getStringExtra(EXTRA_LOCK_PIN), "");
            pinMode = safeStr(intent.getStringExtra(EXTRA_PIN_MODE), "custom");
            lockMotto = safeStr(intent.getStringExtra(EXTRA_LOCK_MOTTO), DEFAULT_LOCK_MOTTO);
            allowedPackages.clear();
            allowedPkgList.clear();
            allowedNameList.clear();
            String[] pkgs = intent.getStringArrayExtra(EXTRA_ALLOWED_PACKAGES);
            String[] names = intent.getStringArrayExtra(EXTRA_ALLOWED_APP_NAMES);
            if (pkgs != null) {
                for (int i = 0; i < pkgs.length; i++) {
                    String p = pkgs[i] == null ? "" : pkgs[i].trim();
                    if (p.isEmpty() || allowedPackages.contains(p)) continue;
                    allowedPackages.add(p);
                    allowedPkgList.add(p);
                    String n = (names != null && i < names.length && names[i] != null && !names[i].trim().isEmpty())
                        ? names[i].trim()
                        : p;
                    allowedNameList.add(n);
                }
            }
            lastKnownForegroundPkg = getPackageName();
            inAllowedApp = false;
            soundEnabled = intent.getBooleanExtra(EXTRA_SOUND_ENABLED, true);
            vibrateEnabled = intent.getBooleanExtra(EXTRA_VIBRATE_ENABLED, true);

            isRunning = true;
            isPaused = false;
            inForeground = true;
            leftInteractiveAtMs = 0L;
            alertedThisLeave = false;
            lastAlertAtMs = 0L;
            distractionCount = 0;
            distractionTotalMs = 0L;
            unlockedEarlyByPin = false;
            sGuardActive = true;
            persistStats();

            startAsForeground(buildOngoingNotification("专注进行中 · " + taskTitle));
            handler.removeCallbacks(tickRunnable);
            handler.postDelayed(tickRunnable, 1000L);
        } else if (ACTION_PAUSE.equals(action)) {
            isPaused = true;
            leftInteractiveAtMs = 0L;
            alertedThisLeave = false;
            hideLockOverlay();
            cancelAlertNotification();
            updateOngoingNotification("已暂停 · " + taskTitle);
        } else if (ACTION_RESUME.equals(action)) {
            isPaused = false;
            long newEndAt = intent.getLongExtra(EXTRA_END_AT_MS, endAtMs);
            if (newEndAt > 0) endAtMs = newEndAt;
            updateOngoingNotification("专注进行中 · " + taskTitle);
        } else if (ACTION_APP_FOREGROUND.equals(action)) {
            inForeground = true;
            inAllowedApp = false;
            lastKnownForegroundPkg = getPackageName();
            long now = System.currentTimeMillis();
            if (leftInteractiveAtMs > 0L) {
                long leftMs = Math.max(0L, now - leftInteractiveAtMs);
                if (alertedThisLeave) {
                    distractionTotalMs += leftMs;
                    persistStats();
                }
                leftInteractiveAtMs = 0L;
            }
            alertedThisLeave = false;
            hideLockOverlay();
            cancelAlertNotification();
        } else if (ACTION_APP_BACKGROUND.equals(action)) {
            inForeground = false;
            if (isScreenInteractive()) {
                leftInteractiveAtMs = System.currentTimeMillis();
                alertedThisLeave = false;
            }
        } else if (ACTION_STOP.equals(action)) {
            stopGuardCleanly();
        }

        return START_NOT_STICKY;
    }

    private void onTick() {
        long now = System.currentTimeMillis();

        // 防误锁绝对兜底：倒计时到点自动撤掉锁屏罩并提醒完成
        if (!isPaused && endAtMs > 0L && now >= endAtMs) {
            hideLockOverlay();
            cancelAlertNotification();
            sendCompletionNotification();
            stopGuardCleanly();
            return;
        }

        String remainText = formatRemaining(now);
        if (!isPaused) {
            updateOngoingNotification("专注中 · " + remainText + " · " + taskTitle);
        }
        if (overlayCountdownText != null) {
            overlayCountdownText.setText(remainText);
        }

        if (isPaused || inForeground || (!strictMode && !forceLock)) {
            return;
        }

        // 熄屏写纸质题或闭目休息绝不误报分心
        if (!isScreenInteractive()) {
            leftInteractiveAtMs = 0L;
            alertedThisLeave = false;
            return;
        }

        // 来电响铃或通话中自动临时豁免，避免拦截接听电话
        if (isPhoneCallActive()) {
            hideLockOverlay();
            cancelAlertNotification();
            leftInteractiveAtMs = 0L;
            alertedThisLeave = false;
            return;
        }

        // 白名单应用智能放行（需使用情况访问权限）
        if (!allowedPackages.isEmpty() && hasUsageStatsPermission()) {
            String fgPkg = detectForegroundPackage(now);
            if (getPackageName().equals(fgPkg)) {
                inAllowedApp = false;
                leftInteractiveAtMs = 0L;
                alertedThisLeave = false;
                hideLockOverlay();
                cancelAlertNotification();
                return;
            }
            if (!fgPkg.isEmpty() && allowedPackages.contains(fgPkg)) {
                inAllowedApp = true;
                leftInteractiveAtMs = 0L;
                alertedThisLeave = false;
                hideLockOverlay();
                cancelAlertNotification();
                if (!isPaused) {
                    updateOngoingNotification("白名单应用放行中 · " + remainText);
                }
                return;
            }
            if (inAllowedApp) {
                inAllowedApp = false;
                leftInteractiveAtMs = now;
                alertedThisLeave = false;
                return;
            }
        }

        if (leftInteractiveAtMs == 0L) {
            leftInteractiveAtMs = now;
            return;
        }

        long elapsedLeaveMs = now - leftInteractiveAtMs;
        long graceMs = leaveGraceSec * 1000L;
        if (elapsedLeaveMs < graceMs) {
            return;
        }

        if (!alertedThisLeave) {
            alertedThisLeave = true;
            lastAlertAtMs = now;
            distractionCount += 1;
            persistStats();
            triggerDistractionAlert(elapsedLeaveMs / 1000L, true);
            if (forceLock && canDrawOverlays()) {
                showLockOverlay();
            }
        } else if (now - lastAlertAtMs >= REPEAT_ALERT_INTERVAL_MS) {
            lastAlertAtMs = now;
            if (forceLock && canDrawOverlays() && overlayRoot == null) {
                showLockOverlay();
            } else if (!forceLock) {
                triggerDistractionAlert(elapsedLeaveMs / 1000L, false);
            }
        }
    }

    private void triggerDistractionAlert(long leftSeconds, boolean firstAlert) {
        if (vibrateEnabled) {
            vibratePattern(new long[]{0, 180, 90, 180, 90, 260});
        }
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm == null) return;

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        PendingIntent pi = PendingIntent.getActivity(this, 4109, openIntent, immutableFlags());

        String title = forceLock ? "专注强制锁机已触发" : (firstAlert ? "分心预警：请立即回到轻学伴！" : "仍在离开专注中，快回来吧");
        String body = "你已亮屏离开「" + taskTitle + "」" + leftSeconds + " 秒，点击立刻回到计时器。";

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ALERT)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setAutoCancel(true)
            .setOnlyAlertOnce(false)
            .setContentIntent(pi);

        if (soundEnabled) {
            Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            builder.setSound(soundUri);
        }
        if (vibrateEnabled) {
            builder.setVibrate(new long[]{0, 200, 100, 200});
        }

        nm.notify(NOTIF_ID_ALERT, builder.build());
    }

    private void sendCompletionNotification() {
        if (vibrateEnabled) {
            vibratePattern(new long[]{0, 160, 80, 160});
        }
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm == null) return;

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 4110, openIntent, immutableFlags());

        Notification notif = new NotificationCompat.Builder(this, CHANNEL_ALERT)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("专注已完成，已自动解锁")
            .setContentText("「" + taskTitle + "」到点啦，回来记录心得或休息一下吧。")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build();
        nm.notify(NOTIF_ID_ALERT, notif);
    }

    private void showLockOverlay() {
        if (overlayRoot != null || windowManager == null) return;
        if (!canDrawOverlays()) return;

        try {
            FrameLayout container = new FrameLayout(this) {
                @Override
                public boolean dispatchKeyEvent(KeyEvent event) {
                    if (event.getKeyCode() == KeyEvent.KEYCODE_BACK || event.getKeyCode() == KeyEvent.KEYCODE_MENU) {
                        return true;
                    }
                    return super.dispatchKeyEvent(event);
                }
            };

            View content = LayoutInflater.from(this).inflate(R.layout.overlay_focus_lock, container, false);
            container.addView(content);

            TextView tvMotto = content.findViewById(R.id.lock_motto_text);
            TextView tvTitle = content.findViewById(R.id.lock_task_title);
            overlayCountdownText = content.findViewById(R.id.lock_countdown_text);
            overlayMainPanel = content.findViewById(R.id.lock_main_panel);
            overlayPinPanel = content.findViewById(R.id.lock_pin_panel);
            TextView tvPinHint = content.findViewById(R.id.lock_pin_hint);
            overlayPinDisplay = content.findViewById(R.id.lock_pin_display);
            overlayPinError = content.findViewById(R.id.lock_pin_error);
            View allowedSection = content.findViewById(R.id.lock_allowed_apps_section);
            LinearLayout allowedContainer = content.findViewById(R.id.lock_allowed_apps_container);

            tvMotto.setText(lockMotto);
            tvTitle.setText("专注期间已锁定手机 · " + taskTitle);
            overlayCountdownText.setText(formatRemaining(System.currentTimeMillis()));

            if (allowedSection != null && allowedContainer != null) {
                allowedContainer.removeAllViews();
                if (!allowedPkgList.isEmpty()) {
                    allowedSection.setVisibility(View.VISIBLE);
                    int padH = dpToPx(14);
                    int padV = dpToPx(8);
                    int marginR = dpToPx(8);
                    for (int i = 0; i < allowedPkgList.size(); i++) {
                        final String pkg = allowedPkgList.get(i);
                        final String label = allowedNameList.get(i);
                        TextView btn = new TextView(this);
                        btn.setText(label);
                        btn.setTextColor(Color.parseColor("#E0F2FE"));
                        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
                        btn.setBackgroundResource(R.drawable.focus_lock_secondary_btn);
                        btn.setPadding(padH, padV, padH, padV);
                        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.WRAP_CONTENT,
                            LinearLayout.LayoutParams.WRAP_CONTENT
                        );
                        lp.setMargins(0, 0, marginR, 0);
                        btn.setLayoutParams(lp);
                        btn.setOnClickListener(v -> launchAllowedAppFromOverlay(pkg));
                        allowedContainer.addView(btn);
                    }
                } else {
                    allowedSection.setVisibility(View.GONE);
                }
            }
            if ("random".equals(pinMode) && !lockPin.isEmpty()) {
                tvPinHint.setText("请手动逐位输入本次防冲动口令：" + lockPin + "\n（不支持指纹与面容）");
            } else {
                tvPinHint.setText("请输入预设的 4~6 位专注锁屏密码\n（不支持指纹与面容）");
            }

            pinInput.setLength(0);
            refreshPinDisplay();

            content.findViewById(R.id.lock_btn_back_app).setOnClickListener(v -> returnToMainApp());
            content.findViewById(R.id.lock_btn_open_pin).setOnClickListener(v -> {
                pinInput.setLength(0);
                overlayPinError.setText("");
                refreshPinDisplay();
                overlayMainPanel.setVisibility(View.GONE);
                overlayPinPanel.setVisibility(View.VISIBLE);
            });
            content.findViewById(R.id.lock_pin_cancel).setOnClickListener(v -> {
                overlayPinPanel.setVisibility(View.GONE);
                overlayMainPanel.setVisibility(View.VISIBLE);
            });
            content.findViewById(R.id.lock_pin_confirm).setOnClickListener(v -> verifyOverlayPin());

            int[] digitIds = new int[]{
                R.id.pin_key_0, R.id.pin_key_1, R.id.pin_key_2, R.id.pin_key_3, R.id.pin_key_4,
                R.id.pin_key_5, R.id.pin_key_6, R.id.pin_key_7, R.id.pin_key_8, R.id.pin_key_9
            };
            for (int i = 0; i < digitIds.length; i++) {
                final String digit = String.valueOf(i);
                content.findViewById(digitIds[i]).setOnClickListener(v -> {
                    if (pinInput.length() < 6) {
                        pinInput.append(digit);
                        overlayPinError.setText("");
                        refreshPinDisplay();
                    }
                });
            }
            content.findViewById(R.id.pin_key_clear).setOnClickListener(v -> {
                pinInput.setLength(0);
                overlayPinError.setText("");
                refreshPinDisplay();
            });
            content.findViewById(R.id.pin_key_del).setOnClickListener(v -> {
                if (pinInput.length() > 0) {
                    pinInput.deleteCharAt(pinInput.length() - 1);
                    refreshPinDisplay();
                }
            });

            int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

            WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                type,
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
                PixelFormat.TRANSLUCENT
            );
            params.gravity = Gravity.CENTER;

            windowManager.addView(container, params);
            overlayRoot = container;
        } catch (Exception ignored) {
            overlayRoot = null;
        }
    }

    private void refreshPinDisplay() {
        if (overlayPinDisplay == null) return;
        StringBuilder dots = new StringBuilder();
        for (int i = 0; i < pinInput.length(); i++) {
            dots.append('●');
        }
        overlayPinDisplay.setText(dots.toString());
    }

    private void verifyOverlayPin() {
        String entered = pinInput.toString();
        if (lockPin.isEmpty() || lockPin.equals(entered)) {
            unlockedEarlyByPin = true;
            persistStats();
            hideLockOverlay();
            cancelAlertNotification();
            returnToMainApp();
            stopGuardCleanly();
        } else {
            pinInput.setLength(0);
            refreshPinDisplay();
            if (overlayPinError != null) {
                overlayPinError.setText("密码错误，请重新输入（不支持指纹/面容）");
            }
            vibratePattern(new long[]{0, 120});
        }
    }

    private void hideLockOverlay() {
        if (overlayRoot != null && windowManager != null) {
            try {
                windowManager.removeView(overlayRoot);
            } catch (Exception ignored) {
            }
            overlayRoot = null;
            overlayCountdownText = null;
            overlayPinDisplay = null;
            overlayPinError = null;
            overlayMainPanel = null;
            overlayPinPanel = null;
        }
    }

    private void returnToMainApp() {
        hideLockOverlay();
        Intent intent = new Intent(this, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        startActivity(intent);
    }

    private void stopGuardCleanly() {
        isRunning = false;
        sGuardActive = false;
        handler.removeCallbacks(tickRunnable);
        hideLockOverlay();
        cancelAlertNotification();
        stopForeground(true);
        stopSelf();
    }

    private void persistStats() {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_SESSION_ID, sessionId)
            .putInt(KEY_DISTRACTION_COUNT, distractionCount)
            .putLong(KEY_DISTRACTION_TOTAL_MS, distractionTotalMs)
            .putBoolean(KEY_UNLOCKED_EARLY, unlockedEarlyByPin)
            .apply();
    }

    private void launchAllowedAppFromOverlay(String pkg) {
        if (!hasUsageStatsPermission()) {
            Toast.makeText(
                this,
                "请先返回轻学伴授予「使用情况访问权限」以安全放行允许应用",
                Toast.LENGTH_LONG
            ).show();
            return;
        }
        try {
            Intent launch = getPackageManager().getLaunchIntentForPackage(pkg);
            if (launch == null) {
                Toast.makeText(this, "未找到该应用的启动入口", Toast.LENGTH_SHORT).show();
                return;
            }
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            lastKnownForegroundPkg = pkg;
            inAllowedApp = true;
            leftInteractiveAtMs = 0L;
            alertedThisLeave = false;
            hideLockOverlay();
            cancelAlertNotification();
            startActivity(launch);
        } catch (Exception ignored) {
            Toast.makeText(this, "暂时无法打开该应用", Toast.LENGTH_SHORT).show();
        }
    }

    private boolean hasUsageStatsPermission() {
        try {
            AppOpsManager appOps = (AppOpsManager) getSystemService(Context.APP_OPS_SERVICE);
            if (appOps == null) return false;
            int mode;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                mode = appOps.unsafeCheckOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    getPackageName()
                );
            } else {
                //noinspection deprecation
                mode = appOps.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    getPackageName()
                );
            }
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Exception ignored) {
            return false;
        }
    }

    private String detectForegroundPackage(long nowMs) {
        try {
            UsageStatsManager usm = (UsageStatsManager) getSystemService(Context.USAGE_STATS_SERVICE);
            if (usm == null) return lastKnownForegroundPkg;
            long windowMs = lastKnownForegroundPkg.isEmpty() ? 60_000L : 20_000L;
            UsageEvents events = usm.queryEvents(nowMs - windowMs, nowMs);
            if (events == null) return lastKnownForegroundPkg;

            UsageEvents.Event event = new UsageEvents.Event();
            String latestPkg = "";
            long latestTime = 0L;
            int targetType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? UsageEvents.Event.ACTIVITY_RESUMED
                : UsageEvents.Event.MOVE_TO_FOREGROUND;

            while (events.hasNextEvent()) {
                events.getNextEvent(event);
                int type = event.getEventType();
                if (type == targetType || type == UsageEvents.Event.MOVE_TO_FOREGROUND) {
                    String pkg = event.getPackageName();
                    if (pkg == null || pkg.isEmpty() || "com.android.systemui".equals(pkg)) continue;
                    if (event.getTimeStamp() >= latestTime) {
                        latestTime = event.getTimeStamp();
                        latestPkg = pkg;
                    }
                }
            }
            if (!latestPkg.isEmpty()) {
                lastKnownForegroundPkg = latestPkg;
            }
        } catch (Exception ignored) {
        }
        return lastKnownForegroundPkg;
    }

    private boolean isPhoneCallActive() {
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return false;
            int mode = am.getMode();
            return mode == AudioManager.MODE_RINGTONE
                || mode == AudioManager.MODE_IN_CALL
                || mode == AudioManager.MODE_IN_COMMUNICATION;
        } catch (Exception ignored) {
            return false;
        }
    }

    private int dpToPx(int dp) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            dp,
            getResources().getDisplayMetrics()
        ));
    }

    private boolean isScreenInteractive() {
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        if (pm == null) return true;
        return pm.isInteractive();
    }

    private boolean canDrawOverlays() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return Settings.canDrawOverlays(this);
        }
        return true;
    }

    private String formatRemaining(long nowMs) {
        if (endAtMs <= 0L) return "专注进行中";
        long sec = Math.max(0L, (endAtMs - nowMs + 999L) / 1000L);
        long h = sec / 3600L;
        long m = (sec % 3600L) / 60L;
        long s = sec % 60L;
        if (h > 0) {
            return String.format(Locale.US, "%02d:%02d:%02d", h, m, s);
        }
        return String.format(Locale.US, "%02d:%02d", m, s);
    }

    private void vibratePattern(long[] pattern) {
        try {
            Vibrator vib = (Vibrator) getSystemService(VIBRATOR_SERVICE);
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

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm == null) return;

        NotificationChannel ongoing = new NotificationChannel(
            CHANNEL_ONGOING,
            "专注计时常驻提醒",
            NotificationManager.IMPORTANCE_LOW
        );
        ongoing.setDescription("专注期间在通知栏实时显示剩余时间，防止系统误杀后台");
        nm.createNotificationChannel(ongoing);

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
        nm.createNotificationChannel(alert);
    }

    private Notification buildOngoingNotification(String content) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 4108, openIntent, immutableFlags());

        return new NotificationCompat.Builder(this, CHANNEL_ONGOING)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(forceLock ? "轻学伴 · 强制锁机守护中" : "轻学伴 · 专注守护中")
            .setContentText(content)
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(pi)
            .build();
    }

    private void startAsForeground(Notification notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIF_ID_ONGOING, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIF_ID_ONGOING, notification);
        }
    }

    private void updateOngoingNotification(String content) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(NOTIF_ID_ONGOING, buildOngoingNotification(content));
        }
    }

    private void cancelAlertNotification() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(NOTIF_ID_ALERT);
    }

    private int immutableFlags() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.FLAG_UPDATE_CURRENT;
    }

    private static String safeStr(String s, String fallback) {
        return (s == null || s.trim().isEmpty()) ? fallback : s.trim();
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        isRunning = false;
        sGuardActive = false;
        handler.removeCallbacks(tickRunnable);
        hideLockOverlay();
    }
}
