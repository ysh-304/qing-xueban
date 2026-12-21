package com.qingxueban.app.focus;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.SystemClock;

import org.json.JSONArray;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** 专注守护会话配置与状态持久化模型 */
public class FocusGuardConfig {
    public static final String ACTION_START = "com.qingxueban.app.focus.START";
    public static final String ACTION_PAUSE = "com.qingxueban.app.focus.PAUSE";
    public static final String ACTION_RESUME = "com.qingxueban.app.focus.RESUME";
    public static final String ACTION_STOP = "com.qingxueban.app.focus.STOP";
    public static final String ACTION_ALARM_CHECK = "com.qingxueban.app.focus.ALARM_CHECK";
    public static final String ACTION_ALARM_FINISH = "com.qingxueban.app.focus.ALARM_FINISH";

    public static final String EXTRA_SESSION_ID = "sessionId";
    public static final String EXTRA_TASK_TITLE = "taskTitle";
    public static final String EXTRA_STARTED_AT_MS = "startedAtMs";
    public static final String EXTRA_END_AT_MS = "endAtMs";
    public static final String EXTRA_STRICT_MODE = "strictMode";
    public static final String EXTRA_FORCE_LOCK = "forceLock";
    public static final String EXTRA_COOP_LOCK_REQUIRED = "coopLockRequired";
    public static final String EXTRA_LEAVE_GRACE_SEC = "leaveGraceSec";
    public static final String EXTRA_LOCK_PIN = "lockPin";
    public static final String EXTRA_PIN_MODE = "pinMode";
    public static final String EXTRA_LOCK_MOTTO = "lockMotto";
    public static final String EXTRA_ALLOWED_PACKAGES = "allowedPackages";
    public static final String EXTRA_ALLOWED_APP_NAMES = "allowedAppNames";
    public static final String EXTRA_SOUND_ENABLED = "soundEnabled";
    public static final String EXTRA_VIBRATE_ENABLED = "vibrateEnabled";

    public static final String DEFAULT_LOCK_MOTTO = "此刻稳住心神，离目标就更近一步";

    public static final String PREFS_NAME = "qxb_focus_guard_prefs";
    public static final String KEY_DISTRACTION_COUNT = "distractionCount";
    public static final String KEY_DISTRACTION_TOTAL_MS = "distractionTotalMs";
    public static final String KEY_UNLOCKED_EARLY = "unlockedEarlyByPin";
    public static final String KEY_COOP_UNLOCK_REQUESTED = "coopUnlockRequested";
    public static final String KEY_SESSION_ID = "lastSessionId";

    private static final String KEY_ACTIVE_GUARD = "activeGuard";
    private static final String KEY_ACTIVE_TASK_TITLE = "activeTaskTitle";
    private static final String KEY_ACTIVE_STARTED_AT = "activeStartedAtMs";
    private static final String KEY_ACTIVE_END_AT = "activeEndAtMs";
    private static final String KEY_ACTIVE_STRICT = "activeStrictMode";
    private static final String KEY_ACTIVE_FORCE_LOCK = "activeForceLock";
    private static final String KEY_ACTIVE_COOP_LOCK = "activeCoopLockRequired";
    private static final String KEY_ACTIVE_GRACE_SEC = "activeLeaveGraceSec";
    private static final String KEY_ACTIVE_LOCK_PIN = "activeLockPin";
    private static final String KEY_ACTIVE_PIN_MODE = "activePinMode";
    private static final String KEY_ACTIVE_LOCK_MOTTO = "activeLockMotto";
    private static final String KEY_ACTIVE_ALLOWED_PKGS = "activeAllowedPkgs";
    private static final String KEY_ACTIVE_ALLOWED_NAMES = "activeAllowedNames";
    private static final String KEY_ACTIVE_SOUND = "activeSoundEnabled";
    private static final String KEY_ACTIVE_VIBRATE = "activeVibrateEnabled";
    private static final String KEY_ACTIVE_PAUSED = "activePaused";
    private static final String KEY_ACTIVE_STARTED_ELAPSED = "activeStartedElapsedAtMs";
    private static final String KEY_ACTIVE_END_ELAPSED = "activeEndElapsedAtMs";
    private static final String KEY_ACTIVE_REMAINING_MS = "activeRemainingDurationMs";

