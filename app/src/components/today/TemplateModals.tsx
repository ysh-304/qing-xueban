import React, { useState } from 'react';
import { Copy } from 'lucide-react';
import { ModalShell } from '../ModalShell';
import type { PlanTemplate, StudyTask } from '../../types/models';
import { decodeTemplateShareCode, encodeTemplateShareCode } from '../../utils/templateShareCode';

interface ImportTemplateModalProps {
  open: boolean;
  templates: PlanTemplate[];
  todayKey: string;
  onClose: () => void;
  onImport: (templateId: string, dateKey: string) => Promise<number>;
  onSaveSharedTemplate?: (tpl: {
    name: string;
    category: string;
    description?: string;
    authorLabel?: string;
    items: PlanTemplate['items'];
  }) => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

export function ImportTemplateModal({
  open,
  templates,
  todayKey,
  onClose,
  onImport,
  onSaveSharedTemplate,
  onToast,
}: ImportTemplateModalProps) {
  const [shareCodeText, setShareCodeText] = useState('');

  const handleCopy = async (tpl: PlanTemplate) => {
    const code = encodeTemplateShareCode(tpl);
    try {
      await navigator.clipboard.writeText(code);
      onToast('已复制模板分享口令', 'success');
    } catch {
      onToast('当前环境不支持自动复制', 'warning');
    }
  };

  const handleImportShareCode = async () => {
    if (!onSaveSharedTemplate) return;
    try {
      const draft = decodeTemplateShareCode(shareCodeText);
      await onSaveSharedTemplate({
        name: draft.name,
        category: draft.category,
        description: draft.description,
        authorLabel: draft.authorLabel,
        items: draft.items,
      });
      setShareCodeText('');
      onToast(`已导入模板「${draft.name}」到模板库`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '口令解析失败', 'warning');
    }
  };

  return (
    <ModalShell open={open} onClose={onClose} title="一键导入学习模板">
      <div className="space-y-3">
        {onSaveSharedTemplate && (
          <div className="rounded-2xl border border-cyan-200/80 bg-cyan-50/70 p-3 dark:border-cyan-900/50 dark:bg-cyan-950/30">
            <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
              口令导入好友模板（无需联网）
            </div>
            <div className="mt-2 flex gap-2">
              <input
                type="text"
                value={shareCodeText}
                onChange={(e) => setShareCodeText(e.target.value)}
                placeholder="粘贴 QXB-TPL-1:... 口令"
                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                disabled={!shareCodeText.trim()}
                onClick={() => void handleImportShareCode()}
                className="shrink-0 rounded-xl bg-cyan-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                导入
              </button>
            </div>
          </div>
        )}

        {templates.map((tpl) => {
          const totalMin = tpl.items.reduce((acc, i) => acc + i.estimatedMinutes, 0);
          return (
            <div
              key={tpl.id}
              className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-800/60"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                      {tpl.name}
                    </span>
                    <span className="shrink-0 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-800 dark:bg-blue-950/70 dark:text-sky-300">
                      {tpl.category}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {tpl.description || `${tpl.items.length} 条任务 · 约 ${totalMin} 分钟`}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleCopy(tpl)}
                    className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
                    title="复制口令"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const added = await onImport(tpl.id, todayKey);
                      onClose();
                      onToast(added > 0 ? `已导入 ${added} 条任务到今日` : '今日已存在相同任务', 'success');
                    }}
                    className="rounded-xl bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                  >
                    导入
                  </button>
                </div>
              </div>
              <ul className="mt-2.5 space-y-1 border-t border-slate-200/70 pt-2 text-[11px] text-slate-600 dark:border-slate-700 dark:text-slate-300">
                {tpl.items.slice(0, 4).map((it, idx) => (
                  <li key={idx} className="flex justify-between gap-2">
                    <span className="truncate">• {it.title}</span>
                    <span className="shrink-0 tabular-nums text-slate-400">{it.estimatedMinutes}m</span>
                  </li>
                ))}
                {tpl.items.length > 4 && (
                  <li className="text-slate-400">…共 {tpl.items.length} 条</li>
                )}
              </ul>
            </div>
          );
        })}
      </div>
    </ModalShell>
  );
}

interface SaveTemplateModalProps {
  open: boolean;
  todayTasks: StudyTask[];
  todayKey: string;
  onClose: () => void;
  onSave: (tpl: { name: string; category: string; description: string; items: PlanTemplate['items'] }) => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

export function SaveTemplateModal({
  open,
  todayTasks,
  todayKey,
  onClose,
  onSave,
  onToast,
}: SaveTemplateModalProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('日常自习');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || todayTasks.length === 0) {
      onToast('请填写模板名称并确保今日至少有 1 条任务', 'warning');
      return;
    }
    await onSave({
      name,
      category,
      description: `保存自 ${todayKey} 的 ${todayTasks.length} 条日常任务`,
      items: todayTasks.map((t) => ({
        title: t.title,
        subjectId: t.subjectId,
        estimatedMinutes: t.estimatedMinutes,
        microStep: t.microStep,
      })),
    });
    setName('');
    onClose();
    onToast('已另存为我的学习模板', 'success');
  };

  return (
    <ModalShell open={open} onClose={onClose} title="将今日清单另存为模板">
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="例：我的周三高效晚自习节奏"
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        />
        <input
          type="text"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          placeholder="分类（如：日常自习 / 期末）"
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        />
        <button
          type="submit"
          className="w-full rounded-2xl bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
        >
          保存模板（含 {todayTasks.length} 条任务）
        </button>
      </form>
    </ModalShell>
  );
}
