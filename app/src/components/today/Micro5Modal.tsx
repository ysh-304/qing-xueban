import { useState } from 'react';
import { Play } from 'lucide-react';
import { ModalShell } from '../ModalShell';
import { MICRO_STEP_PRESETS } from '../../db/defaults';
import type { StudyTask, Subject } from '../../types/models';

interface Micro5ModalProps {
  open: boolean;
  todayTasks: StudyTask[];
  subjects: Subject[];
  subjectMap: Map<string, Subject>;
  onClose: () => void;
  onStartMicro5: (opts: { taskId?: string; taskTitle: string; subjectId: string }) => void;
}

export function Micro5Modal({
  open,
  todayTasks,
  subjects,
  subjectMap,
  onClose,
  onStartMicro5,
}: Micro5ModalProps) {
  const [customText, setCustomText] = useState('');
  const [customSubject, setCustomSubject] = useState('other');

  return (
    <ModalShell open={open} onClose={onClose} title="5 分钟防拖延急救起步">
      <div className="space-y-4">
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          不用逼自己立刻学满一小时，选一个只需 5 分钟的小动作直接开始；5 分钟到点后你可以自由选择休息或乘胜追击。
        </p>

        <div className="space-y-2">
          {todayTasks
            .filter((t) => !t.completed && t.microStep)
            .slice(0, 2)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  onClose();
                  onStartMicro5({
                    taskId: t.id,
                    taskTitle: t.microStep || t.title,
                    subjectId: t.subjectId,
                  });
                }}
                className="flex w-full items-center justify-between gap-2 rounded-2xl border border-cyan-200 bg-cyan-50 px-3.5 py-3 text-left text-xs font-medium text-cyan-900 dark:border-cyan-900 dark:bg-cyan-950/40 dark:text-cyan-200"
              >
                <span className="truncate">来自待办：{t.microStep}</span>
                <Play className="h-4 w-4 shrink-0 text-cyan-600" />
              </button>
            ))}

          {MICRO_STEP_PRESETS.map((p) => (
            <button
              key={p.title}
              type="button"
              onClick={() => {
                onClose();
                onStartMicro5({
                  taskTitle: p.title,
                  subjectId: subjectMap.has(p.subjectId) ? p.subjectId : 'other',
                });
              }}
              className="flex w-full items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-xs text-slate-700 transition hover:border-blue-400 hover:bg-blue-50/40 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
            >
              <span>{p.title}</span>
              <Play className="h-3.5 w-3.5 shrink-0 text-blue-700 dark:text-sky-400" />
            </button>
          ))}
        </div>

        <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <input
            type="text"
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            placeholder="或者写一个你自己的 5 分钟微动作…"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <div className="flex items-center justify-between gap-2">
            <select
              value={customSubject}
              onChange={(e) => setCustomSubject(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                const title = customText.trim() || '先坐下专注 5 分钟';
                setCustomText('');
                onClose();
                onStartMicro5({ taskTitle: title, subjectId: customSubject });
              }}
              className="rounded-xl bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-700"
            >
              立即开始 5 分钟
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
