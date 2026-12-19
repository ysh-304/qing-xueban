import { useMemo, useState } from 'react';
import { Flame, LayoutTemplate, Monitor, Moon, Sparkles, Sun, Tag, Trash2, Users } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { useFocusGuardControls } from '../hooks/useFocusGuardControls';
import { ModalShell } from '../components/ModalShell';
import { SubjectManagerModal } from '../components/SubjectManagerModal';
import { AutoUpdateCard } from '../components/AutoUpdateCard';
import { PinLockModal } from '../components/PinLockModal';
import { LockMottoModal } from '../components/LockMottoModal';
import { AllowedAppsModal } from '../components/AllowedAppsModal';
import { FocusSettingsCard } from '../components/profile/FocusSettingsCard';
import { DataBackupCard } from '../components/profile/DataBackupCard';
import { APP_VERSION } from '../constants/version';
import type { RemoteReleaseInfo } from '../utils/updater';
import { importBackupJson } from '../utils/exportImport';
import { formatDurationZh, getLocalDateKey } from '../utils/dateAndStats';
import type { ThemeMode } from '../types/models';

export interface ProfilePageProps {
  autoUpdateEnabled: boolean;
  onToggleAutoUpdate: (enabled: boolean) => void;
  checkingUpdate: boolean;
  latestRelease: RemoteReleaseInfo | null;
  onCheckUpdate: () => void;
  onOpenUpdaterPanel: () => void;
}

