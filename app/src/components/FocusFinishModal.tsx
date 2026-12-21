import React, { useEffect, useState } from 'react';
import { Camera, CheckCircle2, Flame, Coffee, Sparkles, Trash2 } from 'lucide-react';
import { ModalShell } from './ModalShell';
import { useFocus } from '../context/FocusContext';
import { useAppData } from '../context/AppDataContext';
import { ABANDON_REASONS } from '../db/defaults';
import { deleteProofImage, saveProofImage } from '../db/imageStore';
import { formatDurationZh } from '../utils/dateAndStats';

export function FocusFinishModal() {
  const {
    pendingFinishDraft,
    pendingMicro5,
    abandonModalOpen,
    closeAbandonModal,
    confirmAbandon,
    dismissFinishDraft,
    commitFinishDraft,
    upgradeMicro5ToFormal,
    settleMicro5Only,
    startBreakAfterSession,
  } = useFocus();
  const { subjectMap, tasks, settings, toast } = useAppData();

  const [reflection, setReflection] = useState('');
  const [proofImageId, setProofImageId] = useState<string | undefined>(undefined);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [markDone, setMarkDone] = useState(true);
  const [compressing, setCompressing] = useState(false);
  const [selectedReason, setSelectedReason] = useState(ABANDON_REASONS[0]);

  useEffect(() => {
    if (pendingFinishDraft) {
      setReflection('');
      setProofImageId(undefined);
      setPreviewUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return null;
      });
      setMarkDone(Boolean(pendingFinishDraft.taskId));
    }
  }, [pendingFinishDraft?.startedAt]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setCompressing(true);
      const prevId = proofImageId;
      const saved = await saveProofImage(file);
      if (prevId) {
        void deleteProofImage(prevId).catch(() => {});
      }
      setProofImageId(saved.id);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(saved.blob));
      toast(`照片已压缩留痕（${Math.round(saved.sizeBytes / 1024)} KB）`, 'success');
    } catch {
      toast('图片处理失败，请换一张重试', 'warning');
    } finally {
      setCompressing(false);
    }
  };

  const draftSubject = pendingFinishDraft ? subjectMap.get(pendingFinishDraft.subjectId) : undefined;
  const linkedTask = pendingFinishDraft?.taskId
    ? tasks.find((t) => t.id === pendingFinishDraft.taskId)
    : undefined;
  const effectiveMin = pendingFinishDraft
    ? Math.max(1, Math.round(pendingFinishDraft.effectiveDurationSec / 60))
    : 0;
  const purityPct = pendingFinishDraft
    ? Math.round(
        (pendingFinishDraft.effectiveDurationSec /
          Math.max(1, pendingFinishDraft.effectiveDurationSec + pendingFinishDraft.distractionTotalSec)) *
          100,
      )
    : 100;

  const breakMin = pendingFinishDraft?.recommendedBreakMin ?? settings.pomodoroShortBreakMin;

  return (
    <>
      {/* 5 分钟微任务成功 → 乘胜追击引导 */}
      <ModalShell open={Boolean(pendingMicro5)} onClose={settleMicro5Only} title="5 分钟起步成功！">
        {pendingMicro5 && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-gradient-to-br from-blue-50 to-cyan-50 p-4 dark:from-blue-950/50 dark:to-cyan-950/40">
              <div className="flex items-center gap-2 text-blue-700 dark:text-sky-300">
                <Sparkles className="h-5 w-5" />
                <span className="font-semibold">最难的启动阻力已经跨过了</span>
              </div>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                刚才完成了「{pendingMicro5.taskTitle}」的 5 分钟热身。要趁热直接进入正式专注吗？
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2.5">
              <button
                type="button"
                onClick={() => upgradeMicro5ToFormal('pomodoro', settings.pomodoroFocusMin)}
                className="flex items-center justify-center gap-2 rounded-2xl bg-blue-700 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 active:scale-[0.99]"
              >
                <Flame className="h-4 w-4 text-amber-300" />
                顺势再来 1 个番茄钟（{settings.pomodoroFocusMin} 分钟）
              </button>
              <button
                type="button"
                onClick={() => upgradeMicro5ToFormal('stopwatch')}
                className="rounded-2xl bg-cyan-600 py-3 text-sm font-semibold text-white transition hover:bg-cyan-700"
              >
                切换为心流正计时继续学
              </button>
              <button
                type="button"
                onClick={settleMicro5Only}
                className="rounded-2xl border border-slate-200 py-3 text-sm font-medium text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                先结算这 5 分钟休息一下
              </button>
            </div>
          </div>
        )}
      </ModalShell>

      {/* 专注结束留痕弹窗 */}
      <ModalShell
        open={Boolean(pendingFinishDraft)}
        onClose={() => void dismissFinishDraft(proofImageId)}
        title="本轮专注结算与留痕"
      >
        {pendingFinishDraft && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-gradient-to-br from-blue-900 to-cyan-800 p-4 text-white">
              <div className="flex items-center justify-between text-xs text-blue-100">
                <span>{draftSubject?.name ?? '其他'}</span>
                <span>专注纯净度 {purityPct}%</span>
              </div>
              <div className="mt-1 truncate text-base font-bold">{pendingFinishDraft.taskTitle}</div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-white/12 py-2">
                  <div className="text-[11px] text-blue-100">有效专注</div>
                  <div className="tabular-nums text-base font-bold">
                    {pendingFinishDraft.effectiveDurationSec < 60
                      ? `${pendingFinishDraft.effectiveDurationSec}秒`
                      : `${effectiveMin}分钟`}
                  </div>
                </div>
                <div className="rounded-xl bg-white/12 py-2">
                  <div className="text-[11px] text-blue-100">分心次数</div>
                  <div className="tabular-nums text-base font-bold">
                    {pendingFinishDraft.distractionCount} 次
                  </div>
                </div>
                <div className="rounded-xl bg-white/12 py-2">
                  <div className="text-[11px] text-blue-100">时长格式</div>
                  <div className="text-xs font-semibold leading-6">
                    {formatDurationZh(pendingFinishDraft.effectiveDurationSec)}
                  </div>
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                写一句复盘心得（选填）
              </label>
              <textarea
                rows={2}
                value={reflection}
                onChange={(e) => setReflection(e.target.value)}
                placeholder="例：泰勒公式展开终于摸清套路了 / 这篇阅读只错了 1 题"
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                <span>拍张桌面 / 笔记 / 刷题图留痕（选填）</span>
                <span className="text-[11px] text-slate-400">自动压缩 ≤220KB 离线保存</span>
              </div>
              {previewUrl ? (
                <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700">
                  <img src={previewUrl} alt="留痕预览" className="max-h-48 w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => {
                      const oldId = proofImageId;
                      setProofImageId(undefined);
                      if (oldId) void deleteProofImage(oldId).catch(() => {});
                      if (previewUrl) URL.revokeObjectURL(previewUrl);
                      setPreviewUrl(null);
                    }}
                    className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-slate-900/75 px-2.5 py-1 text-xs text-white"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    移除
                  </button>
                </div>
              ) : (
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-blue-300 bg-blue-50/50 py-3.5 text-sm font-medium text-blue-700 transition hover:bg-blue-50 dark:border-blue-800 dark:bg-blue-950/30 dark:text-sky-300">
                  <Camera className="h-4 w-4" />
                  <span>{compressing ? '正在压缩图片…' : '拍照或从相册选择学习留痕'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                    disabled={compressing}
                  />
                </label>
              )}
            </div>

            {linkedTask && !linkedTask.completed && (
              <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700 dark:bg-slate-800/80 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={markDone}
                  onChange={(e) => setMarkDone(e.target.checked)}
                  className="h-4 w-4 rounded accent-blue-700"
                />
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span className="truncate">同时将「{linkedTask.title}」标为已完成</span>
              </label>
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={async () => {
                  await commitFinishDraft({ reflection, proofImageId, markTaskCompleted: markDone });
                }}
                className="rounded-2xl bg-blue-700 py-3 text-sm font-semibold text-white transition hover:bg-blue-800 active:scale-[0.99]"
              >
                保存留痕
              </button>
              <button
                type="button"
                onClick={async () => {
                  await commitFinishDraft({ reflection, proofImageId, markTaskCompleted: markDone });
                  startBreakAfterSession(breakMin);
                }}
                className="flex items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 active:scale-[0.99]"
              >
                <Coffee className="h-4 w-4" />
                保存并歇 {breakMin} 分钟
              </button>
            </div>
          </div>
        )}
      </ModalShell>

      {/* 放弃专注原因弹窗 */}
      <ModalShell open={abandonModalOpen} onClose={closeAbandonModal} title="结束本次专注？">
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            如实记下中断原因，复盘时更容易找到规律。超过 10 秒的记录会标记为「已放弃」而不计入已完成时长。
          </p>
          <div className="space-y-2">
            {ABANDON_REASONS.map((reason) => (
              <button
                key={reason}
                type="button"
                onClick={() => setSelectedReason(reason)}
                className={`w-full rounded-xl border px-3.5 py-2.5 text-left text-sm transition ${
                  selectedReason === reason
                    ? 'border-blue-600 bg-blue-50 font-medium text-blue-800 dark:border-sky-500 dark:bg-blue-950/60 dark:text-sky-200'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {reason}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={closeAbandonModal}
              className="rounded-2xl border border-slate-200 py-2.5 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              继续坚持
            </button>
            <button
              type="button"
              onClick={() => void confirmAbandon(selectedReason)}
              className="rounded-2xl bg-orange-600 py-2.5 text-sm font-semibold text-white hover:bg-orange-700"
            >
              确认结束
            </button>
          </div>
        </div>
      </ModalShell>
    </>
  );
}
