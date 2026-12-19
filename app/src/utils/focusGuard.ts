import { Capacitor, registerPlugin } from '@capacitor/core';

export interface FocusGuardPermissions {
  notificationGranted: boolean;
  overlayGranted: boolean;
}

export interface FocusGuardStats {
  sessionId: string;
  distractionCount: number;
  distractionTotalMs: number;
  unlockedEarlyByPin: boolean;
}

interface FocusGuardNative {
  checkPermissions(): Promise<FocusGuardPermissions>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  openOverlaySettings(): Promise<{ granted: boolean }>;
  startGuard(options: {
    sessionId: string;
    taskTitle: string;
    endAtMs: number;
    strictMode: boolean;
    forceLock: boolean;
    leaveGraceSec: number;
    lockPin: string;
    pinMode: 'custom' | 'random';
    soundEnabled: boolean;
    vibrateEnabled: boolean;
  }): Promise<{ ok: boolean }>;
  pauseGuard(): Promise<void>;
  resumeGuard(options: { endAtMs: number }): Promise<void>;
  stopGuard(): Promise<void>;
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
  if (!expected) return true;
  return input.trim() === expected.trim();
}

export async function checkFocusGuardPermissions(): Promise<FocusGuardPermissions> {
  if (!Capacitor.isNativePlatform()) {
    const webGranted =
      typeof Notification !== 'undefined' ? Notification.permission === 'granted' : false;
    return { notificationGranted: webGranted, overlayGranted: false };
  }
  try {
    return await FocusGuard.checkPermissions();
  } catch {
    return { notificationGranted: false, overlayGranted: false };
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

export async function startNativeFocusGuard(options: {
  sessionId: string;
  taskTitle: string;
  endAtMs: number;
  strictMode: boolean;
  forceLock: boolean;
  leaveGraceSec: number;
  lockPin: string;
  pinMode: 'custom' | 'random';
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

export async function consumeNativeGuardStats(): Promise<FocusGuardStats | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await FocusGuard.consumeGuardStats();
  } catch {
    return null;
  }
}