    public String sessionId = "";
    public String taskTitle = "专注学习";
    public long startedAtMs = 0L;
    public long endAtMs = 0L;
    public long startedElapsedAtMs = 0L;
    public long endElapsedAtMs = 0L;
    public long remainingDurationMs = 0L;
    public boolean strictMode = true;
    public boolean forceLock = false;
    public boolean coopLockRequired = false;
    public int leaveGraceSec = 20;
    public String lockPin = "";
    public String pinMode = "custom";
    public String lockMotto = DEFAULT_LOCK_MOTTO;
    public final Set<String> allowedPackages = new HashSet<>();
    public final List<String> allowedPkgList = new ArrayList<>();
    public final List<String> allowedNameList = new ArrayList<>();
    public boolean soundEnabled = true;
    public boolean vibrateEnabled = true;
    public boolean isPaused = false;
    public int distractionCount = 0;
    public long distractionTotalMs = 0L;
    public boolean unlockedEarlyByPin = false;
    public boolean coopUnlockRequested = false;

    public static FocusGuardConfig fromStartIntent(Intent intent) {
        FocusGuardConfig c = new FocusGuardConfig();
        long now = System.currentTimeMillis();
        c.sessionId = safeStr(intent.getStringExtra(EXTRA_SESSION_ID), "");
        c.taskTitle = safeStr(intent.getStringExtra(EXTRA_TASK_TITLE), "专注学习");
        c.startedAtMs = intent.getLongExtra(EXTRA_STARTED_AT_MS, now);
        if (c.startedAtMs <= 0L) c.startedAtMs = now;
        c.endAtMs = intent.getLongExtra(EXTRA_END_AT_MS, 0L);
        if (c.endAtMs > 0L) {
            long remainMs = Math.max(0L, c.endAtMs - now);
            c.rebaseMonotonic(remainMs);
        }
        c.strictMode = intent.getBooleanExtra(EXTRA_STRICT_MODE, true);
        c.forceLock = intent.getBooleanExtra(EXTRA_FORCE_LOCK, false);
        c.coopLockRequired = intent.getBooleanExtra(EXTRA_COOP_LOCK_REQUIRED, false);
        c.leaveGraceSec = Math.max(5, intent.getIntExtra(EXTRA_LEAVE_GRACE_SEC, 20));
        c.lockPin = safeStr(intent.getStringExtra(EXTRA_LOCK_PIN), "");
        c.pinMode = safeStr(intent.getStringExtra(EXTRA_PIN_MODE), "custom");
        c.lockMotto = safeStr(intent.getStringExtra(EXTRA_LOCK_MOTTO), DEFAULT_LOCK_MOTTO);
        c.soundEnabled = intent.getBooleanExtra(EXTRA_SOUND_ENABLED, true);
        c.vibrateEnabled = intent.getBooleanExtra(EXTRA_VIBRATE_ENABLED, true);
        c.isPaused = false;
        c.distractionCount = 0;
        c.distractionTotalMs = 0L;
        c.unlockedEarlyByPin = false;
        c.coopUnlockRequested = false;

        String[] pkgs = intent.getStringArrayExtra(EXTRA_ALLOWED_PACKAGES);
        String[] names = intent.getStringArrayExtra(EXTRA_ALLOWED_APP_NAMES);
        if (pkgs != null) {
            for (int i = 0; i < pkgs.length; i++) {
                String p = pkgs[i] == null ? "" : pkgs[i].trim();
                if (p.isEmpty() || c.allowedPackages.contains(p)) continue;
                c.allowedPackages.add(p);
                c.allowedPkgList.add(p);
                String n = (names != null && i < names.length && names[i] != null && !names[i].trim().isEmpty())
                    ? names[i].trim()
                    : p;
                c.allowedNameList.add(n);
            }
        }
        return c;
    }

