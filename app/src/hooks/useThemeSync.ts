import { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { AppSettings } from '../types/models';

export function resolveIsDark(theme: AppSettings['theme']): boolean {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

export function mirrorTheme(theme: AppSettings['theme']): void {
  try {
    localStorage.setItem('qxb_theme', theme);
  } catch {
    // 忽略本地镜像异常
  }
}

/** 同步系统深色模式偏好、HTML dark 类名、meta theme-color 与原生状态栏 */
export function useThemeSync(theme: AppSettings['theme']): boolean {
  const [systemDarkTick, setSystemDarkTick] = useState(0);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => setSystemDarkTick((n) => n + 1);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  const isDark = useMemo(() => {
    void systemDarkTick;
    return resolveIsDark(theme);
  }, [theme, systemDarkTick]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark ? '#0F172A' : '#1E3A8A');
    if (Capacitor.isNativePlatform()) {
      StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
      StatusBar.setBackgroundColor({ color: isDark ? '#0F172A' : '#1E3A8A' }).catch(() => {});
    }
  }, [isDark]);

  return isDark;
}
