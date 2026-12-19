package com.qingxueban.app.focus;

import android.Manifest;
import android.app.AppOpsManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Build;
import android.os.Process;
import android.provider.Settings;
import android.util.Base64;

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

import java.io.ByteArrayOutputStream;
import java.text.Collator;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
    name = "FocusGuard",
    permissions = {
        @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
    }
)
public class FocusGuardPlugin extends Plugin {
    private static final ExecutorService APP_SCAN_EXECUTOR = Executors.newSingleThreadExecutor();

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

    private boolean hasUsageStatsPermission() {
        try {
            Context ctx = getContext();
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

    @PluginMethod
    public void checkPermissions(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("notificationGranted", hasNotificationPermission());
        ret.put("overlayGranted", hasOverlayPermission());
        ret.put("usageStatsGranted", hasUsageStatsPermission());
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
                ret.put("granted", hasUsageStatsPermission());
                call.resolve(ret);
            }
        }
    }

    @ActivityCallback
    private void onUsageAccessResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        ret.put("granted", hasUsageStatsPermission());
        call.resolve(ret);
    }

    @PluginMethod
    public void listInstalledApps(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        APP_SCAN_EXECUTOR.execute(() -> {
            try {
                PackageManager pm = ctx.getPackageManager();
                String selfPkg = ctx.getPackageName();

                Set<String> excludedPkgs = new HashSet<>();
                excludedPkgs.add(selfPkg);
                Intent homeIntent = new Intent(Intent.ACTION_MAIN);
                homeIntent.addCategory(Intent.CATEGORY_HOME);
                List<ResolveInfo> homeInfos = pm.queryIntentActivities(homeIntent, 0);
                if (homeInfos != null) {
                    for (ResolveInfo ri : homeInfos) {
                        if (ri.activityInfo != null && ri.activityInfo.packageName != null) {
                            excludedPkgs.add(ri.activityInfo.packageName);
                        }
                    }
                }

                Intent launcherIntent = new Intent(Intent.ACTION_MAIN);
                launcherIntent.addCategory(Intent.CATEGORY_LAUNCHER);
                List<ResolveInfo> activities = pm.queryIntentActivities(launcherIntent, 0);

                Set<String> seen = new HashSet<>();
                List<JSObject> items = new ArrayList<>();
                if (activities != null) {
                    for (ResolveInfo ri : activities) {
                        if (ri.activityInfo == null) continue;
                        String pkg = ri.activityInfo.packageName;
                        if (pkg == null || excludedPkgs.contains(pkg) || seen.contains(pkg)) continue;
                        seen.add(pkg);

                        CharSequence labelCs = ri.loadLabel(pm);
                        String appName = (labelCs != null && labelCs.length() > 0) ? labelCs.toString().trim() : pkg;

                        boolean isSystemApp = false;
                        try {
                            ApplicationInfo appInfo = pm.getApplicationInfo(pkg, 0);
                            isSystemApp = (appInfo.flags & ApplicationInfo.FLAG_SYSTEM) != 0
                                && (appInfo.flags & ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) == 0;
                        } catch (Exception ignored) {
                        }

                        String iconDataUrl = "";
                        try {
                            Drawable drawable = ri.loadIcon(pm);
                            if (drawable != null) {
                                iconDataUrl = drawableToDataUrl(drawable, 40);
                            }
                        } catch (Exception ignored) {
                        }

                        JSObject obj = new JSObject();
                        obj.put("packageName", pkg);
                        obj.put("appName", appName);
                        obj.put("isSystemApp", isSystemApp);
                        obj.put("iconDataUrl", iconDataUrl);
                        items.add(obj);
                    }
                }

                Collator collator = Collator.getInstance(Locale.CHINA);
                items.sort((a, b) -> {
                    boolean sysA = a.getBoolean("isSystemApp", false);
                    boolean sysB = b.getBoolean("isSystemApp", false);
                    if (sysA != sysB) return sysA ? 1 : -1;
                    return collator.compare(a.getString("appName", ""), b.getString("appName", ""));
                });

                JSArray arr = new JSArray();
                for (JSObject item : items) arr.put(item);

                JSObject ret = new JSObject();
                ret.put("apps", arr);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("读取已安装应用失败：" + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void launchApp(PluginCall call) {
        String pkg = call.getString("packageName", "");
        boolean ok = false;
        if (pkg != null && !pkg.trim().isEmpty()) {
            try {
                Intent launch = getContext().getPackageManager().getLaunchIntentForPackage(pkg.trim());
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(launch);
                    ok = true;
                }
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("ok", ok);
        call.resolve(ret);
    }

    private String drawableToDataUrl(Drawable drawable, int sizePx) {
        Bitmap bitmap = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        drawable.setBounds(0, 0, canvas.getWidth(), canvas.getHeight());
        drawable.draw(canvas);
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        bitmap.compress(Bitmap.CompressFormat.PNG, 85, baos);
        byte[] bytes = baos.toByteArray();
        bitmap.recycle();
        return "data:image/png;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP);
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
        intent.putExtra(FocusGuardService.EXTRA_LOCK_MOTTO, call.getString("lockMotto", "此刻稳住心神，离目标就更近一步"));
        intent.putExtra(FocusGuardService.EXTRA_ALLOWED_PACKAGES, jsArrayToStrings(call.getArray("allowedPackages")));
        intent.putExtra(FocusGuardService.EXTRA_ALLOWED_APP_NAMES, jsArrayToStrings(call.getArray("allowedAppNames")));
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
