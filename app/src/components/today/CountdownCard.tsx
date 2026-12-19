import React, { useState } from 'react';
import { CalendarClock, ChevronDown, ChevronUp, Pencil, Pin, Plus, Trash2 } from 'lucide-react';
import { ModalShell } from '../ModalShell';
import { SUBJECT_COLOR_PRESETS } from '../../db/defaults';
import { getDaysDiffFromToday, getLocalDateKey } from '../../utils/dateAndStats';
import type { ExamCountdown } from '../../types/models';

interface CountdownCardProps {
  countdowns: ExamCountdown[];
  todayKey: string;
  onSave: (item: Partial<ExamCountdown> & { title: string; targetDate: string; color: string }) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onPin: (id: string) => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

export function CountdownCard({
  countdowns,
  todayKey,
  onSave,
  onRemove,
  onPin,
  onToast,
}: CountdownCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExamCountdown | null>(null);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayKey);
  const [color, setColor] = useState('#2563EB');
  const [note, setNote] = useState('');

  const pinned = countdowns.find((c) => c.pinned) ?? countdowns[0];

  const openNew = () => {
    setEditing(null);
    setTitle('');
    const d = new Date();
    d.setDate(d.getDate() + 30);
    setDate(getLocalDateKey(d));
    setColor(SUBJECT_COLOR_PRESETS[0]);
    setNote('');
    setModalOpen(true);
  };

  const openEdit = (cd: ExamCountdown) => {
    setEditing(cd);
    setTitle(cd.title);
    setDate(cd.targetDate);
    setColor(cd.color);
    setNote(cd.note ?? '');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      onToast('请填写目标名称', 'warning');
      return;
    }
    await onSave({ id: editing?.id, title, targetDate: date, color, note });
    setModalOpen(false);
    onToast(editing ? '倒计时已更新' : '已添加倒计时', 'success');
  };

  return (
    <>
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-white"
              style={{ backgroundColor: pinned?.color ?? '#2563EB' }}
            >
              <CalendarClock className="h-4.5 w-4.5" />
            </div>
            {pinned ? (
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                    {pinned.title}
                  </span>
                  <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 dark:bg-blue-950/60 dark:text-sky-300">
                    {pinned.targetDate}
                  </span>
                </div>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {pinned.note || `还有 ${Math.max(0, getDaysDiffFromToday(pinned.targetDate))} 天`}
                </p>
              </div>
            ) : (
              <div className="text-sm font-medium text-slate-500 dark:text-slate-400">
                添加考试或论文倒计时
              </div>
            )}
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            {pinned && (
              <div className="text-right">
                <span className="tabular-nums text-xl font-extrabold text-blue-700 dark:text-sky-400">
                  {Math.max(0, getDaysDiffFromToday(pinned.targetDate))}
                </span>
                <span className="ml-0.5 text-[11px] text-slate-500 dark:text-slate-400">天</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
              aria-label="展开或折叠倒计时"
            >
              {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {expanded && (
          <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            {countdowns.map((cd) => {
              const diff = getDaysDiffFromToday(cd.targetDate);
              return (
                <div
                  key={cd.id}
                  className="flex items-center justify-between gap-2 rounded-2xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/70"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: cd.color }} />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
                        {cd.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {cd.targetDate} · {diff >= 0 ? `剩 ${diff} 天` : `已过 ${Math.abs(diff)} 天`}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {!cd.pinned && (
                      <button
                        type="button"
                        onClick={() => void onPin(cd.id)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-blue-700 dark:hover:bg-slate-700"
                        title="置顶"
                      >
                        <Pin className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(cd)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-700 dark:hover:bg-slate-700"
                      title="编辑"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onRemove(cd.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-red-600 dark:hover:bg-slate-700"
                      title="删除"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
            <button
              type="button"
              onClick={openNew}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 py-2 text-xs font-medium text-slate-600 transition hover:border-blue-400 hover:text-blue-700 dark:border-slate-700 dark:text-slate-300"
            >
              <Plus className="h-3.5 w-3.5" />
              新增考试 / 目标倒计时
            </button>
          </div>
        )}
      </section>

      <ModalShell
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? '编辑倒计时' : '新增考试 / 目标倒计时'}
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              目标名称
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例：毕业论文初稿截稿"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              目标日期
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
              卡片配色
            </label>
            <div className="flex flex-wrap gap-2">
              {SUBJECT_COLOR_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`h-7 w-7 rounded-full transition ${color === c ? 'ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-slate-900' : ''}`}
                  style={{ backgroundColor: c }}
                  aria-label={c}
                />
              ))}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              激励备注（选填）
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例：稳扎稳打，考完放寒假"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-2xl bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
          >
            保存倒计时
          </button>
        </form>
      </ModalShell>
    </>
  );
}
