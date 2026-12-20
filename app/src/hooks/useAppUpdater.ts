import { useCallback, useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { APP_VERSION } from '../constants/version';
import {
  IGNORED_UPDATE_VERSION_KEY,
  checkForAppUpdate,
  createFallbackCurrentReleaseInfo,
  getAutoUpdateEnabled,
  setAutoUpdateEnabled,
  type RemoteReleaseInfo,
} from '../utils/updater';

const AUTO_CHECK_COOLDOWN_MS = 60_000;

/**
 * 应用在线自动更新状态与检测 Hook（冷启动检测、切回前台 60 秒节流复查、手动检测、更新器面板与忽略版本）
 */
export function useAppUpdater(
  notify: (msg: string, tone?: 'info' | 'success' | 'warning') => void,
) {
  const [autoUpdateEnabled, setAutoUpdateEnabledState] = useState<boolean>(() =>
    getAutoUpdateEnabled(),
  );
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [latestRelease, setLatestRelease] = useState<RemoteReleaseInfo | null>(null);

  const lastAutoCheckAtRef = useRef(0);
  const autoCheckInFlightRef = useRef(false);

  const runSilentAutoCheck = useCallback(async (force: boolean) => {
    if (autoCheckInFlightRef.current) return;
    const now = Date.now();
    if (!force && now - lastAutoCheckAtRef.current < AUTO_CHECK_COOLDOWN_MS) {
      return;
    }
    lastAutoCheckAtRef.current = now;
    autoCheckInFlightRef.current = true;
    try {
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
    } finally {
      autoCheckInFlightRef.current = false;
    }
  }, []);

  // 冷启动延迟 800ms 静默并发检测一次新版本
  useEffect(() => {
    if (!autoUpdateEnabled) return;
    const timer = window.setTimeout(() => {
      void runSilentAutoCheck(true);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [autoUpdateEnabled, runSilentAutoCheck]);

  // App 从后台切回前台（或网页切回可见）时自动静默复查（带 60 秒节流）
  useEffect(() => {
    if (!autoUpdateEnabled) return;
    if (Capacitor.isNativePlatform()) {
      const listenerPromise = CapApp.addListener(
        'appStateChange',
        ({ isActive }) => {
          if (isActive) {
            void runSilentAutoCheck(false);
          }
        },
      );
      return () => {
        listenerPromise.then((handle) => handle.remove()).catch(() => {});
      };
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void runSilentAutoCheck(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [autoUpdateEnabled, runSilentAutoCheck]);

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
    if (latestRelease && latestRelease.hasUpdate) {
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
