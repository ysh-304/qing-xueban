import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { ExternalLink, RefreshCw } from 'lucide-react';
import {
  APP_VERSION,
  GITHUB_OWNER,
  GITHUB_RELEASES_URL,
  GITHUB_REPO,
} from '../constants/version';
import {
  checkNativeInstallPermission,
  openExternalDownload,
  requestNativeInstallPermission,
  type RemoteReleaseInfo,
} from '../utils/updater';

interface AutoUpdateCardProps {
  autoUpdateEnabled: boolean;
  onToggleAutoUpdate: (enabled: boolean) => void;
  checkingUpdate: boolean;
  latestRelease: RemoteReleaseInfo | null;
  onCheckUpdate: () => void;
  onOpenUpdaterPanel: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'warning') => void;
}

export function AutoUpdateCard({
  autoUpdateEnabled,
  onToggleAutoUpdate,
  checkingUpdate,
  latestRelease,
  onCheckUpdate,
  onOpenUpdaterPanel,
  onNotify,
}: AutoUpdateCardProps) {
  const [installPermGranted, setInstallPermGranted] = useState<boolean | null>(null);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    checkNativeInstallPermission()
      .then((granted) => setInstallPermGranted(granted))
      .catch(() => {});
  }, []);

  const handleGrantInstallPerm = async () => {
    const granted = await requestNativeInstallPermission();
    setInstallPermGranted(granted);
    onNotify(
      granted
        ? '已开启应用内直装权限，后续新版本可一键自动覆盖安装'
        : '尚未开启未知来源安装权限，仍可在更新时随时开启',
      granted ? 'success' : 'info',
    );
  };

  return (
    <section className="overflow-hidden divide-y divide-slate-100 rounded-3xl border border-slate-200/80 bg-white shadow-sm dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-3 p-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
              自动更新
            </span>
            <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-blue-700 dark:bg-blue-950/60 dark:text-sky-300">
              v{APP_VERSION}
            </span>
            {latestRelease?.hasUpdate && (
              <span className="animate-pulse rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-bold text-white">
                有新版 v{latestRelease.version}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {autoUpdateEnabled
              ? '已开启 · 打开软件自动检测新版本并弹窗推送升级'
              : '已关闭 · 仅在点击下方“检查更新”时手动检测'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onToggleAutoUpdate(!autoUpdateEnabled)}
          className={`relative h-6 w-11 shrink-0 rounded-full transition ${
            autoUpdateEnabled ? 'bg-blue-700' : 'bg-slate-300 dark:bg-slate-600'
          }`}
          aria-label="切换自动更新开关"
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${
              autoUpdateEnabled ? 'left-5.5' : 'left-0.5'
            }`}
          />
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 bg-slate-50/70 px-4 py-3 dark:bg-slate-800/50">
        <div className="min-w-0 truncate text-xs text-slate-500 dark:text-slate-400">
          更新源：GitHub ({GITHUB_OWNER}/{GITHUB_REPO})
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenUpdaterPanel}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {latestRelease?.hasUpdate ? '立即升级' : '更新器'}
          </button>
          <button
            type="button"
            disabled={checkingUpdate}
            onClick={onCheckUpdate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-800 disabled:opacity-60"
          >
            <RefreshCw className={`h-3 w-3 ${checkingUpdate ? 'animate-spin' : ''}`} />
            <span>{checkingUpdate ? '检测中...' : '检查更新'}</span>
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between px-4 py-2.5 text-[11px] text-slate-400">
        {Capacitor.isNativePlatform() ? (
          installPermGranted ? (
            <span className="font-medium text-emerald-600 dark:text-emerald-400">
              ✓ 已开启应用内直装权限（更新不走浏览器，免拦截）
            </span>
          ) : (
            <button
              type="button"
              onClick={() => void handleGrantInstallPerm()}
              className="text-left font-semibold text-blue-700 underline dark:text-sky-400"
            >
              点此预先开启“允许应用内直接安装更新”权限 ›
            </button>
          )
        ) : (
          <span>App 内原生下载直装 + 转发 QQ 双通道防拦截</span>
        )}
        <button
          type="button"
          onClick={() => openExternalDownload(GITHUB_RELEASES_URL)}
          className="ml-2 inline-flex shrink-0 items-center gap-0.5 font-medium text-blue-700 dark:text-sky-400"
        >
          发布页 <ExternalLink className="h-3 w-3" />
        </button>
      </div>
    </section>
  );
}
