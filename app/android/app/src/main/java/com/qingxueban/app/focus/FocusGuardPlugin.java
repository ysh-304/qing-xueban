package com.qingxueban.app.focus;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "FocusGuard",
    permissions = {
        @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
    }
)
public class FocusGuardPlugin extends Plugin {

    private boolean hasNotificationPermission() {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        }
        return NotificationManagerCompat.from(ctx).areNotificationsEnabled();
    }

    private boolean hasOverlayPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return Settings.canDrawOverlays(getContext());
        }
        return true;
    }

    @PluginMethod
    public void checkPermissions(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("notificationGranted", hasNotificationPermission());
        ret.put("overlayGranted", hasOverlayPermission());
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
        ret.put("granted", hasNotificationPermission());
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
        ret.put("granted", hasOverlayPermission());
        call.resolve(ret);
    }

    @PluginMethod
    public void startGuard(PluginCall call) {
        Intent intent = new Intent(getContext(), FocusGuardService.class);
        intent.setAction(FocusGuardService.ACTION_START);
        intent.putExtra(FocusGuardService.EXTRA_SESSION_ID, call.getString("sessionId", ""));
        intent.putExtra(FocusGuardService.EXTRA_TASK_TITLE, call.getString("taskTitle", "专注学习"));
        intent.putExtra(FocusGuardService.EXTRA_END_AT_MS, call.getLong("endAtMs", 0L));
        intent.putExtra(FocusGuardService.EXTRA_STRICT_MODE, Boolean.TRUE.equals(call.getBoolean("strictMode", true)));
        intent.putExtra(FocusGuardService.EXTRA_FORCE_LOCK, Boolean.TRUE.equals(call.getBoolean("forceLock", false)));
        intent.putExtra(FocusGuardService.EXTRA_LEAVE_GRACE_SEC, call.getInt("leaveGraceSec", 20));
        intent.putExtra(FocusGuardService.EXTRA_LOCK_PIN, call.getString("lockPin", ""));
        intent.putExtra(FocusGuardService.EXTRA_PIN_MODE, call.getString("pinMode", "custom"));
        intent.putExtra(FocusGuardService.EXTRA_SOUND_ENABLED, Boolean.TRUE.equals(call.getBoolean("soundEnabled", true)));
        intent.putExtra(FocusGuardService.EXTRA_VIBRATE_ENABLED, Boolean.TRUE.equals(call.getBoolean("vibrateEnabled", true)));

        ContextCompat.startForegroundService(getContext(), intent);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void pauseGuard(PluginCall call) {
        if (FocusGuardService.isGuardActive()) {
            Intent intent = new Intent(getContext(), FocusGuardService.class);
            intent.setAction(FocusGuardService.ACTION_PAUSE);
            getContext().startService(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void resumeGuard(PluginCall call) {
        if (FocusGuardService.isGuardActive()) {
            Intent intent = new Intent(getContext(), FocusGuardService.class);
            intent.setAction(FocusGuardService.ACTION_RESUME);
            intent.putExtra(FocusGuardService.EXTRA_END_AT_MS, call.getLong("endAtMs", 0L));
            getContext().startService(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void stopGuard(PluginCall call) {
        if (FocusGuardService.isGuardActive()) {
            Intent intent = new Intent(getContext(), FocusGuardService.class);
            intent.setAction(FocusGuardService.ACTION_STOP);
            getContext().startService(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void consumeGuardStats(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(FocusGuardService.PREFS_NAME, Context.MODE_PRIVATE);
        String sessionId = prefs.getString(FocusGuardService.KEY_SESSION_ID, "");
        int count = prefs.getInt(FocusGuardService.KEY_DISTRACTION_COUNT, 0);
        long totalMs = prefs.getLong(FocusGuardService.KEY_DISTRACTION_TOTAL_MS, 0L);
        boolean unlockedEarly = prefs.getBoolean(FocusGuardService.KEY_UNLOCKED_EARLY, false);

        if (unlockedEarly) {
            prefs.edit().putBoolean(FocusGuardService.KEY_UNLOCKED_EARLY, false).apply();
        }

        JSObject ret = new JSObject();
        ret.put("sessionId", sessionId);
        ret.put("distractionCount", count);
        ret.put("distractionTotalMs", totalMs);
        ret.put("unlockedEarlyByPin", unlockedEarly);
        call.resolve(ret);
    }
}
