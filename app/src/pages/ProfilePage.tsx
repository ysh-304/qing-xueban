import React, { useMemo, useRef, useState } from 'react';
import {
  Database,
  Download,
  FileSpreadsheet,
  Flame,
  HardDrive,
  LayoutTemplate,
  Moon,
  Plus,
  ShieldCheck,
  Sparkles,
  Sun,
  Monitor,
  Tag,
  Trash2,
  Upload,
  Users,
  Pencil,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { ModalShell } from '../components/ModalShell';
import { SubjectIcon } from '../components/SubjectIcon';
import { AutoUpdateCard } from '../components/AutoUpdateCard';
import { APP_VERSION } from '../constants/version';
import type { RemoteReleaseInfo } from '../utils/updater';
import { SUBJECT_COLOR_PRESETS, SUBJECT_ICON_OPTIONS } from '../db/defaults';
import { exportBackupJson, exportSessionsCsv, importBackupJson } from '../utils/exportImport';
import { formatBytes, formatDurationZh, getLocalDateKey } from '../utils/dateAndStats';
import type { Subject, ThemeMode } from '../types/models';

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
    saveSubject,
    removeSubject,
    removeTemplate,
    importTemplateToDate,
    pruneImagesOlderThan,
    reloadAll,
    syncWidgetNow,
    toast,
  } = useAppData();

  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<Subject | null>(null);
  const [subName, setSubName] = useState('');
  const [subColor, setSubColor] = useState(SUBJECT_COLOR_PRESETS[0]);
  const [subIcon, setSubIcon] = useState<string>(SUBJECT_ICON_OPTIONS[0]);

  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [pendingJson, setPendingJson] = useState<string>('');
  const [exporting, setExporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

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

  const openNewSub = () => {
    setEditingSub(null);
    setSubName('');
    setSubColor(SUBJECT_COLOR_PRESETS[0]);
    setSubIcon('BookOpen');
  };

  const openEditSub = (s: Subject) => {
    setEditingSub(s);
    setSubName(s.name);
    setSubColor(s.color);
    setSubIcon(s.icon);
  };

  const handleSaveSub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subName.trim()) {
      toast('请填写科目名称', 'warning');
      return;
    }
    await saveSubject({
      id: editingSub?.id,
      name: subName,
      color: subColor,
      icon: subIcon,
      sortOrder: editingSub?.sortOrder ?? subjects.length + 1,
    });
    openNewSub();
    toast(editingSub ? '科目已更新' : '科目已创建', 'success');
  };

  const handleExportJson = async (includeImages: boolean) => {
    try {
      setExporting(true);
      const res = await exportBackupJson(includeImages);
      toast(
        res.mode === 'downloaded'
          ? `备份已导出${includeImages ? `（含 ${res.imageCount} 张图）` : ''}`
          : '已调起系统分享备份文件',
        'success',
      );
    } catch {
      toast('备份导出失败', 'warning');
    } finally {
      setExporting(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      setExporting(true);
      const res = await exportSessionsCsv();
      toast(
        res.mode === 'downloaded'
          ? `已导出 ${res.count} 条记录（Excel 打开不乱码）`
          : '已调起系统分享 CSV',
        'success',
      );
    } catch {
      toast('CSV 导出失败', 'warning');
    } finally {
      setExporting(false);
    }
  };

  const handlePickBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      setPendingJson(text);
      setImportModalOpen(true);
    } catch {
      toast('读取文件失败', 'warning');
    }
  };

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
      {/* 个人自律总览名片 */}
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

      {/* 应用内自动更新 */}
      <AutoUpdateCard
        autoUpdateEnabled={autoUpdateEnabled}
        onToggleAutoUpdate={onToggleAutoUpdate}
        checkingUpdate={checkingUpdate}
        latestRelease={latestRelease}
        onCheckUpdate={onCheckUpdate}
        onOpenUpdaterPanel={onOpenUpdaterPanel}
        onNotify={toast}
      />

      {/* 外观主题（含宿舍熄灯护眼深色模式） */}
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

      {/* 专注与防分心参数 */}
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
                void updateSettings({ pomodoroFocusMin: Math.min(120, Math.max(5, Number(e.target.value) || 25)) })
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
                void updateSettings({ dailyGoalMin: Math.min(480, Math.max(10, Number(e.target.value) || 30)) })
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
            onChange={(e) => void updateSettings({ leaveGraceSec: Number(e.target.value) })}
            className="w-full"
          />
        </div>

        {[
          {
            label: '默认开启严格专注模式',
            sub: '防止学一半切出去刷短视频不自知',
            checked: settings.strictModeDefault,
            toggle: () => void updateSettings({ strictModeDefault: !settings.strictModeDefault }),
          },
          {
            label: '专注结束提示音',
            sub: '本地合成柔和三和弦铃声',
            checked: settings.soundEnabled,
            toggle: () => void updateSettings({ soundEnabled: !settings.soundEnabled }),
          },
          {
            label: '震动提醒反馈',
            sub: '开始专注 / 分心归来 / 到点结算时轻震',
            checked: settings.vibrateEnabled,
            toggle: () => void updateSettings({ vibrateEnabled: !settings.vibrateEnabled }),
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
      </section>

      {/* 科目与模板管理 */}
      <section className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            openNewSub();
            setSubjectModalOpen(true);
          }}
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

      {/* 数据备份、CSV 导出与存储空间 */}
      <section className="space-y-3 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
            <Database className="h-4 w-4 text-blue-700 dark:text-sky-400" />
            <span>数据安全与换机备份</span>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] text-violet-700 dark:text-violet-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            保护卡 {settings.protectCardsRemaining}/2
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportJson(false)}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-blue-700 py-2.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            JSON 备份（轻量）
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportJson(true)}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 py-2.5 text-xs font-semibold text-blue-800 dark:border-blue-800 dark:bg-blue-950/50 dark:text-sky-200"
          >
            <Download className="h-3.5 w-3.5" />
            含图完整备份
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportCsv()}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
            导出 CSV 表格
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Upload className="h-3.5 w-3.5 text-blue-600" />
            导入恢复备份
          </button>
          <input ref={fileRef} type="file" accept=".json,application/json" onChange={handlePickBackupFile} className="hidden" />
        </div>

        <div className="rounded-2xl bg-slate-50 p-3 text-xs dark:bg-slate-800/70">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
            <span className="flex items-center gap-1.5 font-medium">
              <HardDrive className="h-3.5 w-3.5" />
              本地空间占用
            </span>
            <span className="tabular-nums text-[11px] text-slate-400">
              数据 {formatBytes(storageStats.dataBytesEstimate)} · 图片 {formatBytes(storageStats.imageBytes)}（{storageStats.imageCount} 张）
            </span>
          </div>
          {storageStats.imageCount > 0 && (
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  const n = await pruneImagesOlderThan(30);
                  toast(n > 0 ? `已清理 ${n} 张 30 天前图片` : '没有超过 30 天的留痕图片', 'info');
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                清理 30 天前图片
              </button>
              <button
                type="button"
                onClick={async () => {
                  const n = await pruneImagesOlderThan(90);
                  toast(n > 0 ? `已清理 ${n} 张 90 天前图片` : '没有超过 90 天的留痕图片', 'info');
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                清理 90 天前图片
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 手机桌面小组件引导 */}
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

      {/* V2 互助搭子预告卡片（无干扰、不放无效按钮） */}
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

      {/* 科目管理弹窗 */}
      <ModalShell open={subjectModalOpen} onClose={() => setSubjectModalOpen(false)} title="科目分类管理">
        <div className="space-y-4">
          <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
            {subjects.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-2 rounded-2xl bg-slate-50 px-3 py-2 dark:bg-slate-800/70"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className="flex h-7 w-7 items-center justify-center rounded-xl text-white"
                    style={{ backgroundColor: s.color }}
                  >
                    <SubjectIcon name={s.icon} className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-sm font-medium text-slate-800 dark:text-slate-100">{s.name}</span>
                  {s.isDefault && <span className="text-[10px] text-slate-400">兜底</span>}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEditSub(s)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-blue-700 dark:hover:bg-slate-700"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  {!s.isDefault && (
                    <button
                      type="button"
                      onClick={async () => {
                        await removeSubject(s.id);
                        toast('已删除科目，原有记录已安全归入“其他”', 'info');
                      }}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-red-600 dark:hover:bg-slate-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={(e) => void handleSaveSub(e)} className="space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {editingSub ? `编辑「${editingSub.name}」` : '新建科目'}
            </div>
            <input
              type="text"
              value={subName}
              onChange={(e) => setSubName(e.target.value)}
              placeholder="例：大学物理 / 教资备考"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <div className="flex flex-wrap gap-2">
              {SUBJECT_COLOR_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setSubColor(c)}
                  className={`h-6 w-6 rounded-full ${subColor === c ? 'ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-slate-900' : ''}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SUBJECT_ICON_OPTIONS.map((ic) => (
                <button
                  key={ic}
                  type="button"
                  onClick={() => setSubIcon(ic)}
                  className={`flex h-8 w-8 items-center justify-center rounded-xl border ${
                    subIcon === ic
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-sky-400 dark:bg-blue-950/60 dark:text-sky-300'
                      : 'border-slate-200 text-slate-500 dark:border-slate-700'
                  }`}
                >
                  <SubjectIcon name={ic} className="h-4 w-4" />
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              {editingSub && (
                <button
                  type="button"
                  onClick={openNewSub}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
                >
                  取消编辑
                </button>
              )}
              <button
                type="submit"
                className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-blue-700 py-2 text-xs font-semibold text-white hover:bg-blue-800"
              >
                <Plus className="h-3.5 w-3.5" />
                {editingSub ? '保存修改' : '添加科目'}
              </button>
            </div>
          </form>
        </div>
      </ModalShell>

      {/* 模板库管理弹窗 */}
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

      {/* 导入模式选择弹窗 */}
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
