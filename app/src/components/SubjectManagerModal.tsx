import React, { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { ModalShell } from './ModalShell';
import { SubjectIcon } from './SubjectIcon';
import { useAppData } from '../context/AppDataContext';
import { SUBJECT_COLOR_PRESETS, SUBJECT_ICON_OPTIONS } from '../db/defaults';
import type { Subject } from '../types/models';

interface SubjectManagerModalProps {
  open: boolean;
  onClose: () => void;
  onDeleted?: (deletedId: string) => void;
}

export function SubjectManagerModal({
  open,
  onClose,
  onDeleted,
}: SubjectManagerModalProps) {
  const { subjects, saveSubject, removeSubject, toast } = useAppData();
  const [editingSub, setEditingSub] = useState<Subject | null>(null);
  const [subName, setSubName] = useState('');
  const [subColor, setSubColor] = useState(SUBJECT_COLOR_PRESETS[0]);
  const [subIcon, setSubIcon] = useState<string>('BookOpen');

  const resetForm = () => {
    setEditingSub(null);
    setSubName('');
    setSubColor(SUBJECT_COLOR_PRESETS[0]);
    setSubIcon('BookOpen');
  };

  const startEdit = (s: Subject) => {
    setEditingSub(s);
    setSubName(s.name);
    setSubColor(s.color);
    setSubIcon(s.icon);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subName.trim()) {
      toast('请填写科目标签名称', 'warning');
      return;
    }
    await saveSubject({
      id: editingSub?.id,
      name: subName,
      color: subColor,
      icon: subIcon,
      sortOrder: editingSub?.sortOrder ?? subjects.length + 1,
    });
    resetForm();
    toast(editingSub ? '科目已更新' : '新科目已添加', 'success');
  };

  return (
    <ModalShell
      open={open}
      onClose={() => {
        resetForm();
        onClose();
      }}
      title="科目标签管理"
    >
      <div className="space-y-4">
        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
          可自由新建、改名、换色或删掉用不到的默认科目；删除后原有任务与专注记录会安全保留并归为「不分类」。
        </p>

        <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
          {subjects.map((s) => {
            const displayName = s.id === 'other' && s.name === '其他' ? '不分类' : s.name;
            return (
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
                  <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
                    {displayName}
                  </span>
                  {s.isDefault && <span className="text-[10px] text-slate-400">默认</span>}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => startEdit(s)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-blue-700 dark:hover:bg-slate-700"
                    title="编辑"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  {s.id !== 'other' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await removeSubject(s.id);
                        if (editingSub?.id === s.id) resetForm();
                        onDeleted?.(s.id);
                        toast('已删除科目，原记录已归为「不分类」', 'info');
                      }}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-red-600 dark:hover:bg-slate-700"
                      title="删除"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <form
          onSubmit={(e) => void handleSave(e)}
          className="space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800"
        >
          <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
            {editingSub ? `编辑「${editingSub.name}」` : '新建科目标签'}
          </div>
          <input
            type="text"
            value={subName}
            onChange={(e) => setSubName(e.target.value)}
            placeholder="例：线性代数 / 数据结构 / 雅思"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <div className="flex flex-wrap gap-2">
            {SUBJECT_COLOR_PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setSubColor(c)}
                className={`h-6 w-6 rounded-full ${
                  subColor === c
                    ? 'ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-slate-900'
                    : ''
                }`}
                style={{ backgroundColor: c }}
                aria-label={c}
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
                onClick={resetForm}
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
  );
}
