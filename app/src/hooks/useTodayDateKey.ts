import { useEffect, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { getLocalDateKey } from '../utils/dateAndStats';

/**
 * 响应式维护本地日期键（YYYY-MM-DD），跨零点或切回前台时自动翻日。
 */
export function useTodayDateKey(): string {
  const [todayKey, setTodayKey] = useState<string>(() => getLocalDateKey());

  useEffect(() => {
    const sync = () => {
      const next = getLocalDateKey();
      setTodayKey((prev) => (prev === next ? prev : next));
    };

    const timerId = window.setInterval(sync, 30_000);
    const onVis = () => {
      if (!document.hidden) sync();
    };
    document.addEventListener('visibilitychange', onVis);

    let capHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) sync();
      }).then((h) => {
        capHandle = h;
      });
    }

    return () => {
      window.clearInterval(timerId);
      document.removeEventListener('visibilitychange', onVis);
      void capHandle?.remove();
    };
  }, []);

  return todayKey;
}
