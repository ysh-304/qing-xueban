import { Capacitor, registerPlugin } from '@capacitor/core';

export interface FocusGuardPermissions {
  notificationGranted: boolean;
  overlayGranted: boolean;
  usageStatsGranted: boolean;
  batteryUnrestricted: boolean;
  accessibilityGranted: boolean;
  isXiaomiDevice: boolean;
}

export interface InstalledAppInfo {
  packageName: string;
  appName: string;
  isSystemApp: boolean;
  iconDataUrl?: string;
}

export interface FocusGuardStats {
  sessionId: string;
  distractionCount: number;
  distractionTotalMs: number;
  unlockedEarlyByPin: boolean;
  coopUnlockRequested?: boolean;
  remainingMs?: number;
}

interface FocusGuardNative {
  checkPermissions(): Promise<FocusGuardPermissions>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  openOverlaySettings(): Promise<{ granted: boolean }>;
  openUsageAccessSettings(): Promise<{ granted: boolean }>;
  openBatteryOptimizationSettings(): Promise<{ granted: boolean }>;
  openAccessibilitySettings(): Promise<{ granted: boolean }>;
  openAppDetailsSettings(): Promise<{ ok: boolean }>;
  listInstalledApps(): Promise<{ apps: InstalledAppInfo[] }>;
  launchApp(options: { packageName: string }): Promise<{ ok: boolean }>;
  setKeepScreenOn(options: { enabled: boolean }): Promise<{ ok: boolean }>;
  isGuardRunning(): Promise<{ running: boolean; sessionId: string; remainingMs?: number }>;
  startGuard(options: {
    sessionId: string;
    taskTitle: string;
    startedAtMs: number;
    endAtMs: number;
    strictMode: boolean;
    forceLock: boolean;
    coopLockRequired?: boolean;
    leaveGraceSec: number;
    lockPin: string;
    pinMode: 'custom' | 'random';
    lockMotto: string;
    allowedPackages: string[];
    allowedAppNames: string[];
    soundEnabled: boolean;
    vibrateEnabled: boolean;
  }): Promise<{ ok: boolean }>;
  pauseGuard(): Promise<void>;
  resumeGuard(options: { endAtMs: number }): Promise<void>;
  stopGuard(): Promise<void>;
  updateCoopLockState(options: { required: boolean }): Promise<void>;
  consumeGuardStats(): Promise<FocusGuardStats>;
}

const FocusGuard = registerPlugin<FocusGuardNative>('FocusGuard');

export function validateCustomPin(pin: string): { ok: boolean; message?: string } {
  if (!/^\d{4,6}$/.test(pin)) {
    return { ok: false, message: '请输入 4~6 位纯数字密码' };
  }
  return { ok: true };
}

export function generateRandomPin(length: number = 6): string {
  const safeLen = Math.min(6, Math.max(4, length));
  let out = '';
  for (let i = 0; i < safeLen; i++) {
    out += String(Math.floor(Math.random() * 10));
  }
  return out;
}

export function verifyLockPin(input: string, expected: string): boolean {
  const exp = expected.trim();
  if (!exp) return false;
  return input.trim() === exp;
}

export function normalizeLockMotto(raw: string | undefined, fallback: string, maxLen: number = 60): string {
  const cleaned = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

export function filterInstalledApps(
  apps: InstalledAppInfo[],
  query: string,
  category: 'user' | 'system' | 'all',
): InstalledAppInfo[] {
  const q = query.trim().toLowerCase();
  return apps.filter((app) => {
    if (category === 'user' && app.isSystemApp) return false;
    if (category === 'system' && !app.isSystemApp) return false;
    if (!q) return true;
    return (
      app.appName.toLowerCase().includes(q) ||
      app.packageName.toLowerCase().includes(q)
    );
  });
}

export async function checkFocusGuardPermissions(): Promise<FocusGuardPermissions> {
  if (!Capacitor.isNativePlatform()) {
    const webGranted =
      typeof Notification !== 'undefined' ? Notification.permission === 'granted' : false;
    return {
      notificationGranted: webGranted,
      overlayGranted: false,
      usageStatsGranted: false,
      batteryUnrestricted: true,
      accessibilityGranted: false,
      isXiaomiDevice: false,
    };
  }
  try {
    const res = await FocusGuard.checkPermissions();
    return {
      notificationGranted: Boolean(res.notificationGranted),
      overlayGranted: Boolean(res.overlayGranted),
      usageStatsGranted: Boolean(res.usageStatsGranted),
      batteryUnrestricted: Boolean(res.batteryUnrestricted),
      accessibilityGranted: Boolean(res.accessibilityGranted),
      isXiaomiDevice: Boolean(res.isXiaomiDevice),
    };
  } catch {
    return {
      notificationGranted: false,
      overlayGranted: false,
      usageStatsGranted: false,
      batteryUnrestricted: false,
      accessibilityGranted: false,
      isXiaomiDevice: false,
    };
  }
}

export async function requestFocusNotificationPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    if (typeof Notification === 'undefined') return false;
    try {
      const res = await Notification.requestPermission();
      return res === 'granted';
    } catch {
      return false;
    }
  }
  try {
    const res = await FocusGuard.requestNotificationPermission();
    return Boolean(res.granted);
  } catch {
    return false;
  }
}

