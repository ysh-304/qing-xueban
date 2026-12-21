import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Check,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Smartphone,
  X,
} from 'lucide-react';
import { ModalShell } from './ModalShell';
import {
  filterInstalledApps,
  listInstalledAndroidApps,
  type InstalledAppInfo,
} from '../utils/focusGuard';
import type { AllowedAppItem } from '../types/models';

interface AllowedAppsModalProps {
  open: boolean;
  selected: AllowedAppItem[];
  usageStatsGranted: boolean;
  accessibilityGranted?: boolean;
  onRequestUsageAccess: () => Promise<boolean>;
  onClose: () => void;
  onSave: (apps: AllowedAppItem[]) => Promise<void> | void;
}

const AVATAR_COLORS = [
  'bg-blue-600',
  'bg-cyan-600',
  'bg-indigo-600',
  'bg-emerald-600',
  'bg-amber-600',
  'bg-violet-600',
  'bg-rose-600',
];

function pickColorClass(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function AllowedAppsModal({
  open,
  selected,
  usageStatsGranted,
  accessibilityGranted = false,
  onRequestUsageAccess,
  onClose,
  onSave,
}: AllowedAppsModalProps) {
  const isNative = Capacitor.isNativePlatform();
  const [draft, setDraft] = useState<AllowedAppItem[]>(selected);
  const [installedApps, setInstalledApps] = useState<InstalledAppInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'user' | 'system' | 'all'>('user');
  const [manualName, setManualName] = useState('');
  const [manualPkg, setManualPkg] = useState('');
  const [saving, setSaving] = useState(false);

  const loadApps = useCallback(async () => {
    if (!isNative) return;
    setLoading(true);
    setLoadError('');
    try {
      const list = await listInstalledAndroidApps();
      setInstalledApps(list);
      if (list.length === 0) {
        setLoadError('未读取到其他可启动应用，请确认已允许读取应用列表权限');
      }
    } catch {
      setLoadError('读取已安装应用失败，请重试');
    } finally {
      setLoading(false);
    }
  }, [isNative]);

  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setDraft(selected);
      setQuery('');
      setCategory('user');
      if (isNative) {
        void loadApps();
      }
    }
    wasOpenRef.current = open;
  }, [open, selected, isNative, loadApps]);

  const selectedSet = useMemo(
    () => new Set(draft.map((a) => a.packageName)),
    [draft],
  );

  const filteredApps = useMemo(
    () => filterInstalledApps(installedApps, query, category),
    [installedApps, query, category],
  );

  const toggleApp = (app: AllowedAppItem) => {
    setDraft((prev) => {
      if (prev.some((item) => item.packageName === app.packageName)) {
        return prev.filter((item) => item.packageName !== app.packageName);
      }
      return [...prev, { packageName: app.packageName, appName: app.appName }];
    });
  };

  const handleAddManual = () => {
    const pkg = manualPkg.trim();
    const name = manualName.trim() || pkg;
    if (!pkg) return;
    setDraft((prev) => {
      if (prev.some((item) => item.packageName === pkg)) return prev;
      return [...prev, { packageName: pkg, appName: name }];
    });
    setManualName('');
    setManualPkg('');
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      await onSave(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell open={open} onClose={onClose} title="强制锁机允许使用的应用" maxWidthClass="max-w-lg">
      <div className="space-y-3">
        {/* 原生前台识别权限提示（无障碍或使用情况二选一即可） */}
        {isNative && !usageStatsGranted && !accessibilityGranted && (
          <div className="flex items-start justify-between gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200">
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <p className="leading-relaxed">
                开启「<strong>极速窗口守护（无障碍）</strong>」或「<strong>应用使用情况权限</strong>」后，锁机可安全放行所选应用并在退出时复锁。
              </p>
            </div>
            <button
              type="button"
              onClick={() => void onRequestUsageAccess()}
              className="shrink-0 rounded-xl bg-amber-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-700"
            >
              去开启
            </button>
          </div>
        )}

        {/* 已选白名单区 */}
        <div className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/70">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              已选允许应用（{draft.length} 个）
            </span>
            {draft.length > 0 && (
              <button
                type="button"
                onClick={() => setDraft([])}
                className="text-[11px] font-medium text-rose-600 hover:underline dark:text-rose-400"
              >
                清空
              </button>
            )}
          </div>
          {draft.length === 0 ? (
            <p className="text-[11px] text-slate-400">
              暂未选择，强制锁机期间将拦截除来电与轻学伴以外的全部其他应用。
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {draft.map((app) => (
                <span
                  key={app.packageName}
                  className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-medium text-blue-800 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-200"
                >
                  <span className="max-w-[120px] truncate">{app.appName}</span>
                  <button
                    type="button"
                    onClick={() => toggleApp(app)}
                    className="rounded-full p-0.5 text-slate-400 hover:text-rose-500"
                    aria-label={`移除 ${app.appName}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* 原生设备应用扫描列表 */}
        {isNative ? (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索应用名称或包名…"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadApps()}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-blue-400 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                title="重新读取手机应用"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              {([
                ['user', '用户应用'],
                ['system', '系统工具'],
                ['all', '全部'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCategory(key)}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                    category === key
                      ? 'bg-white text-blue-800 shadow-sm dark:bg-slate-900 dark:text-sky-300'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
              {loading ? (
                <div className="flex flex-col items-center justify-center gap-2 py-10 text-xs text-slate-500">
                  <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
                  <span>正在读取手机已安装应用…</span>
                </div>
              ) : loadError ? (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800">
                  {loadError}
                </div>
              ) : filteredApps.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800">
                  未找到匹配的应用，可尝试切换分类或关键词
                </div>
              ) : (
                filteredApps.map((app) => {
                  const checked = selectedSet.has(app.packageName);
                  return (
                    <button
                      key={app.packageName}
                      type="button"
                      onClick={() => toggleApp({ packageName: app.packageName, appName: app.appName })}
                      className={`flex w-full items-center gap-3 rounded-2xl border px-3 py-2 text-left transition ${
                        checked
                          ? 'border-blue-500 bg-blue-50/70 dark:border-sky-500 dark:bg-blue-950/40'
                          : 'border-slate-200/80 bg-white hover:border-blue-200 dark:border-slate-800 dark:bg-slate-900'
                      }`}
                    >
                      {app.iconDataUrl ? (
                        <img
                          src={app.iconDataUrl}
                          alt=""
                          className="h-9 w-9 shrink-0 rounded-xl object-cover"
                        />
                      ) : (
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white ${pickColorClass(app.appName)}`}
                        >
                          {app.appName.slice(0, 1)}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                            {app.appName}
                          </span>
                          {app.isSystemApp && (
                            <span className="shrink-0 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                              系统
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[10px] text-slate-400">
                          {app.packageName}
                        </div>
                      </div>
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                          checked
                            ? 'border-blue-600 bg-blue-600 text-white dark:border-sky-400 dark:bg-sky-500'
                            : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {checked && <Check className="h-3.5 w-3.5" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          /* Web 浏览器环境说明与手动条目预演 */
          <div className="space-y-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50/80 p-3.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
            <div className="flex items-start gap-2">
              <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-sky-400" />
              <p className="leading-relaxed">
                安装 <strong>Android 手机版 APK</strong> 后即可自动读取手机已安装应用图标并勾选放行。当前网页版可手动输入应用名称和包名预览配置：
              </p>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                placeholder="应用名（如：百词斩）"
                className="w-1/3 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-900"
              />
              <input
                type="text"
                value={manualPkg}
                onChange={(e) => setManualPkg(e.target.value)}
                placeholder="包名（如：com.jiongji.andriod.card）"
                className="flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-900"
              />
              <button
                type="button"
                onClick={handleAddManual}
                className="flex shrink-0 items-center justify-center rounded-xl bg-blue-700 px-2.5 text-white hover:bg-blue-800"
                title="添加应用"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-2xl border border-slate-200 py-2.5 text-sm font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="rounded-2xl bg-blue-700 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 active:scale-[0.99] disabled:opacity-60"
          >
            {saving ? '保存中…' : `保存允许列表（已选 ${draft.length} 个）`}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
