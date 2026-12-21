import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

/**
 * 统一订阅应用前后台切换（解决 Capacitor addListener 异步清理竞态与监听器泄漏）
 */
export function subscribeAppActive(
  onVisible: () => void,
  onHidden?: () => void,
  options?: { includeDomVisibility?: boolean },
): () => void {
  const includeDom = options?.includeDomVisibility ?? !Capacitor.isNativePlatform();
  let disposed = false;
  let capHandle: { remove: () => Promise<void> } | null = null;

  const onDomVis = () => {
    if (document.hidden) {
      onHidden?.();
    } else {
      onVisible();
    }
  };

  if (includeDom) {
    document.addEventListener('visibilitychange', onDomVis);
  }

  if (Capacitor.isNativePlatform()) {
    void CapApp.addListener('appStateChange', ({ isActive }) => {
      if (disposed) return;
      if (isActive) onVisible();
      else onHidden?.();
    })
      .then((handle) => {
        if (disposed) {
          void handle.remove().catch(() => {});
        } else {
          capHandle = handle;
        }
      })
      .catch(() => {});
  }

  return () => {
    disposed = true;
    if (includeDom) {
      document.removeEventListener('visibilitychange', onDomVis);
    }
    if (capHandle) {
      const h = capHandle;
      capHandle = null;
      void h.remove().catch(() => {});
    }
  };
}
