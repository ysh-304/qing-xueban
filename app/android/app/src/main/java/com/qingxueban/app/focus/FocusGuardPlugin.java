package com.qingxueban.app.focus;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.view.WindowManager;

import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;
import java.util.List;

/** Capacitor 原生桥接插件：统一收敛参数转发与系统权限跳转，精简重复样板代码 */
@CapacitorPlugin(
    name = "FocusGuard",
    permissions = {
        @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
    }
)
public class FocusGuardPlugin extends Plugin {

    @PluginMethod
    public void checkPermissions(PluginCall call) {
        Context ctx = getContext();
        JSObject ret = new JSObject();
        ret.put("notificationGranted", FocusGuardSystemHelper.hasNotificationPermission(ctx));
        ret.put("overlayGranted", FocusGuardSystemHelper.hasOverlayPermission(ctx));
        ret.put("usageStatsGranted", FocusGuardSystemHelper.hasUsageStatsPermission(ctx));
        ret.put("batteryUnrestricted", FocusGuardSystemHelper.isIgnoringBatteryOptimizations(ctx));
        ret.put("accessibilityGranted", FocusGuardSystemHelper.isAccessibilityGuardEnabled(ctx));
        ret.put("isXiaomiDevice", FocusGuardSystemHelper.isXiaomiDevice());
        call.resolve(ret);
    }

