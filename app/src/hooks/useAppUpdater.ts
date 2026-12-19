import { useCallback, useEffect, useState } from 'react';
import { APP_VERSION } from '../constants/version';
import {
  IGNORED_UPDATE_VERSION_KEY,
  checkForAppUpdate,
  createFallbackCurrentReleaseInfo,
  getAutoUpdateEnabled,
  setAutoUpdateEnabled,
  type RemoteReleaseInfo,
} from '../utils/updater';

export function useAppUpdater(
  notify: (msg: string, tone?: 'info' | 'success' | 'warning') => void,
) {
  const [autoUpdateEnabled, setAutoUpdateEnabledState] = useState<boolean>(() =>
    getAutoUpdateEnabled(),
  );
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [latestRelease, setLatestRelease] = useState<RemoteReleaseInfo | null>(null);

  // 启动后延迟 1.2 秒静默检查一次 GitHub 新版本推送
  useEffect(() => {
    if (!autoUpdateEnabled) return;
    const timer = window.setTimeout(async () => {
      const res = await checkForAppUpdate();
      if (!res.ok) return;
      setLatestRelease(res.info);
      if (res.info.hasUpdate) {
        try {
          const ignored = localStorage.getItem(IGNORED_UPDATE_VERSION_KEY);
          if (ignored !== res.info.version) {
            setUpdateModalOpen(true);
          }
        } catch {
          setUpdateModalOpen(true);
        }
      }
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [autoUpdateEnabled]);

  const toggleAutoUpdate = useCallback(
    (nextEnabled: boolean) => {
      setAutoUpdateEnabledState(nextEnabled);
      setAutoUpdateEnabled(nextEnabled);
      notify(
        nextEnabled
          ? '已开启自动更新：打开软件时将自动检测新版本'
          : '已关闭启动自动检测，你仍可随时手动检查更新',
        'info',
      );
    },
    [notify],
  );

  const openUpdaterPanel = useCallback(async () => {
    if (latestRelease) {
      setUpdateModalOpen(true);
      return;
    }
    setCheckingUpdate(true);
    const res = await checkForAppUpdate();
    setCheckingUpdate(false);
    setLatestRelease(res.ok ? res.info : createFallbackCurrentReleaseInfo());
    setUpdateModalOpen(true);
  }, [latestRelease]);

  const manualCheckUpdate = useCallback(async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    const res = await checkForAppUpdate();
    setCheckingUpdate(false);
    if (!res.ok) {
      notify(res.error, 'warning');
      return;
    }
    setLatestRelease(res.info);
    if (res.info.hasUpdate) {
      setUpdateModalOpen(true);
    } else {
      notify(`当前已是最新版本 v${APP_VERSION}`, 'success');
    }
  }, [checkingUpdate, notify]);

  const ignoreVersion = useCallback(
    (ver: string) => {
      try {
        localStorage.setItem(IGNORED_UPDATE_VERSION_KEY, ver);
      } catch {
        // 忽略存储异常
      }
      notify(`已暂时忽略 v${ver} 更新弹窗，仍可在「我的」中手动检查`, 'info');
    },
    [notify],
  );

  return {
    autoUpdateEnabled,
    updateModalOpen,
    setUpdateModalOpen,
    checkingUpdate,
    latestRelease,
    toggleAutoUpdate,
    openUpdaterPanel,
    manualCheckUpdate,
    ignoreVersion,
  };
}
