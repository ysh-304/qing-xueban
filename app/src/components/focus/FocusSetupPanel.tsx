import { Capacitor } from '@capacitor/core';
import { BellRing, Grid2x2Check, LockKeyhole, Quote } from 'lucide-react';
import { SubjectPicker } from '../SubjectPicker';
import { computeRecommendedBreakMin } from '../../utils/dateAndStats';
import type { AllowedAppItem, FocusMode, StudyTask, Subject } from '../../types/models';
import type { FocusGuardPermissions } from '../../utils/focusGuard';

const COUNTDOWN_PRESETS = [15, 30, 45, 60, 90, 120];
const POMODORO_PRESETS = [25, 45, 50, 60];

interface FocusSetupPanelProps {
  selectedMode: FocusMode;
  pomodoroMin: number;
  pomodoroShortBreakMin: number;
  pomodoroLongBreakMin: number;
  countdownMin: number;
  todayTasks: StudyTask[];
  subjectMap: Map<string, Subject>;
  selectedTaskId: string;
  selectedSubjectId: string;
  customTitle: string;
  leaveGraceSec: number;
  strictMode: boolean;
  forceLock: boolean;
  lockMotto: string;
  allowedApps: AllowedAppItem[];
  perms: FocusGuardPermissions;
  lockedByGroup?: { teamName: string; onGoMultiplayer: () => void };
  onChangePomodoroMin: (min: number) => void;
  onChangeCountdownMin: (min: number) => void;
  onChangeTaskId: (id: string) => void;
  onChangeSubjectId: (id: string) => void;
  onChangeCustomTitle: (title: string) => void;
  onChangeGraceSec: (sec: number) => void;
  onToggleStrict: () => void;
  onToggleForceLock: () => void;
  onRequestNotification: () => void;
  onRequestUsageAccess: () => void;
  onRequestBatteryUnrestricted: () => void;
  onRequestAccessibilityGuard: () => void;
  onOpenAppDetails: () => void;
  onOpenMottoModal: () => void;
  onOpenAllowedAppsModal: () => void;
}

