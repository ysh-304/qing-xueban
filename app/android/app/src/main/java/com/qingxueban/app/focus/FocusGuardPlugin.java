package com.qingxueban.app.focus;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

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

/** Capacitor 原生桥接插件：只做参数转发与权限弹窗，具体逻辑下沉至专责类 */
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
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        String pkg = ctx.getPackageName();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Intent direct = new Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:" + pkg)
                );
                startActivityForResult(call, direct, "onBatteryOptResult");
                return;
            }
        } catch (Exception ignored) {
        }
        try {
            Intent listIntent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            startActivityForResult(call, listIntent, "onBatteryOptResult");
        } catch (Exception ignored) {
            try {
                Intent details = new Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + pkg)
                );
                startActivityForResult(call, details, "onBatteryOptResult");
            } catch (Exception e) {
                JSObject ret = new JSObject();
                ret.put("granted", FocusGuardSystemHelper.isIgnoringBatteryOptimizations(ctx));
                call.resolve(ret);
            }
        }
    }

    @ActivityCallback
    private void onBatteryOptResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        ret.put("granted", FocusGuardSystemHelper.isIgnoringBatteryOptimizations(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            startActivityForResult(call, intent, "onAccessibilityResult");
        } catch (Exception ignored) {
            JSObject ret = new JSObject();
            ret.put("granted", FocusGuardSystemHelper.isAccessibilityGuardEnabled(getContext()));
            call.resolve(ret);
        }
    }

    @ActivityCallback
    private void onAccessibilityResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        ret.put("granted", FocusGuardSystemHelper.isAccessibilityGuardEnabled(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void openAppDetailsSettings(PluginCall call) {
        try {
            Intent details = new Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:" + getContext().getPackageName())
            );
            startActivityForResult(call, details, "onAppDetailsResult");
        } catch (Exception ignored) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
        }
    }

    @ActivityCallback
    private void onAppDetailsResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (getPermissionState("notifications") == PermissionState.GRANTED) {
                JSObject ret = new JSObject();
                ret.put("granted", true);
                call.resolve(ret);
            } else {
                requestPermissionForAlias("notifications", call, "onNotifPermResult");
            }
        } else {
            JSObject ret = new JSObject();
            ret.put("granted", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
            call.resolve(ret);
        }
    }

    @PermissionCallback
    private void onNotifPermResult(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", FocusGuardSystemHelper.hasNotificationPermission(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getContext().getPackageName())
            );
            startActivityForResult(call, intent, "onOverlayResult");
        } else {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
        }
    }

    @ActivityCallback
    private void onOverlayResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        ret.put("granted", FocusGuardSystemHelper.hasOverlayPermission(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void openUsageAccessSettings(PluginCall call) {
        try {
            Intent intent = new Intent(
                Settings.ACTION_USAGE_ACCESS_SETTINGS,
                Uri.parse("package:" + getContext().getPackageName())
            );
            startActivityForResult(call, intent, "onUsageAccessResult");
        } catch (Exception ignored) {
            try {
                Intent fallback = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
                startActivityForResult(call, fallback, "onUsageAccessResult");
            } catch (Exception e) {
                JSObject ret = new JSObject();
                ret.put("granted", FocusGuardSystemHelper.hasUsageStatsPermission(getContext()));
                call.resolve(ret);
            }
        }
    }

    @ActivityCallback
    private void onUsageAccessResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        ret.put("granted", FocusGuardSystemHelper.hasUsageStatsPermission(getContext()));
        call.resolve(ret);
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
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        call.resolve(ret);
    }

    @PluginMethod
    public void isGuardRunning(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("running", FocusGuardService.isGuardActive());
        ret.put("sessionId", FocusGuardService.getActiveSessionId());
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
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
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
    public void consumeGuardStats(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(FocusGuardConfig.PREFS_NAME, Context.MODE_PRIVATE);
        String sessionId = prefs.getString(FocusGuardConfig.KEY_SESSION_ID, "");
        int count = prefs.getInt(FocusGuardConfig.KEY_DISTRACTION_COUNT, 0);
        long totalMs = prefs.getLong(FocusGuardConfig.KEY_DISTRACTION_TOTAL_MS, 0L);
        boolean unlockedEarly = prefs.getBoolean(FocusGuardConfig.KEY_UNLOCKED_EARLY, false);
        if (unlockedEarly) {
            prefs.edit().putBoolean(FocusGuardConfig.KEY_UNLOCKED_EARLY, false).apply();
        }

        JSObject ret = new JSObject();
        ret.put("sessionId", sessionId);
        ret.put("distractionCount", count);
        ret.put("distractionTotalMs", totalMs);
        ret.put("unlockedEarlyByPin", unlockedEarly);
        call.resolve(ret);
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