export function ProfilePage({
  autoUpdateEnabled,
  onToggleAutoUpdate,
  checkingUpdate,
  latestRelease,
  onCheckUpdate,
  onOpenUpdaterPanel,
}: ProfilePageProps) {
  const {
    subjects,
    sessions,
    templates,
    settings,
    storageStats,
    streakInfo,
    updateSettings,
    removeTemplate,
    importTemplateToDate,
    pruneImagesOlderThan,
    reloadAll,
    syncWidgetNow,
    toast,
  } = useAppData();
  const guard = useFocusGuardControls();

  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [mottoModalOpen, setMottoModalOpen] = useState(false);
  const [allowedAppsModalOpen, setAllowedAppsModalOpen] = useState(false);
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [pendingJson, setPendingJson] = useState<string>('');

  const totalEffectiveSec = useMemo(
    () =>
      sessions
        .filter((s) => s.status === 'completed')
        .reduce((acc, s) => acc + s.effectiveDurationSec, 0),
    [sessions],
  );
  const totalCompletedCount = useMemo(
    () => sessions.filter((s) => s.status === 'completed').length,
    [sessions],
  );

  const runImport = async (mode: 'merge' | 'overwrite') => {
    try {
      const res = await importBackupJson(pendingJson, mode);
      await reloadAll();
      setImportModalOpen(false);
      setPendingJson('');
      toast(
        `导入成功：${res.sessions} 条专注、${res.tasks} 条待办${res.images ? `、${res.images} 张图` : ''}`,
        'success',
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : '导入失败', 'warning');
    }
  };

  return (
    <div className="space-y-4 pb-6 animate-fade-in">
      <section className="rounded-3xl bg-gradient-to-br from-slate-900 via-blue-950 to-cyan-900 p-5 text-white shadow-lg">
        <div className="flex items-center gap-3.5">
          <img
            src="./icon.png"
            alt="轻学伴"
            className="h-14 w-14 rounded-2xl border border-white/20 shadow-md"
          />
          <div>
            <h2 className="text-lg font-bold">轻学伴 · 单人自用版</h2>
            <p className="text-xs text-blue-200">v{APP_VERSION} · 100% 本地离线 · 无广告</p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl bg-white/10 py-2.5">
            <div className="tabular-nums text-base font-bold">{formatDurationZh(totalEffectiveSec)}</div>
            <div className="text-[11px] text-blue-200">累计专注</div>
          </div>
          <div className="rounded-2xl bg-white/10 py-2.5">
            <div className="tabular-nums text-base font-bold">{totalCompletedCount}</div>
            <div className="text-[11px] text-blue-200">完成场次</div>
          </div>
          <div className="rounded-2xl bg-white/10 py-2.5">
            <div className="flex items-center justify-center gap-1 tabular-nums text-base font-bold">
              <Flame className="h-4 w-4 text-amber-300" />
              {streakInfo.longestStreak}天
            </div>
            <div className="text-[11px] text-blue-200">最长连胜</div>
          </div>
        </div>
      </section>

      <AutoUpdateCard
        autoUpdateEnabled={autoUpdateEnabled}
        onToggleAutoUpdate={onToggleAutoUpdate}
        checkingUpdate={checkingUpdate}
        latestRelease={latestRelease}
        onCheckUpdate={onCheckUpdate}
        onOpenUpdaterPanel={onOpenUpdaterPanel}
        onNotify={toast}
      />

      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-100">
          外观与护眼主题
        </div>
        <div className="grid grid-cols-3 gap-2">
          {([
            ['light', '日间浅色', Sun],
            ['dark', '熄灯深色', Moon],
            ['system', '跟随系统', Monitor],
          ] as Array<[ThemeMode, string, typeof Sun]>).map(([mode, label, Icon]) => (
            <button
              key={mode}
              type="button"
              onClick={() => void updateSettings({ theme: mode })}
              className={`flex items-center justify-center gap-1.5 rounded-2xl border py-2.5 text-xs font-semibold transition ${
                settings.theme === mode
                  ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-sky-500 dark:bg-blue-950/60 dark:text-sky-200'
                  : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </section>

      <FocusSettingsCard
        settings={settings}
        strictMode={guard.strictMode}
        forceLock={guard.forceLock}
        lockMotto={guard.lockMotto}
        allowedApps={guard.allowedApps}
        perms={guard.perms}
        onUpdateSettings={(patch) => void updateSettings(patch)}
        onToggleStrict={() => void guard.toggleStrictMode()}
        onToggleForceLock={() => void guard.toggleForceLock(() => setPinModalOpen(true))}
        onOpenPinModal={() => setPinModalOpen(true)}
        onOpenMottoModal={() => setMottoModalOpen(true)}
        onOpenAllowedAppsModal={() => setAllowedAppsModalOpen(true)}
        onRequestNotification={() => void guard.requestNotification()}
        onRequestOverlay={() => void guard.requestOverlay()}
        onRequestUsageAccess={() => void guard.requestUsageAccess()}
        onRequestBatteryUnrestricted={() => void guard.requestBatteryUnrestricted()}
        onRequestAccessibilityGuard={() => void guard.requestAccessibilityGuard()}
      />

      <section className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => setSubjectModalOpen(true)}
          className="flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-white p-3.5 text-left shadow-sm transition hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-sky-300">
            <Tag className="h-4.5 w-4.5" />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-900 dark:text-slate-100">科目管理</div>
            <div className="text-[11px] text-slate-400">{subjects.length} 个分类</div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setTplModalOpen(true)}
          className="flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-white p-3.5 text-left shadow-sm transition hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-50 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300">
            <LayoutTemplate className="h-4.5 w-4.5" />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-900 dark:text-slate-100">模板库</div>
            <div className="text-[11px] text-slate-400">{templates.length} 套模板</div>
          </div>
        </button>
      </section>

      <DataBackupCard
        protectCardsRemaining={settings.protectCardsRemaining}
        storageStats={storageStats}
        onPickedBackupJson={(jsonText) => {
          setPendingJson(jsonText);
          setImportModalOpen(true);
        }}
        onPruneImages={pruneImagesOlderThan}
        onToast={toast}
      />

      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              手机桌面小组件
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              长按手机桌面空白处 → 添加小组件 → 选择「轻学伴 · 今日待办」（可桌面直接打勾）或「轻学伴 · 倒计时」。
            </p>
          </div>
          <button
            type="button"
            onClick={() => void syncWidgetNow()}
            className="shrink-0 rounded-xl bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 dark:bg-blue-950/60 dark:text-sky-300"
          >
            立即同步
          </button>
        </div>
      </section>

      <section className="rounded-3xl border border-blue-200/70 bg-gradient-to-br from-blue-50 via-white to-cyan-50 p-4 dark:border-blue-900/50 dark:from-blue-950/30 dark:via-slate-900 dark:to-cyan-950/30">
        <div className="flex items-center gap-2 text-sm font-bold text-blue-900 dark:text-sky-300">
          <Users className="h-4.5 w-4.5" />
          <span>V2 大学生互助自律（规划中）</span>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          当前 V1 为单人纯净离线版。后续升级 V2 时将基于现有留痕与自律分模型无缝接入：
        </p>
        <div className="mt-2.5 grid grid-cols-2 gap-2 text-[11px] text-slate-700 dark:text-slate-200">
          <div className="flex items-center gap-1.5 rounded-xl bg-white/80 px-2.5 py-2 dark:bg-slate-800/70">
            <Sparkles className="h-3.5 w-3.5 text-cyan-600" />
            1v1 邀请码学习搭子
          </div>
          <div className="flex items-center gap-1.5 rounded-xl bg-white/80 px-2.5 py-2 dark:bg-slate-800/70">
            <Sparkles className="h-3.5 w-3.5 text-cyan-600" />
            成果照片互相验收
          </div>
          <div className="flex items-center gap-1.5 rounded-xl bg-white/80 px-2.5 py-2 dark:bg-slate-800/70">
            <Sparkles className="h-3.5 w-3.5 text-cyan-600" />
            3~6 人宿舍备考小队
          </div>
          <div className="flex items-center gap-1.5 rounded-xl bg-white/80 px-2.5 py-2 dark:bg-slate-800/70">
            <Sparkles className="h-3.5 w-3.5 text-cyan-600" />
            零资金风险趣味契约
          </div>
        </div>
      </section>

      <SubjectManagerModal open={subjectModalOpen} onClose={() => setSubjectModalOpen(false)} />

      <LockMottoModal
        open={mottoModalOpen}
        value={guard.lockMotto}
        onClose={() => setMottoModalOpen(false)}
        onSave={guard.saveMotto}
      />

      <AllowedAppsModal
        open={allowedAppsModalOpen}
        selected={guard.allowedApps}
        usageStatsGranted={guard.perms.usageStatsGranted}
        onRequestUsageAccess={guard.requestUsageAccess}
        onClose={() => setAllowedAppsModalOpen(false)}
        onSave={guard.saveAllowedApps}
      />

      <PinLockModal
        open={pinModalOpen}
        mode="setup"
        onClose={() => setPinModalOpen(false)}
        onSuccess={async (pin) => {
          await guard.savePinOnly(pin);
          setPinModalOpen(false);
        }}
      />

      <ModalShell open={tplModalOpen} onClose={() => setTplModalOpen(false)} title="学习计划模板库">
        <div className="space-y-2.5">
          {templates.map((tpl) => (
            <div
              key={tpl.id}
              className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/70"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">{tpl.name}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tpl.category} · {tpl.items.length} 条任务 {tpl.isBuiltin ? '· 内置' : '· 自定义'}
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const n = await importTemplateToDate(tpl.id, getLocalDateKey());
                      setTplModalOpen(false);
                      toast(n > 0 ? `已导入 ${n} 条任务到今日` : '今日已有同名任务', 'success');
                    }}
                    className="rounded-lg bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                  >
                    套用到今日
                  </button>
                  {!tpl.isBuiltin && (
                    <button
                      type="button"
                      onClick={async () => {
                        await removeTemplate(tpl.id);
                        toast('模板已删除', 'info');
                      }}
                      className="rounded-lg p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </ModalShell>

      <ModalShell open={importModalOpen} onClose={() => setImportModalOpen(false)} title="选择恢复方式">
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            已读取备份文件。请选择合并导入（保留现有并按 ID 更新）或覆盖恢复（清空当前数据并用备份替代）：
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void runImport('merge')}
              className="rounded-2xl bg-blue-700 py-3 text-xs font-semibold text-white hover:bg-blue-800"
            >
              合并去重导入
            </button>
            <button
              type="button"
              onClick={() => void runImport('overwrite')}
              className="rounded-2xl bg-orange-600 py-3 text-xs font-semibold text-white hover:bg-orange-700"
            >
              覆盖恢复
            </button>
          </div>
        </div>
      </ModalShell>
    </div>
  );
}
