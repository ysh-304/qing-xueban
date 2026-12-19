import { useCallback, useEffect, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useAppData } from '../context/AppDataContext';
import { DEFAULT_LOCK_MOTTO } from '../db/defaults';
import {
  checkFocusGuardPermissions,
  launchNativeApp,
  openFocusAccessibilitySettings,
  openFocusAppDetailsSettings,
  openFocusBatteryOptimizationSettings,
  openFocusOverlaySettings,
  openFocusUsageAccessSettings,
  requestFocusNotificationPermission,
  type FocusGuardPermissions,
} from '../utils/focusGuard';
import type { AllowedAppItem } from '../types/models';

const DEFAULT_PERMS: FocusGuardPermissions = {
  notificationGranted: false,
  overlayGranted: false,
  usageStatsGranted: false,
  batteryUnrestricted: true,
  accessibilityGranted: false,
  isXiaomiDevice: false,
};

/** 统一封装严格专注、强制锁机开关、激励语、允许应用白名单及三项系统权限管理 */
export function useFocusGuardControls() {
  const { settings, updateSettings, toast } = useAppData();
  const [perms, setPerms] = useState<FocusGuardPermissions>(DEFAULT_PERMS);

  const forceLock = Boolean(settings.forceLockDefault);
  const strictMode = Boolean(settings.strictModeDefault || forceLock);
  const lockMotto = (settings.focusLockMotto ?? '').trim() || DEFAULT_LOCK_MOTTO;
  const allowedApps = settings.focusAllowedApps ?? [];

  const refreshPermissions = useCallback(async () => {
    const next = await checkFocusGuardPermissions();
    setPerms(next);
    return next;
  }, []);

  useEffect(() => {
    void refreshPermissions();
    if (!Capacitor.isNativePlatform()) return;
    let handle: { remove: () => Promise<void> } | null = null;
    void CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void refreshPermissions();
    }).then((h) => {
      handle = h;
    });
    return () => {
      void handle?.remove();
    };
  }, [refreshPermissions]);

  const requestNotification = useCallback(async () => {
    const granted = await requestFocusNotificationPermission();
    setPerms((p) => ({ ...p, notificationGranted: granted }));
    toast(granted ? '已开启即时预警通知权限' : '请在系统设置中允许通知', granted ? 'success' : 'warning');
    return granted;
  }, [toast]);

  const requestOverlay = useCallback(async () => {
    const granted = await openFocusOverlaySettings();
    setPerms((p) => ({ ...p, overlayGranted: granted }));
    toast(granted ? '已开启悬浮窗锁屏权限' : '未开启悬浮窗权限', granted ? 'success' : 'warning');
    return granted;
  }, [toast]);

  const requestUsageAccess = useCallback(async () => {
    const granted = await openFocusUsageAccessSettings();
    setPerms((p) => ({ ...p, usageStatsGranted: granted }));
    toast(
      granted ? '已开启应用使用情况权限，锁机可安全放行白名单应用' : '未开启应用使用情况权限',
      granted ? 'success' : 'warning',
    );
    return granted;
  }, [toast]);

  const requestBatteryUnrestricted = useCallback(async () => {
    const granted = await openFocusBatteryOptimizationSettings();
    setPerms((p) => ({ ...p, batteryUnrestricted: granted }));
    toast(
      granted ? '已开启后台防冻结（省电无限制）' : '请在系统省电策略中选择「无限制」',
      granted ? 'success' : 'warning',
    );
    return granted;
  }, [toast]);

  const requestAccessibilityGuard = useCallback(async () => {
    const granted = await openFocusAccessibilitySettings();
    setPerms((p) => ({ ...p, accessibilityGranted: granted }));
    toast(
      granted ? '已开启极速窗口守护，退出白名单即刻识别' : '未开启极速窗口守护（无障碍）',
      granted ? 'success' : 'warning',
    );
    return granted;
  }, [toast]);

  const openAppDetails = useCallback(async () => {
    await openFocusAppDetailsSettings();
    await refreshPermissions();
  }, [refreshPermissions]);

  const toggleStrictMode = useCallback(async () => {
    if (strictMode) {
      await updateSettings({ strictModeDefault: false, forceLockDefault: false });
      return;
    }
    await updateSettings({ strictModeDefault: true });
    if (!perms.notificationGranted) {
      const granted = await requestFocusNotificationPermission();
      setPerms((p) => ({ ...p, notificationGranted: granted }));
    }
  }, [strictMode, perms.notificationGranted, updateSettings]);

  const toggleForceLock = useCallback(
    async (onNeedPinSetup: () => void) => {
      if (forceLock) {
        await updateSettings({ forceLockDefault: false });
        toast('已关闭强制锁手机（已记住你的选择）', 'info');
        return;
      }
      if (Capacitor.isNativePlatform()) {
        const latest = await refreshPermissions();
        if (!latest.overlayGranted) {
          const granted = await openFocusOverlaySettings();
          setPerms((p) => ({ ...p, overlayGranted: granted }));
          if (!granted) {
            toast('需开启「显示在其他应用上层」权限才能弹出全局锁屏遮罩', 'warning');
            return;
          }
        }
        if (!latest.notificationGranted) {
          const n = await requestFocusNotificationPermission();
          setPerms((p) => ({ ...p, notificationGranted: n }));
        }
      }
      if ((settings.focusLockPinMode ?? 'custom') === 'custom' && !settings.focusLockPin) {
        onNeedPinSetup();
        return;
      }
      await updateSettings({ strictModeDefault: true, forceLockDefault: true });
      toast('已开启强制锁手机（自动记忆状态，仅支持纯数字密码解锁）', 'success');
    },
    [forceLock, refreshPermissions, settings.focusLockPinMode, settings.focusLockPin, toast, updateSettings],
  );

  const saveMotto = useCallback(
    async (motto: string) => {
      await updateSettings({ focusLockMotto: motto });
      toast('锁屏激励语已保存', 'success');
    },
    [toast, updateSettings],
  );

  const saveAllowedApps = useCallback(
    async (apps: AllowedAppItem[]) => {
      await updateSettings({ focusAllowedApps: apps });
      toast(`已保存 ${apps.length} 个锁机允许应用`, 'success');
    },
    [toast, updateSettings],
  );

  const savePinAndEnableLock = useCallback(
    async (pin: string) => {
      await updateSettings({
        focusLockPin: pin,
        focusLockPinMode: 'custom',
        strictModeDefault: true,
        forceLockDefault: true,
      });
      toast('锁屏密码已设置并开启强制锁手机（已记住状态）', 'success');
    },
    [toast, updateSettings],
  );

  const savePinOnly = useCallback(
    async (pin: string) => {
      await updateSettings({ focusLockPin: pin, focusLockPinMode: 'custom' });
      toast('专注锁屏密码已更新', 'success');
    },
    [toast, updateSettings],
  );

  const launchAllowedApp = useCallback(
    async (packageName: string, appName: string) => {
      if (!Capacitor.isNativePlatform()) {
        toast(`网页预览模式无法直接拉起「${appName}」，请在安卓手机版使用`, 'info');
        return;
      }
      const latest = await refreshPermissions();
      if (!latest.usageStatsGranted && !latest.accessibilityGranted) {
        const ok = await requestUsageAccess();
        if (!ok) return;
      }
      const launched = await launchNativeApp(packageName);
      if (!launched) {
        toast(`未找到「${appName}」的启动入口`, 'warning');
      }
    },
    [refreshPermissions, requestUsageAccess, toast],
  );

  return {
    strictMode,
    forceLock,
    lockMotto,
    allowedApps,
    perms,
    refreshPermissions,
    toggleStrictMode,
    toggleForceLock,
    requestNotification,
    requestOverlay,
    requestUsageAccess,
    requestBatteryUnrestricted,
    requestAccessibilityGuard,
    openAppDetails,
    saveMotto,
    saveAllowedApps,
    savePinAndEnableLock,
    savePinOnly,
    launchAllowedApp,
  };
}
