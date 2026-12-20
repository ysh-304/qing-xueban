import React, { useEffect, useState } from 'react';
import { ModalShell } from '../ModalShell';
import { SubjectPicker } from '../SubjectPicker';
import type { StudyTask } from '../../types/models';

interface TaskFormModalProps {
  open: boolean;
  editingTask: StudyTask | null;
  defaultMinutes: number;
  targetDateKey: string;
  targetDateLabel: string;
  onClose: () => void;
  onSave: (task: Partial<StudyTask> & { title: string; subjectId: string; dateKey: string }) => Promise<unknown>;
  onRemove: (taskId: string) => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

export function TaskFormModal({
  open,
  editingTask,
  defaultMinutes,
  targetDateKey,
  targetDateLabel,
  onClose,
  onSave,
  onRemove,
  onToast,
}: TaskFormModalProps) {
  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState('other');
  const [minutes, setMinutes] = useState(defaultMinutes);
  const [microStep, setMicroStep] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [note, setNote] = useState('');
  const [repeatDaily, setRepeatDaily] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingTask) {
      setTitle(editingTask.title);
      setSubjectId(editingTask.subjectId);
      setMinutes(editingTask.estimatedMinutes);
      setMicroStep(editingTask.microStep ?? '');
      setPriority(editingTask.priority);
      setNote(editingTask.note ?? '');
      setRepeatDaily(Boolean(editingTask.repeatDaily));
    } else {
      setTitle('');
      setSubjectId('other');
      setMinutes(defaultMinutes);
      setMicroStep('');
      setPriority('medium');
      setNote('');
      setRepeatDaily(false);
    }
  }, [open, editingTask, defaultMinutes]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      onToast('请填写待办标题', 'warning');
      return;
    }
    await onSave({
      id: editingTask?.id,
      title,
      subjectId,
      dateKey: editingTask?.dateKey ?? targetDateKey,
      estimatedMinutes: minutes,
      microStep,
      priority,
      note,
      repeatDaily,
    });
    onClose();
    onToast(editingTask ? '任务已更新' : `已加入${targetDateLabel}待办`, 'success');
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={editingTask ? '编辑待办任务' : `新增${targetDateLabel}待办`}
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            任务名称
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例：高数第三章课后习题 1~10"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <SubjectPicker
          value={subjectId}
          onChange={setSubjectId}
          label="科目标签（可选，默认不分类）"
        />

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              预估时长（分钟）
            </label>
            <input
              type="number"
              min={5}
              max={240}
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value) || 25)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm tabular-nums outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              优先级
            </label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as 'low' | 'medium' | 'high')}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="high">重点优先</option>
              <option value="medium">常规推进</option>
              <option value="low">有空再做</option>
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            5 分钟微起步动作（选填）
          </label>
          <input
            type="text"
            value={microStep}
            onChange={(e) => setMicroStep(e.target.value)}
            placeholder="例：先把教材翻到第 38 页抄完第 1 题条件"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
            备注（选填）
          </label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="如：周五前交给课代表 / 参考错题本 P12"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 dark:bg-slate-800/80 dark:text-slate-200">
          <div>
            <div className="font-semibold">每日自动重复（习惯任务）</div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              每天首次打开轻学伴自动为今日生成该项待办
            </div>
          </div>
          <input
            type="checkbox"
            checked={repeatDaily}
            onChange={(e) => setRepeatDaily(e.target.checked)}
            className="h-4 w-4 rounded accent-blue-700"
          />
        </label>

        <div className="flex gap-2.5 pt-1">
          {editingTask && (
            <button
              type="button"
              onClick={async () => {
                await onRemove(editingTask.id);
                onClose();
                onToast('已删除任务', 'info');
              }}
              className="rounded-2xl border border-red-200 px-4 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:hover:bg-red-950/30"
            >
              删除
            </button>
          )}
          <button
            type="submit"
            className="flex-1 rounded-2xl bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
          >
            {editingTask ? '保存修改' : `加入${targetDateLabel}`}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
