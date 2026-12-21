package com.qingxueban.app.focus;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.ByteArrayOutputStream;
import java.text.Collator;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** 在后台单线程扫描设备上可启动应用并生成轻量图标缩略图 */
public final class InstalledAppsScanner {
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

    public interface Callback {
        void onSuccess(JSArray apps);
        void onError(String message);
    }

    private InstalledAppsScanner() {}

    public static void scanAsync(Context context, Callback callback) {
        Context ctx = context.getApplicationContext();
        EXECUTOR.execute(() -> {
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
                callback.onSuccess(arr);
            } catch (Exception e) {
                callback.onError("读取已安装应用失败：" + e.getMessage());
            }
        });
    }

    private static String drawableToDataUrl(Drawable drawable, int sizePx) {
        Bitmap bitmap = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
        try {
            Canvas canvas = new Canvas(bitmap);
            drawable.setBounds(0, 0, canvas.getWidth(), canvas.getHeight());
            drawable.draw(canvas);
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            bitmap.compress(Bitmap.CompressFormat.PNG, 85, baos);
            byte[] bytes = baos.toByteArray();
            return "data:image/png;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP);
        } finally {
            bitmap.recycle();
        }
    }
}
