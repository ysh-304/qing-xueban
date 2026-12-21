package com.qingxueban.app.focus;

import android.accessibilityservice.AccessibilityService;
import android.os.SystemClock;
import android.view.accessibility.AccessibilityEvent;
import android.view.inputmethod.InputMethodInfo;
import android.view.inputmethod.InputMethodManager;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * 极速前台窗口守护服务（可选增强）。
 * 显式声明 canRetrieveWindowContent="false"，绝不读取任何屏幕文字与隐私内容，
 * 仅在窗口切换时把前台包名推送给 FocusGuardService，实现 0.1 秒级退出白名单复锁。
 */
public class FocusAccessibilityService extends AccessibilityService {
    private static final long IME_REFRESH_INTERVAL_MS = 60_000L;
    private static volatile boolean sConnected = false;

    private final Set<String> imePackages = new HashSet<>();
    private long lastImeRefreshElapsedMs = 0L;

    public static boolean isConnected() {
        return sConnected;
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        sConnected = true;
        refreshImePackagesIfNeeded(SystemClock.elapsedRealtime());
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null || event.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            return;
        }
        CharSequence pkgCs = event.getPackageName();
        if (pkgCs == null) return;
        String pkg = pkgCs.toString();
        if (pkg.isEmpty()) return;

        // 跳过自身、系统 UI、权限弹窗与系统窗口，避免误触发
        if (pkg.equals(getPackageName())
            || "com.android.systemui".equals(pkg)
            || "android".equals(pkg)
            || "com.lbe.security.miui".equals(pkg)
            || "com.google.android.permissioncontroller".equals(pkg)
            || "com.android.permissioncontroller".equals(pkg)) {
            return;
        }

        String cls = event.getClassName() == null ? "" : event.getClassName().toString();
        if (cls.startsWith("android.widget.")) {
            return;
        }

        refreshImePackagesIfNeeded(SystemClock.elapsedRealtime());
        if (imePackages.contains(pkg) && isSoftKeyboardWindow(cls)) {
            return;
        }

        FocusGuardService.onAccessibilityPackageChanged(pkg, cls);
    }

    private boolean isSoftKeyboardWindow(String cls) {
        if (cls == null || cls.isEmpty()) return true;
        if (cls.contains("Activity")) return false;
        return cls.startsWith("android.inputmethodservice.")
            || cls.contains("InputMethod")
            || cls.contains("SoftInput")
            || cls.contains("Keyboard");
    }

    private void refreshImePackagesIfNeeded(long nowElapsed) {
        if (lastImeRefreshElapsedMs > 0L && nowElapsed - lastImeRefreshElapsedMs < IME_REFRESH_INTERVAL_MS) {
            return;
        }
        lastImeRefreshElapsedMs = nowElapsed;
        try {
            InputMethodManager imm = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
            if (imm == null) return;
            List<InputMethodInfo> list = imm.getEnabledInputMethodList();
            Set<String> next = new HashSet<>();
            if (list != null) {
                for (InputMethodInfo info : list) {
                    if (info != null && info.getPackageName() != null) {
                        next.add(info.getPackageName());
                    }
                }
            }
            imePackages.clear();
            imePackages.addAll(next);
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onInterrupt() {
        // 无需处理中断回调
    }

    @Override
    public boolean onUnbind(android.content.Intent intent) {
        sConnected = false;
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        sConnected = false;
        super.onDestroy();
    }
}