export function FocusSetupPanel(props: FocusSetupPanelProps) {
  const {
    selectedMode,
    pomodoroMin,
    pomodoroShortBreakMin,
    pomodoroLongBreakMin,
    countdownMin,
    todayTasks,
    subjectMap,
    selectedTaskId,
    selectedSubjectId,
    customTitle,
    leaveGraceSec,
    strictMode,
    forceLock,
    lockMotto,
    allowedApps,
    perms,
    lockedByGroup,
  } = props;
  const isGroupLocked = Boolean(lockedByGroup);

  return (
    <section className="space-y-3 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {lockedByGroup && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-blue-200 bg-blue-50/90 px-3 py-2 text-xs text-blue-900 dark:border-blue-800/70 dark:bg-blue-950/40 dark:text-sky-200">
          <span className="truncate font-medium">
            已锁定「{lockedByGroup.teamName}」全组统一专注规则
          </span>
          <button
            type="button"
            onClick={lockedByGroup.onGoMultiplayer}
            className="shrink-0 font-bold text-blue-700 hover:underline dark:text-sky-300"
          >
            去共学页 →
          </button>
        </div>
      )}

      {selectedMode === 'pomodoro' && (
        <div>
          <div className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
            番茄钟档位（支持自定义 1~240 分钟）
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {POMODORO_PRESETS.map((m) => {
              const brk = computeRecommendedBreakMin({
                mode: 'pomodoro',
                targetDurationSec: m * 60,
                completedPomodoroRound: 0,
                shortBreakMin: pomodoroShortBreakMin,
                longBreakMin: pomodoroLongBreakMin,
              });
              return (
                <button
                  key={m}
                  type="button"
                  disabled={isGroupLocked}
                  onClick={() => props.onChangePomodoroMin(m)}
                  className={`rounded-xl px-3 py-2 text-xs font-semibold tabular-nums transition disabled:opacity-60 ${
                    pomodoroMin === m
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {m} + {brk} 分
                </button>
              );
            })}
            <label className={`inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 ${isGroupLocked ? 'opacity-60' : ''}`}>
              <span>自定义</span>
              <input
                type="number"
                min={1}
                max={240}
                disabled={isGroupLocked}
                value={pomodoroMin}
                onChange={(e) => {
                  const val = Math.min(240, Math.max(1, Math.round(Number(e.target.value) || 25)));
                  props.onChangePomodoroMin(val);
                }}
                className="w-12 rounded-md bg-white px-1 py-0.5 text-center text-xs font-semibold tabular-nums text-slate-900 outline-none dark:bg-slate-900 dark:text-slate-100"
              />
              <span>分</span>
            </label>
          </div>
        </div>
      )}

      {selectedMode === 'countdown' && (
        <div>
          <div className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
            倒计时时长（支持自定义 1~240 分钟）
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {COUNTDOWN_PRESETS.map((m) => (
              <button
                key={m}
                type="button"
                disabled={isGroupLocked}
                onClick={() => props.onChangeCountdownMin(m)}
                className={`rounded-xl px-3 py-2 text-xs font-semibold tabular-nums transition disabled:opacity-60 ${
                  countdownMin === m
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {m} 分钟
              </button>
            ))}
            <label className={`inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 ${isGroupLocked ? 'opacity-60' : ''}`}>
              <span>自定义</span>
              <input
                type="number"
                min={1}
                max={240}
                disabled={isGroupLocked}
                value={countdownMin}
                onChange={(e) => {
                  const val = Math.min(240, Math.max(1, Math.round(Number(e.target.value) || 45)));
                  props.onChangeCountdownMin(val);
                }}
                className="w-12 rounded-md bg-white px-1 py-0.5 text-center text-xs font-semibold tabular-nums text-slate-900 outline-none dark:bg-slate-900 dark:text-slate-100"
              />
              <span>分</span>
            </label>
          </div>
        </div>
      )}

      {todayTasks.length > 0 && (
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
            关联今日待办（可选）
          </label>
          <select
            value={selectedTaskId}
            onChange={(e) => {
              const id = e.target.value;
              props.onChangeTaskId(id);
              const found = todayTasks.find((t) => t.id === id);
              if (found) props.onChangeSubjectId(found.subjectId);
            }}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <option value="">不关联任务，自由专注</option>
            {todayTasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
                {t.subjectId !== 'other' && subjectMap.get(t.subjectId)
                  ? `（${subjectMap.get(t.subjectId)?.name}）`
                  : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      {!selectedTaskId && (
        <div className="space-y-2.5">
          <input
            type="text"
            value={customTitle}
            onChange={(e) => props.onChangeCustomTitle(e.target.value)}
            placeholder="本次专注内容（如：刷一套六级阅读真题）"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <SubjectPicker
            value={selectedSubjectId}
            onChange={props.onChangeSubjectId}
            label="科目标签（可选）"
          />
        </div>
      )}

      <div className="space-y-2.5 rounded-2xl bg-slate-50 p-3.5 dark:bg-slate-800/70">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BellRing className="h-5 w-5 text-blue-700 dark:text-sky-400" />
            <div>
              <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                严格专注（亮屏切出即时提醒）
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                超宽限立即弹横幅预警+响铃震动（每 15 秒催回；熄屏不误报）
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={isGroupLocked}
            onClick={props.onToggleStrict}
            className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-60 ${
              strictMode ? 'bg-blue-700' : 'bg-slate-300 dark:bg-slate-600'
            }`}
            aria-label="切换严格专注模式"
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${
                strictMode ? 'left-5.5' : 'left-0.5'
              }`}
            />
          </button>
        </div>

        {strictMode && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2.5 dark:border-slate-700">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">宽限：</span>
              {[5, 10, 20, 30].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  disabled={isGroupLocked}
                  onClick={() => props.onChangeGraceSec(sec)}
                  className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold tabular-nums disabled:opacity-60 ${
                    leaveGraceSec === sec
                      ? 'bg-blue-700 text-white'
                      : 'bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
            {!perms.notificationGranted && (
              <button
                type="button"
                onClick={props.onRequestNotification}
                className="rounded-lg bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
              >
                点此开启通知提醒
              </button>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-slate-200/70 pt-2.5 dark:border-slate-700">
          <div className="flex items-center gap-2.5">
            <LockKeyhole className="h-5 w-5 text-violet-700 dark:text-violet-400" />
            <div>
              <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                强制锁手机（纯数字密码解锁）
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                禁指纹/面容，切出即全屏锁定；倒计时结束自动解锁
                {Capacitor.isNativePlatform() && !perms.overlayGranted ? ' · 需悬浮窗权限' : ''}
                {forceLock && selectedMode === 'stopwatch' ? ' · 正计时暂不生效，切回番茄钟/倒计时自动生效' : ''}
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={isGroupLocked}
            onClick={props.onToggleForceLock}
            className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-60 ${
              forceLock ? 'bg-violet-600' : 'bg-slate-300 dark:bg-slate-600'
            }`}
            aria-label="切换强制锁手机"
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${
                forceLock ? 'left-5.5' : 'left-0.5'
              }`}
            />
          </button>
        </div>

        <div className="space-y-2 border-t border-slate-200/70 pt-2.5 dark:border-slate-700">
          <div className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 dark:bg-slate-900">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                <Quote className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
                <span>锁屏激励语</span>
              </div>
              <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                {lockMotto}
              </div>
            </div>
            <button
              type="button"
              onClick={props.onOpenMottoModal}
              className="shrink-0 rounded-lg bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-sky-300"
            >
              编辑
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 dark:bg-slate-900">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                <Grid2x2Check className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                <span>锁机允许应用（{allowedApps.length}）</span>
              </div>
              <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                {allowedApps.length > 0
                  ? allowedApps.slice(0, 3).map((a) => a.appName).join('、') +
                    (allowedApps.length > 3 ? ` 等 ${allowedApps.length} 个` : '')
                  : '未设置，锁机时禁用全部其他应用'}
              </div>
            </div>
            <button
              type="button"
              onClick={props.onOpenAllowedAppsModal}
              className="shrink-0 rounded-lg bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-700 hover:bg-violet-100 dark:bg-violet-950/60 dark:text-violet-300"
            >
              选择应用
            </button>
          </div>

          {allowedApps.length > 0 && Capacitor.isNativePlatform() && !perms.usageStatsGranted && !perms.accessibilityGranted && (
            <button
              type="button"
              onClick={props.onRequestUsageAccess}
              className="w-full rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-semibold text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300"
            >
              需开启「应用使用情况权限」才能放行白名单应用，点此授权
            </button>
          )}

          {Capacitor.isNativePlatform() &&
            (strictMode || forceLock) &&
            (!perms.batteryUnrestricted || (allowedApps.length > 0 && !perms.accessibilityGranted)) && (
              <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50/90 p-2.5 dark:border-sky-900/70 dark:bg-sky-950/40">
                {!perms.batteryUnrestricted && (
                  <button
                    type="button"
                    onClick={props.onRequestBatteryUnrestricted}
                    className="w-full rounded-lg bg-sky-600 px-3 py-2 text-left text-[11px] text-white transition hover:bg-sky-700"
                  >
                    <div className="font-bold">一键开启后台防冻结（省电无限制）</div>
                    <div className="mt-0.5 text-[10px] text-sky-100">
                      防止小米 / 华为 / OPPO / vivo 冻结后台导致退出白名单不锁屏
                    </div>
                  </button>
                )}
                {allowedApps.length > 0 && !perms.accessibilityGranted && (
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={props.onRequestAccessibilityGuard}
                      className="w-full rounded-lg border border-violet-300 bg-white px-3 py-2 text-left text-[11px] text-violet-900 transition hover:bg-violet-50 dark:border-violet-800 dark:bg-slate-900 dark:text-violet-200"
                    >
                      <div className="font-bold">开启极速窗口守护（无障碍 · 推荐）</div>
                      <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                        0.1 秒识别退出白名单并复锁，仅读包名、绝不读取屏幕文字与隐私
                      </div>
                    </button>
                    {perms.isXiaomiDevice && (
                      <div className="flex items-center justify-between gap-2 px-1 text-[10px] text-slate-600 dark:text-slate-300">
                        <span>小米/红米如开关呈灰色，请先点右上角「允许受限制的设置」</span>
                        <button
                          type="button"
                          onClick={props.onOpenAppDetails}
                          className="shrink-0 font-semibold text-blue-700 underline dark:text-sky-400"
                        >
                          打开应用信息
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
        </div>
      </div>
    </section>
  );
}