    @PluginMethod
    public void openBatteryOptimizationSettings(PluginCall call) {
        Context ctx = getContext();
        if (FocusGuardSystemHelper.isIgnoringBatteryOptimizations(ctx)) {
            resolveBool(call, "granted", true);
            return;
        }
        Uri pkgUri = packageUri(ctx);
        startFirstAvailableSettings(
            call,
            "onBatteryOptResult",
            "granted",
            FocusGuardSystemHelper.isIgnoringBatteryOptimizations(ctx),
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, pkgUri)
                : null,
            new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
            new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkgUri)
        );
    }

    @ActivityCallback
    private void onBatteryOptResult(PluginCall call, ActivityResult result) {
        if (call != null) resolveBool(call, "granted", FocusGuardSystemHelper.isIgnoringBatteryOptimizations(getContext()));
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        startFirstAvailableSettings(
            call,
            "onAccessibilityResult",
            "granted",
            FocusGuardSystemHelper.isAccessibilityGuardEnabled(getContext()),
            new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
        );
    }

    @ActivityCallback
    private void onAccessibilityResult(PluginCall call, ActivityResult result) {
        if (call != null) resolveBool(call, "granted", FocusGuardSystemHelper.isAccessibilityGuardEnabled(getContext()));
    }

    @PluginMethod
    public void openAppDetailsSettings(PluginCall call) {
        startFirstAvailableSettings(
            call,
            "onAppDetailsResult",
            "ok",
            false,
            new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri(getContext()))
        );
    }

    @ActivityCallback
    private void onAppDetailsResult(PluginCall call, ActivityResult result) {
        if (call != null) resolveBool(call, "ok", true);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (getPermissionState("notifications") == PermissionState.GRANTED) {
                resolveBool(call, "granted", true);
            } else {
                requestPermissionForAlias("notifications", call, "onNotifPermResult");
            }
        } else {
            resolveBool(call, "granted", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        }
    }

    @PermissionCallback
    private void onNotifPermResult(PluginCall call) {
        resolveBool(call, "granted", FocusGuardSystemHelper.hasNotificationPermission(getContext()));
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            startFirstAvailableSettings(
                call,
                "onOverlayResult",
                "granted",
                FocusGuardSystemHelper.hasOverlayPermission(getContext()),
                new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, packageUri(getContext()))
            );
        } else {
            resolveBool(call, "granted", true);
        }
    }

    @ActivityCallback
    private void onOverlayResult(PluginCall call, ActivityResult result) {
        if (call != null) resolveBool(call, "granted", FocusGuardSystemHelper.hasOverlayPermission(getContext()));
    }

    @PluginMethod
    public void openUsageAccessSettings(PluginCall call) {
        startFirstAvailableSettings(
            call,
            "onUsageAccessResult",
            "granted",
            FocusGuardSystemHelper.hasUsageStatsPermission(getContext()),
            new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, packageUri(getContext())),
            new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)
        );
    }

    @ActivityCallback
    private void onUsageAccessResult(PluginCall call, ActivityResult result) {
        if (call != null) resolveBool(call, "granted", FocusGuardSystemHelper.hasUsageStatsPermission(getContext()));
    }

    @PluginMethod
    public void listInstalledApps(PluginCall call) {
        InstalledAppsScanner.scanAsync(getContext(), new InstalledAppsScanner.Callback() {
            @Override
            public void onSuccess(JSArray apps) {
                JSObject ret = new JSObject();
                ret.put("apps", apps);
                call.resolve(ret);
            }

            @Override
            public void onError(String message) {
                call.reject(message);
            }
        });
    }

    @PluginMethod
    public void launchApp(PluginCall call) {
        String pkg = call.getString("packageName", "");
        boolean ok = false;
        if (pkg != null && !pkg.trim().isEmpty()) {
            String trimmed = pkg.trim();
            try {
                Intent launch = getContext().getPackageManager().getLaunchIntentForPackage(trimmed);
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    FocusGuardService.prepareLaunchAllowedApp(trimmed);
                    getContext().startActivity(launch);
                    ok = true;
                }
            } catch (Exception ignored) {
                FocusGuardService.clearPendingAllowedApp();
            }
        }
        resolveBool(call, "ok", ok);
    }

    @PluginMethod
    public void setKeepScreenOn(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        android.app.Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                android.app.Activity current = getActivity();
                if (current == null || current.isFinishing() || current.getWindow() == null) return;
                if (enabled) {
                    current.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    current.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }
        resolveBool(call, "ok", true);
    }

    @PluginMethod
    public void isGuardRunning(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("running", FocusGuardService.isGuardActive());
        ret.put("sessionId", FocusGuardService.getActiveSessionId());
        ret.put("remainingMs", FocusGuardService.getActiveRemainingMs());
        call.resolve(ret);
    }

    @PluginMethod
    public void startGuard(PluginCall call) {
        long now = System.currentTimeMillis();
        Intent intent = new Intent(getContext(), FocusGuardService.class);
        intent.setAction(FocusGuardConfig.ACTION_START);
        intent.putExtra(FocusGuardConfig.EXTRA_SESSION_ID, call.getString("sessionId", ""));
        intent.putExtra(FocusGuardConfig.EXTRA_TASK_TITLE, call.getString("taskTitle", "专注学习"));
        intent.putExtra(FocusGuardConfig.EXTRA_STARTED_AT_MS, call.getLong("startedAtMs", now));
        intent.putExtra(FocusGuardConfig.EXTRA_END_AT_MS, call.getLong("endAtMs", 0L));
        intent.putExtra(FocusGuardConfig.EXTRA_STRICT_MODE, Boolean.TRUE.equals(call.getBoolean("strictMode", true)));
        intent.putExtra(FocusGuardConfig.EXTRA_FORCE_LOCK, Boolean.TRUE.equals(call.getBoolean("forceLock", false)));
        intent.putExtra(
            FocusGuardConfig.EXTRA_COOP_LOCK_REQUIRED,
            Boolean.TRUE.equals(call.getBoolean("coopLockRequired", false))
        );
        intent.putExtra(FocusGuardConfig.EXTRA_LEAVE_GRACE_SEC, call.getInt("leaveGraceSec", 20));
        intent.putExtra(FocusGuardConfig.EXTRA_LOCK_PIN, call.getString("lockPin", ""));
        intent.putExtra(FocusGuardConfig.EXTRA_PIN_MODE, call.getString("pinMode", "custom"));
        intent.putExtra(
            FocusGuardConfig.EXTRA_LOCK_MOTTO,
            call.getString("lockMotto", FocusGuardConfig.DEFAULT_LOCK_MOTTO)
        );
        intent.putExtra(FocusGuardConfig.EXTRA_ALLOWED_PACKAGES, jsArrayToStrings(call.getArray("allowedPackages")));
        intent.putExtra(FocusGuardConfig.EXTRA_ALLOWED_APP_NAMES, jsArrayToStrings(call.getArray("allowedAppNames")));
        intent.putExtra(FocusGuardConfig.EXTRA_SOUND_ENABLED, Boolean.TRUE.equals(call.getBoolean("soundEnabled", true)));
        intent.putExtra(FocusGuardConfig.EXTRA_VIBRATE_ENABLED, Boolean.TRUE.equals(call.getBoolean("vibrateEnabled", true)));

        ContextCompat.startForegroundService(getContext(), intent);
        resolveBool(call, "ok", true);
    }

    @PluginMethod
    public void pauseGuard(PluginCall call) {
        FocusGuardService.pauseActive();
        call.resolve();
    }

    @PluginMethod
    public void resumeGuard(PluginCall call) {
        FocusGuardService.resumeActive(call.getLong("endAtMs", 0L));
        call.resolve();
    }

    @PluginMethod
    public void stopGuard(PluginCall call) {
        FocusGuardService.stopActive();
        call.resolve();
    }

    @PluginMethod
    public void updateCoopLockState(PluginCall call) {
        boolean required = Boolean.TRUE.equals(call.getBoolean("required", false));
        FocusGuardConfig.updatePersistedCoopLock(getContext(), required);
        FocusGuardService.updateCoopLockRequired(required);
        call.resolve();
    }

    @PluginMethod
    public void consumeGuardStats(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(FocusGuardConfig.PREFS_NAME, Context.MODE_PRIVATE);
        String sessionId = prefs.getString(FocusGuardConfig.KEY_SESSION_ID, "");
        int count = prefs.getInt(FocusGuardConfig.KEY_DISTRACTION_COUNT, 0);
        long totalMs = prefs.getLong(FocusGuardConfig.KEY_DISTRACTION_TOTAL_MS, 0L);
        boolean unlockedEarly = prefs.getBoolean(FocusGuardConfig.KEY_UNLOCKED_EARLY, false);
        boolean coopRequested = prefs.getBoolean(FocusGuardConfig.KEY_COOP_UNLOCK_REQUESTED, false);
        if (unlockedEarly || coopRequested) {
            SharedPreferences.Editor editor = prefs.edit();
            if (unlockedEarly) editor.putBoolean(FocusGuardConfig.KEY_UNLOCKED_EARLY, false);
            if (coopRequested) editor.putBoolean(FocusGuardConfig.KEY_COOP_UNLOCK_REQUESTED, false);
            editor.apply();
            FocusGuardService.clearTransientFlags();
        }
        JSObject ret = new JSObject();
        ret.put("sessionId", sessionId);
        ret.put("distractionCount", count);
        ret.put("distractionTotalMs", totalMs);
        ret.put("unlockedEarlyByPin", unlockedEarly);
        ret.put("coopUnlockRequested", coopRequested);
        ret.put("remainingMs", FocusGuardService.getActiveRemainingMs());
        call.resolve(ret);
    }

    private void startFirstAvailableSettings(
        PluginCall call,
        String callbackName,
        String fallbackKey,
        boolean fallbackValue,
        Intent... intents
    ) {
        for (Intent intent : intents) {
            if (intent == null) continue;
            try {
                startActivityForResult(call, intent, callbackName);
                return;
            } catch (Exception ignored) {
            }
        }
        resolveBool(call, fallbackKey, fallbackValue);
    }

    private void resolveBool(PluginCall call, String key, boolean value) {
        JSObject ret = new JSObject();
        ret.put(key, value);
        call.resolve(ret);
    }

    private Uri packageUri(Context ctx) {
        return Uri.parse("package:" + ctx.getPackageName());
    }

    private String[] jsArrayToStrings(JSArray arr) {
        if (arr == null) return new String[0];
        List<String> list = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) {
            try {
                String v = arr.getString(i);
                if (v != null && !v.trim().isEmpty()) list.add(v.trim());
            } catch (Exception ignored) {
            }
        }
        return list.toArray(new String[0]);
    }
}