    public void saveActiveState(Context ctx) {
        JSONArray pkgArr = new JSONArray(allowedPkgList);
        JSONArray nameArr = new JSONArray(allowedNameList);
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putBoolean(KEY_ACTIVE_GUARD, true)
            .putString(KEY_SESSION_ID, sessionId)
            .putString(KEY_ACTIVE_TASK_TITLE, taskTitle)
            .putLong(KEY_ACTIVE_STARTED_AT, startedAtMs)
            .putLong(KEY_ACTIVE_END_AT, endAtMs)
            .putBoolean(KEY_ACTIVE_STRICT, strictMode)
            .putBoolean(KEY_ACTIVE_FORCE_LOCK, forceLock)
            .putBoolean(KEY_ACTIVE_COOP_LOCK, coopLockRequired)
            .putInt(KEY_ACTIVE_GRACE_SEC, leaveGraceSec)
            .putString(KEY_ACTIVE_LOCK_PIN, lockPin)
            .putString(KEY_ACTIVE_PIN_MODE, pinMode)
            .putString(KEY_ACTIVE_LOCK_MOTTO, lockMotto)
            .putString(KEY_ACTIVE_ALLOWED_PKGS, pkgArr.toString())
            .putString(KEY_ACTIVE_ALLOWED_NAMES, nameArr.toString())
            .putBoolean(KEY_ACTIVE_SOUND, soundEnabled)
            .putBoolean(KEY_ACTIVE_VIBRATE, vibrateEnabled)
            .putBoolean(KEY_ACTIVE_PAUSED, isPaused)
            .putLong(KEY_ACTIVE_STARTED_ELAPSED, startedElapsedAtMs)
            .putLong(KEY_ACTIVE_END_ELAPSED, endElapsedAtMs)
            .putLong(KEY_ACTIVE_REMAINING_MS, remainingDurationMs)
            .putInt(KEY_DISTRACTION_COUNT, distractionCount)
            .putLong(KEY_DISTRACTION_TOTAL_MS, distractionTotalMs)
            .putBoolean(KEY_UNLOCKED_EARLY, unlockedEarlyByPin)
            .putBoolean(KEY_COOP_UNLOCK_REQUESTED, coopUnlockRequested)
            .apply();
    }

