import React, { useEffect, useState } from 'react';
import { ModalShell } from '../ModalShell';
import { SubjectPicker } from '../SubjectPicker';
import { buildFocusSessionRecord } from '../../utils/focusSessionBuilder';
import type { FocusSession } from '../../types/models';

const DURATION_PRESETS = [25, 45, 60, 90, 120];

interface ManualSessionModalProps {
  open: boolean;
  defaultDateKey: string;
  todayKey: string;
  onClose: () => void;
  onSave: (session: FocusSession) => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

/** 线下学习手动补录弹窗（带 manual 模式标识，诚实区分线上计时） */
export function ManualSessionModal({
  open,
  defaultDateKey,
  todayKey,
  onClose,
  onSave,
  onToast,
}: ManualSessionModalProps) {
  const [dateKey, setDateKey] = useState(defaultDateKey);
  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState('other');
  const [durationMin, setDurationMin] = useState(45);
  const [endTimeStr, setEndTimeStr] = useState('21:00');
  const [reflection, setReflection] = useState('');

  useEffect(() => {
    if (!open) return;
    setDateKey(defaultDateKey <= todayKey ? defaultDateKey : todayKey);
    setTitle('');
    setSubjectId('other');
    setDurationMin(45);
    if (defaultDateKey === todayKey) {
      const now = new Date();
      setEndTimeStr(
        `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
      );
    } else {
      setEndTimeStr('21:00');
    }
    setReflection('');
  }, [open, defaultDateKey, todayKey]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      onToast('请填写补录的学习内容', 'warning');
      return;
    }
    const safeMin = Math.min(480, Math.max(5, Math.round(Number(durationMin) || 25)));
    const [y, m, d] = dateKey.split('-').map(Number);
    const [rawH, rawM] = endTimeStr.split(':').map(Number);
    const hh = Number.isFinite(rawH) ? rawH : 21;
    const mm = Number.isFinite(rawM) ? rawM : 0;
    const endedAt = new Date(y, (m || 1) - 1, d || 1, hh, mm).getTime();
    const startedAt = endedAt - safeMin * 60 * 1000;

    await onSave(
      buildFocusSessionRecord({
        mode: 'manual',
        taskTitle: title.trim(),
        subjectId: subjectId || 'other',
        targetDurationSec: safeMin * 60,
        effectiveDurationSec: safeMin * 60,
        startedAt,
        endedAt,
        pausedTotalSec: 0,
        strictMode: false,
        distractionCount: 0,
        distractionTotalSec: 0,
        status: 'completed',
        reflection,
      }),
    );
    onClose();
    onToast(`已补录 ${safeMin} 分钟线下专注`, 'success');
  };

  return (
    <ModalShell open={open} onClose={onClose} title="补录线下专注记录">
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              学习日期
            </label>
            <input
              type="date"
              max={todayKey}
              value={dateKey}
              onChange={(e) => setDateKey(e.target.value || todayKey)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              结束时刻
            </label>
            <input
              type="time"
              value={endTimeStr}
              onChange={(e) => setEndTimeStr(e.target.value || '21:00')}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            专注内容
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例：图书馆纸质书精读 / 电脑写课程设计"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <SubjectPicker value={subjectId} onChange={setSubjectId} label="科目标签（可选）" />

        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
            有效时长（分钟，5~480）
          </label>
          <div className="flex flex-wrap items-center gap-1.5">
            {DURATION_PRESETS.map((min) => (
              <button
                key={min}
                type="button"
                onClick={() => setDurationMin(min)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums ${
                  durationMin === min
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {min}
              </button>
            ))}
            <input
              type="number"
              min={5}
              max={480}
              value={durationMin}
              onChange={(e) => setDurationMin(Number(e.target.value) || 25)}
              className="w-20 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-center text-xs tabular-nums outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            复盘心得（选填）
          </label>
          <textarea
            rows={2}
            value={reflection}
            onChange={(e) => setReflection(e.target.value)}
            placeholder="记录这次线下自习的收获…"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <button
          type="submit"
          className="w-full rounded-2xl bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
        >
          保存补录（标记为线下补录）
        </button>
      </form>
    </ModalShell>
  );
}
