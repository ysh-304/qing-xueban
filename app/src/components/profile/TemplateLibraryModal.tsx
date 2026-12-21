import { useState } from 'react';
import { Copy, Trash2 } from 'lucide-react';
import { ModalShell } from '../ModalShell';
import { decodeTemplateShareCode, encodeTemplateShareCode } from '../../utils/templateShareCode';
import { getLocalDateKey } from '../../utils/dateAndStats';
import type { PlanTemplate } from '../../types/models';

interface TemplateLibraryModalProps {
  open: boolean;
  templates: PlanTemplate[];
  displayName?: string;
  onClose: () => void;
  onSaveTemplate: (
    tpl: Partial<PlanTemplate> & { name: string; category: string; items: PlanTemplate['items'] },
  ) => Promise<void>;
  onImportTemplateToDate: (templateId: string, dateKey: string) => Promise<number>;
  onRemoveTemplate: (id: string) => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

export function TemplateLibraryModal({
  open,
  templates,
  displayName,
  onClose,
  onSaveTemplate,
  onImportTemplateToDate,
  onRemoveTemplate,
  onToast,
}: TemplateLibraryModalProps) {
  const [tplShareInput, setTplShareInput] = useState('');

  return (
    <ModalShell open={open} onClose={onClose} title="学习计划模板库">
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
                  await onSaveTemplate({
                    name: draft.name,
                    category: draft.category,
                    description: draft.description,
                    authorLabel: draft.authorLabel,
                    items: draft.items,
                  });
                  setTplShareInput('');
                  onToast(`已导入模板「${draft.name}」`, 'success');
                } catch (err) {
                  onToast(err instanceof Error ? err.message : '口令无效', 'warning');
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
                      const code = encodeTemplateShareCode(tpl, displayName);
                      try {
                        await navigator.clipboard.writeText(code);
                        onToast('已复制模板分享口令', 'success');
                      } catch {
                        onToast('当前环境不支持自动复制，请重试', 'warning');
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
                      const n = await onImportTemplateToDate(tpl.id, getLocalDateKey());
                      onClose();
                      onToast(n > 0 ? `已导入 ${n} 条任务到今日` : '今日已有同名任务', 'success');
                    }}
                    className="rounded-lg bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                  >
                    套用到今日
                  </button>
                  {!tpl.isBuiltin && (
                    <button
                      type="button"
                      onClick={async () => {
                        await onRemoveTemplate(tpl.id);
                        onToast('模板已删除', 'info');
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
  );
}