    public static FocusGuardConfig loadActiveState(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_ACTIVE_GUARD, false)) return null;

        FocusGuardConfig c = new FocusGuardConfig();
        c.sessionId = safeStr(prefs.getString(KEY_SESSION_ID, ""), "");
        if (c.sessionId.isEmpty()) return null;
        c.taskTitle = safeStr(prefs.getString(KEY_ACTIVE_TASK_TITLE, "专注学习"), "专注学习");
        c.startedAtMs = prefs.getLong(KEY_ACTIVE_STARTED_AT, System.currentTimeMillis());
        c.endAtMs = prefs.getLong(KEY_ACTIVE_END_AT, 0L);
        c.strictMode = prefs.getBoolean(KEY_ACTIVE_STRICT, true);
        c.forceLock = prefs.getBoolean(KEY_ACTIVE_FORCE_LOCK, false);
        c.coopLockRequired = prefs.getBoolean(KEY_ACTIVE_COOP_LOCK, false);
        c.leaveGraceSec = Math.max(5, prefs.getInt(KEY_ACTIVE_GRACE_SEC, 20));
        c.lockPin = safeStr(prefs.getString(KEY_ACTIVE_LOCK_PIN, ""), "");
        c.pinMode = safeStr(prefs.getString(KEY_ACTIVE_PIN_MODE, "custom"), "custom");
        c.lockMotto = safeStr(prefs.getString(KEY_ACTIVE_LOCK_MOTTO, DEFAULT_LOCK_MOTTO), DEFAULT_LOCK_MOTTO);
        c.soundEnabled = prefs.getBoolean(KEY_ACTIVE_SOUND, true);
        c.vibrateEnabled = prefs.getBoolean(KEY_ACTIVE_VIBRATE, true);
        c.isPaused = prefs.getBoolean(KEY_ACTIVE_PAUSED, false);
        c.startedElapsedAtMs = prefs.getLong(KEY_ACTIVE_STARTED_ELAPSED, 0L);
        c.endElapsedAtMs = prefs.getLong(KEY_ACTIVE_END_ELAPSED, 0L);
        c.remainingDurationMs = prefs.getLong(KEY_ACTIVE_REMAINING_MS, 0L);
        c.distractionCount = prefs.getInt(KEY_DISTRACTION_COUNT, 0);
        c.distractionTotalMs = prefs.getLong(KEY_DISTRACTION_TOTAL_MS, 0L);
        c.unlockedEarlyByPin = prefs.getBoolean(KEY_UNLOCKED_EARLY, false);
        c.coopUnlockRequested = prefs.getBoolean(KEY_COOP_UNLOCK_REQUESTED, false);

        try {
            JSONArray pkgs = new JSONArray(prefs.getString(KEY_ACTIVE_ALLOWED_PKGS, "[]"));
            JSONArray names = new JSONArray(prefs.getString(KEY_ACTIVE_ALLOWED_NAMES, "[]"));
            for (int i = 0; i < pkgs.length(); i++) {
                String p = pkgs.optString(i, "").trim();
                if (p.isEmpty() || c.allowedPackages.contains(p)) continue;
                c.allowedPackages.add(p);
                c.allowedPkgList.add(p);
                String n = i < names.length() ? names.optString(i, p).trim() : p;
                c.allowedNameList.add(n.isEmpty() ? p : n);
            }
        } catch (Exception ignored) {
        }
        return c;
    }

    public static boolean hasActiveState(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(KEY_ACTIVE_GUARD, false);
    }

    public static void updatePersistedCoopLock(Context ctx, boolean required) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (prefs.getBoolean(KEY_ACTIVE_GUARD, false)) {
            prefs.edit().putBoolean(KEY_ACTIVE_COOP_LOCK, required).apply();
        }
    }

    public static void clearActiveState(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean(KEY_ACTIVE_GUARD, false).apply();
    }

    public void persistStats(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_SESSION_ID, sessionId)
            .putInt(KEY_DISTRACTION_COUNT, distractionCount)
            .putLong(KEY_DISTRACTION_TOTAL_MS, distractionTotalMs)
            .putBoolean(KEY_UNLOCKED_EARLY, unlockedEarlyByPin)
            .putBoolean(KEY_COOP_UNLOCK_REQUESTED, coopUnlockRequested)
            .apply();
    }

    public void rebaseMonotonic(long newRemainingMs) {
        long safeRemain = Math.max(0L, newRemainingMs);
        long nowElapsed = SystemClock.elapsedRealtime();
        this.remainingDurationMs = safeRemain;
        this.startedElapsedAtMs = nowElapsed;
        this.endElapsedAtMs = nowElapsed + safeRemain;
    }

    public boolean isMonotonicValid(long nowElapsed) {
        return endElapsedAtMs > 0L && startedElapsedAtMs > 0L && nowElapsed >= startedElapsedAtMs;
    }

    public long getRemainingMs(long nowWall, long nowElapsed) {
        if (endAtMs <= 0L) return 0L;
        if (isMonotonicValid(nowElapsed)) {
            return Math.max(0L, endElapsedAtMs - nowElapsed);
        }
        return Math.max(0L, endAtMs - nowWall);
    }

    public boolean isDue(long nowWall, long nowElapsed) {
        if (endAtMs <= 0L) return false;
        if (isMonotonicValid(nowElapsed)) {
            return nowElapsed >= endElapsedAtMs;
        }
        return nowWall >= endAtMs;
    }

    public boolean isPackageAllowed(String pkg) {
        return isPackageAllowed(pkg, "");
    }

    public boolean isPackageAllowed(String pkg, String className) {
        if (pkg == null || pkg.isEmpty()) return false;
        if (allowedPackages.contains(pkg)) return true;
        // 仅放行 Google App 中属于 Gemini/语音助手的 Activity，避免连带放行 Discover/网页搜索
        if ("com.google.android.googlequicksearchbox".equals(pkg)
            && allowedPackages.contains("com.google.android.apps.bard")) {
            if (className == null || className.trim().isEmpty()) return true;
            String lower = className.toLowerCase(java.util.Locale.US);
            return lower.contains("assistant")
                || lower.contains("robin")
                || lower.contains("bard")
                || lower.contains("opa")
                || lower.contains("voice")
                || lower.contains("gemini");
        }
        return false;
    }

    public String getAllowedAppLabel(String pkg) {
        if (pkg == null || pkg.isEmpty()) return "";
        for (int i = 0; i < allowedPkgList.size(); i++) {
            if (pkg.equals(allowedPkgList.get(i))) {
                return i < allowedNameList.size() ? allowedNameList.get(i) : pkg;
            }
        }
        if ("com.google.android.googlequicksearchbox".equals(pkg)
            && allowedPackages.contains("com.google.android.apps.bard")) {
            return "Gemini";
        }
        return "";
    }

    public static String safeStr(String s, String fallback) {
        return (s == null || s.trim().isEmpty()) ? fallback : s.trim();
    }
}
