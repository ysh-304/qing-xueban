import { useMemo, useState } from 'react';
import { Copy, Flame, LayoutTemplate, Monitor, Moon, Sun, Tag, Trash2 } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { useFocus } from '../context/FocusContext';
import { useMultiplayer } from '../context/MultiplayerContext';
import { useFocusGuardControls } from '../hooks/useFocusGuardControls';
import { ModalShell } from '../components/ModalShell';
import { SubjectManagerModal } from '../components/SubjectManagerModal';
import { AutoUpdateCard } from '../components/AutoUpdateCard';
import { PinLockModal } from '../components/PinLockModal';
import { LockMottoModal } from '../components/LockMottoModal';
import { AllowedAppsModal } from '../components/AllowedAppsModal';
import { FocusSettingsCard } from '../components/profile/FocusSettingsCard';
import { DataBackupCard } from '../components/profile/DataBackupCard';
import { MultiplayerToggleCard } from '../components/profile/MultiplayerToggleCard';
import { decodeTemplateShareCode, encodeTemplateShareCode } from '../utils/templateShareCode';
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
    saveTemplate,
    removeTemplate,
    importTemplateToDate,
    pruneImagesOlderThan,
    reloadAll,
    syncWidgetNow,
    setActiveTab,
    toast,
  } = useAppData();
  const { active } = useFocus();
  const mp = useMultiplayer();
  const guard = useFocusGuardControls();
  const isLockedFocusing = Boolean(active?.forceLock && active.phase === 'focus');

  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [mottoModalOpen, setMottoModalOpen] = useState(false);
  const [allowedAppsModalOpen, setAllowedAppsModalOpen] = useState(false);
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [tplShareInput, setTplShareInput] = useState('');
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
            <h2 className="text-lg font-bold">
              {settings.multiplayerEnabled ? '轻学伴 · 共学模式已开启' : '轻学伴 · 单人自用版'}
            </h2>
            <p className="text-xs text-blue-200">
              v{APP_VERSION} · {settings.multiplayerEnabled ? '支持离线优先与小队联机' : '100% 本地离线 · 无广告'}
            </p>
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

      <MultiplayerToggleCard
        enabled={Boolean(settings.multiplayerEnabled)}
        roomCode={mp.snapshot?.room.code || settings.multiplayerRoomCode || ''}
        connectionState={mp.connectionState}
        disableReason={
          mp.snapshot && !mp.isOwner && mp.snapshot.members.length >= 2
            ? '当前在共学房间内，请先在「共学」页发起双人密码退房后再关闭多人模式'
            : undefined
        }
        onToggle={(next) => {
          void (async () => {
            if (!next && mp.snapshot && !mp.isOwner && mp.snapshot.members.length >= 2) {
              toast('当前在共学房间内，请先发起双人密码退房后再关闭多人模式', 'warning');
              return;
            }
            if (!next && mp.isOwner && mp.snapshot) {
              if (
                mp.snapshot.members.length >= 2 &&
                !window.confirm('你当前是共学房主，关闭多人模式将直接关闭当前房间并让全员退出，确定吗？')
              ) {
                return;
              }
              const closed = await mp.closeTeam();
              if (!closed) return;
            }
            await updateSettings({ multiplayerEnabled: next });
            toast(next ? '已开启多人共学模式，可前往「共学」页连接小队' : '已切回 100% 纯净单人离线模式', 'info');
          })();
        }}
        onEnterMultiplayer={() => setActiveTab('multiplayer')}
      />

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
        importDisabledReason={isLockedFocusing ? '强制锁机专注进行中，暂不允许导入覆盖配置' : undefined}
        onPickedBackupJson={(jsonText) => {
          if (isLockedFocusing) {
            toast('强制锁机专注进行中，暂不允许导入备份', 'warning');
            return;
          }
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
        accessibilityGranted={guard.perms.accessibilityGranted}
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
        <div className="space-y-3">
          <div className="rounded-2xl border border-cyan-200/80 bg-cyan-50/70 p-3 dark:border-cyan-900/50 dark:bg-cyan-950/30">
            <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
              粘贴口令导入好友模板（离线可用）
            </div>
            <div className="mt-2 flex gap-2">
              <input
                type="text"
                value={tplShareInput}
                onChange={(e) => setTplShareInput(e.target.value)}
                placeholder="粘贴 QXB-TPL-1:... 口令"
                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                disabled={!tplShareInput.trim()}
                onClick={async () => {
                  try {
                    const draft = decodeTemplateShareCode(tplShareInput);
                    await saveTemplate({
                      name: draft.name,
                      category: draft.category,
                      description: draft.description,
                      authorLabel: draft.authorLabel,
                      items: draft.items,
                    });
                    setTplShareInput('');
                    toast(`已导入模板「${draft.name}」`, 'success');
                  } catch (err) {
                    toast(err instanceof Error ? err.message : '口令无效', 'warning');
                  }
                }}
                className="shrink-0 rounded-xl bg-cyan-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                导入
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/70"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">{tpl.name}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {tpl.category} · {tpl.items.length} 条任务 {tpl.isBuiltin ? '· 内置' : '· 自定义'}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={async () => {
                        const code = encodeTemplateShareCode(tpl, settings.displayName);
                        try {
                          await navigator.clipboard.writeText(code);
                          toast('已复制模板分享口令', 'success');
                        } catch {
                          toast('当前环境不支持自动复制，请重试', 'warning');
                        }
                      }}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
                      title="复制分享口令"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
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