export async function openFocusOverlaySettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await FocusGuard.openOverlaySettings();
    return Boolean(res.granted);
  } catch {
    return false;
  }
}

export async function openFocusUsageAccessSettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await FocusGuard.openUsageAccessSettings();
    return Boolean(res.granted);
  } catch {
    return false;
  }
}

export async function openFocusBatteryOptimizationSettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await FocusGuard.openBatteryOptimizationSettings();
    return Boolean(res.granted);
  } catch {
    return false;
  }
}

export async function openFocusAccessibilitySettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await FocusGuard.openAccessibilitySettings();
    return Boolean(res.granted);
  } catch {
    return false;
  }
}

export async function openFocusAppDetailsSettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await FocusGuard.openAppDetailsSettings();
    return Boolean(res.ok);
  } catch {
    return false;
  }
}

export async function listInstalledAndroidApps(): Promise<InstalledAppInfo[]> {
  if (!Capacitor.isNativePlatform()) return [];
  try {
    const res = await FocusGuard.listInstalledApps();
    return Array.isArray(res?.apps) ? res.apps : [];
  } catch {
    return [];
  }
}

export async function launchNativeApp(packageName: string): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || !packageName) return false;
  try {
    const res = await FocusGuard.launchApp({ packageName });
    return Boolean(res.ok);
  } catch {
    return false;
  }
}

export async function isNativeFocusGuardRunning(sessionId?: string): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await FocusGuard.isGuardRunning();
    if (!res?.running) return false;
    return sessionId ? res.sessionId === sessionId : true;
  } catch {
    return false;
  }
}

/** 读取原生单调时钟计算的真实剩余毫秒数（防系统时间被调快伪造到点），未运行返回 null */
export async function getNativeGuardRemainingMs(sessionId: string): Promise<number | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const res = await FocusGuard.isGuardRunning();
    if (!res?.running || res.sessionId !== sessionId) return null;
    return typeof res.remainingMs === 'number' && res.remainingMs >= 0 ? res.remainingMs : null;
  } catch {
    return null;
  }
}

export async function startNativeFocusGuard(options: {
  sessionId: string;
  taskTitle: string;
  startedAtMs: number;
  endAtMs: number;
  strictMode: boolean;
  forceLock: boolean;
  coopLockRequired?: boolean;
  leaveGraceSec: number;
  lockPin: string;
  pinMode: 'custom' | 'random';
  lockMotto: string;
  allowedPackages: string[];
  allowedAppNames: string[];
  soundEnabled: boolean;
  vibrateEnabled: boolean;
}): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await FocusGuard.startGuard(options);
  } catch {
    // 忽略部分老系统服务拉起异常
  }
}

export async function pauseNativeFocusGuard(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await FocusGuard.pauseGuard();
  } catch {}
}

export async function resumeNativeFocusGuard(endAtMs: number): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await FocusGuard.resumeGuard({ endAtMs });
  } catch {}
}

export async function stopNativeFocusGuard(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await FocusGuard.stopGuard();
  } catch {}
}

export async function updateNativeCoopLockState(required: boolean): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await FocusGuard.updateCoopLockState({ required });
  } catch {}
}

export async function consumeNativeGuardStats(): Promise<FocusGuardStats | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await FocusGuard.consumeGuardStats();
  } catch {
    return null;
  }
}

let webWakeLock: { release?: () => Promise<void> } | null = null;

/** 控制屏幕常亮（原生优先通过 Window FLAG，网页端优雅降级至 Wake Lock API） */
export async function setNativeKeepScreenOn(enabled: boolean): Promise<boolean> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await FocusGuard.setKeepScreenOn({ enabled });
      return Boolean(res?.ok);
    } catch {
      return false;
    }
  }
  try {
    const wl = (navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release?: () => Promise<void> }> };
    }).wakeLock;
    if (enabled && wl?.request) {
      webWakeLock = await wl.request('screen');
      return true;
    }
    if (!enabled && webWakeLock?.release) {
      await webWakeLock.release();
      webWakeLock = null;
      return true;
    }
  } catch {
    // 网页环境不支持或被策略拒绝时静默降级
  }
  return false;
}
