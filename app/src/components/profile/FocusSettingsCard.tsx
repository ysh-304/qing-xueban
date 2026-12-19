import { Capacitor } from '@capacitor/core';
import { Grid2x2Check, LockKeyhole, Quote } from 'lucide-react';
import type { AllowedAppItem, AppSettings } from '../../types/models';
import type { FocusGuardPermissions } from '../../utils/focusGuard';

interface FocusSettingsCardProps {
  settings: AppSettings;
  strictMode: boolean;
  forceLock: boolean;
  lockMotto: string;
  allowedApps: AllowedAppItem[];
  perms: FocusGuardPermissions;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onToggleStrict: () => void;
  onToggleForceLock: () => void;
  onOpenPinModal: () => void;
  onOpenMottoModal: () => void;
  onOpenAllowedAppsModal: () => void;
  onRequestNotification: () => void;
  onRequestOverlay: () => void;
  onRequestUsageAccess: () => void;
  onRequestBatteryUnrestricted: () => void;
  onRequestAccessibilityGuard: () => void;
}

export function FocusSettingsCard(props: FocusSettingsCardProps) {
  const { settings, strictMode, forceLock, lockMotto, allowedApps, perms } = props;

  return (
    <section className="space-y-3 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
        专注与防分心设置
      </div>

      <div className="grid grid-cols-2 gap-3 text-xs">
        <label className="space-y-1">
          <span className="text-slate-500 dark:text-slate-400">默认番茄专注（分钟）</span>
          <input
            type="number"
            min={5}
            max={120}
            value={settings.pomodoroFocusMin}
            onChange={(e) =>
              props.onUpdateSettings({
                pomodoroFocusMin: Math.min(120, Math.max(5, Number(e.target.value) || 25)),
              })
            }
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 tabular-nums outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </label>
        <label className="space-y-1">
          <span className="text-slate-500 dark:text-slate-400">每日火苗达标（分钟）</span>
          <input
            type="number"
            min={10}
            max={480}
            value={settings.dailyGoalMin}
            onChange={(e) =>
              props.onUpdateSettings({
                dailyGoalMin: Math.min(480, Math.max(10, Number(e.target.value) || 30)),
              })
            }
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 tabular-nums outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </label>
      </div>

      <div className="space-y-1.5 pt-1">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-600 dark:text-slate-300">切屏宽限时间（超时才记分心）</span>
          <span className="tabular-nums font-bold text-blue-700 dark:text-sky-400">
            {settings.leaveGraceSec} 秒
          </span>
        </div>
        <input
          type="range"
          min={5}
          max={60}
          step={5}
          value={settings.leaveGraceSec}
          onChange={(e) => props.onUpdateSettings({ leaveGraceSec: Number(e.target.value) })}
          className="w-full"
        />
      </div>

      {[
        {
          label: '严格专注模式（自动记忆上次状态）',
          sub: '防止学一半切出去刷短视频不自知',
          checked: strictMode,
          toggle: props.onToggleStrict,
        },
        {
          label: '强制锁手机（自动记忆上次状态）',
          sub: '定时专注切出即锁屏，仅纯数字密码解锁',
          checked: forceLock,
          toggle: props.onToggleForceLock,
        },
        {
          label: '专注结束提示音',
          sub: '本地合成柔和三和弦铃声',
          checked: settings.soundEnabled,
          toggle: () => props.onUpdateSettings({ soundEnabled: !settings.soundEnabled }),
        },
        {
          label: '震动提醒反馈',
          sub: '开始专注 / 分心归来 / 到点结算时轻震',
          checked: settings.vibrateEnabled,
          toggle: () => props.onUpdateSettings({ vibrateEnabled: !settings.vibrateEnabled }),
        },
      ].map((row) => (
        <div key={row.label} className="flex items-center justify-between gap-3 border-t border-slate-100 pt-2.5 dark:border-slate-800">
          <div>
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">{row.label}</div>
            <div className="text-[11px] text-slate-400">{row.sub}</div>
          </div>
          <button
            type="button"
            onClick={row.toggle}
            className={`relative h-6 w-11 shrink-0 rounded-full transition ${
              row.checked ? 'bg-blue-700' : 'bg-slate-300 dark:bg-slate-600'
            }`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${
                row.checked ? 'left-5.5' : 'left-0.5'
              }`}
            />
          </button>
        </div>
      ))}

      <div className="space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
          <LockKeyhole className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
          <span>强制锁手机解锁方式（禁用指纹/面容）</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => props.onUpdateSettings({ focusLockPinMode: 'custom' })}
            className={`rounded-xl border py-2 text-xs font-semibold transition ${
              (settings.focusLockPinMode ?? 'custom') === 'custom'
                ? 'border-violet-600 bg-violet-50 text-violet-800 dark:border-violet-500 dark:bg-violet-950/50 dark:text-violet-200'
                : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
            }`}
          >
            自定义数字密码
          </button>
          <button
            type="button"
            onClick={() => props.onUpdateSettings({ focusLockPinMode: 'random' })}
            className={`rounded-xl border py-2 text-xs font-semibold transition ${
              settings.focusLockPinMode === 'random'
                ? 'border-violet-600 bg-violet-50 text-violet-800 dark:border-violet-500 dark:bg-violet-950/50 dark:text-violet-200'
                : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
            }`}
          >
            每次随机 6 位口令
          </button>
        </div>
        <button
          type="button"
          onClick={props.onOpenPinModal}
          className="w-full rounded-xl bg-violet-600 py-2 text-xs font-semibold text-white hover:bg-violet-700"
        >
          {settings.focusLockPin ? '修改专注锁屏密码（已设置）' : '设置 4~6 位专注锁屏密码'}
        </button>

        <div className="space-y-2 pt-0.5">
          <button
            type="button"
            onClick={props.onOpenMottoModal}
            className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left transition hover:border-blue-300 dark:border-slate-700 dark:bg-slate-800/70"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                <Quote className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
                <span>编辑锁屏激励语</span>
              </div>
              <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                {lockMotto}
              </div>
            </div>
            <span className="shrink-0 text-[11px] font-semibold text-blue-700 dark:text-sky-400">
              编辑
            </span>
          </button>

          <button
            type="button"
            onClick={props.onOpenAllowedAppsModal}
            className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left transition hover:border-violet-300 dark:border-slate-700 dark:bg-slate-800/70"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                <Grid2x2Check className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                <span>管理锁机允许使用的应用（已选 {allowedApps.length} 个）</span>
              </div>
              <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                {allowedApps.length > 0
                  ? allowedApps.slice(0, 3).map((a) => a.appName).join('、')
                  : '读取手机已安装应用，设置白名单'}
              </div>
            </div>
            <span className="shrink-0 text-[11px] font-semibold text-violet-700 dark:text-violet-400">
              选择
            </span>
          </button>
        </div>

        {Capacitor.isNativePlatform() && (
          <div className="space-y-1.5 pt-1 text-[10px]">
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={props.onRequestNotification}
                className={`rounded-xl border px-1.5 py-2 font-medium ${
                  perms.notificationGranted
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                }`}
              >
                {perms.notificationGranted ? '✓ 通知预警' : '通知预警'}
              </button>
              <button
                type="button"
                onClick={props.onRequestOverlay}
                className={`rounded-xl border px-1.5 py-2 font-medium ${
                  perms.overlayGranted
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                }`}
              >
                {perms.overlayGranted ? '✓ 悬浮窗锁屏' : '悬浮窗锁屏'}
              </button>
              <button
                type="button"
                onClick={props.onRequestUsageAccess}
                className={`rounded-xl border px-1.5 py-2 font-medium ${
                  perms.usageStatsGranted
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                }`}
              >
                {perms.usageStatsGranted ? '✓ 应用识别' : '应用识别(白名单)'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={props.onRequestBatteryUnrestricted}
                className={`rounded-xl border px-2 py-2 font-medium ${
                  perms.batteryUnrestricted
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                }`}
              >
                {perms.batteryUnrestricted ? '✓ 后台防冻结(无限制)' : '后台防冻结(省电无限制)'}
              </button>
              <button
                type="button"
                onClick={props.onRequestAccessibilityGuard}
                className={`rounded-xl border px-2 py-2 font-medium ${
                  perms.accessibilityGranted
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                }`}
              >
                {perms.accessibilityGranted ? '✓ 极速窗口守护(无障碍)' : '极速窗口守护(无障碍)'}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
