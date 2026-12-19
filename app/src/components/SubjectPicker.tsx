import { useState } from 'react';
import { Pencil, Plus, X } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { SUBJECT_COLOR_PRESETS } from '../db/defaults';
import { SubjectManagerModal } from './SubjectManagerModal';

interface SubjectPickerProps {
  value: string;
  onChange: (subjectId: string) => void;
  label?: string;
}

export function SubjectPicker({
  value,
  onChange,
  label = '科目标签（可选）',
}: SubjectPickerProps) {
  const { subjects, saveSubject, toast } = useAppData();
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(SUBJECT_COLOR_PRESETS[0]);
  const [managerOpen, setManagerOpen] = useState(false);

  const customSubjects = subjects.filter((s) => s.id !== 'other');
  const currentId = value || 'other';

  const handleQuickAdd = async () => {
    const trimmed = newName.trim();
    if (!trimmed) {
      toast('请先输入自定义科目名', 'warning');
      return;
    }
    const created = await saveSubject({
      name: trimmed,
      color: newColor,
      icon: 'BookOpen',
      sortOrder: subjects.length + 1,
    });
    onChange(created.id);
    setNewName('');
    setAdding(false);
    toast(`已创建并选中「${created.name}」`, 'success');
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{label}</span>
        <button
          type="button"
          onClick={() => setManagerOpen(true)}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline dark:text-sky-400"
        >
          <Pencil className="h-3 w-3" />
          编辑/管理
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => onChange('other')}
          className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
            currentId === 'other'
              ? 'bg-slate-800 text-white shadow-sm dark:bg-slate-200 dark:text-slate-900'
              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          不分类
        </button>

        {customSubjects.map((sub) => {
          const active = currentId === sub.id;
          return (
            <button
              key={sub.id}
              type="button"
              onClick={() => onChange(sub.id)}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                active
                  ? 'text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}
              style={active ? { backgroundColor: sub.color } : undefined}
            >
              {!active && (
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: sub.color }} />
              )}
              {sub.name}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="inline-flex items-center gap-1 rounded-full border border-dashed border-blue-400 px-3 py-1.5 text-xs font-medium text-blue-700 transition hover:bg-blue-50 dark:border-sky-500 dark:text-sky-300 dark:hover:bg-blue-950/40"
        >
          {adding ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
          {adding ? '收起' : '自定义'}
        </button>
      </div>

      {adding && (
        <div className="space-y-2 rounded-2xl border border-blue-200 bg-blue-50/50 p-3 dark:border-blue-900/60 dark:bg-blue-950/30">
          <div className="flex gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleQuickAdd();
                }
              }}
              placeholder="输入新科目，如：线性代数 / 数据结构"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={() => void handleQuickAdd()}
              className="shrink-0 rounded-xl bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
            >
              添加
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {SUBJECT_COLOR_PRESETS.slice(0, 7).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setNewColor(c)}
                className={`h-5 w-5 rounded-full transition ${
                  newColor === c
                    ? 'ring-2 ring-slate-900 ring-offset-1 dark:ring-white dark:ring-offset-slate-900'
                    : ''
                }`}
                style={{ backgroundColor: c }}
                aria-label={c}
              />
            ))}
          </div>
        </div>
      )}

      <SubjectManagerModal
        open={managerOpen}
        onClose={() => setManagerOpen(false)}
        onDeleted={(deletedId) => {
          if (currentId === deletedId) onChange('other');
        }}
      />
    </div>
  );
}
