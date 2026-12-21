import { useEffect, useState } from 'react';
import { getLocalDateKey } from '../utils/dateAndStats';
import { subscribeAppActive } from '../utils/appLifecycle';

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
    const unsub = subscribeAppActive(sync);

    return () => {
      window.clearInterval(timerId);
      unsub();
    };
  }, []);

  return todayKey;
}
