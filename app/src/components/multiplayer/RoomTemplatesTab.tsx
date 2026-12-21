import { useState } from 'react';
import { Copy, Download, Import, Share2, Trash2 } from 'lucide-react';
import type { PlanTemplate } from '../../types/models';
import type { RoomSharedTemplate } from '../../types/multiplayer';
import { decodeTemplateShareCode, encodeTemplateShareCode } from '../../utils/templateShareCode';
import { ModalShell } from '../ModalShell';

interface RoomTemplatesTabProps {
  localTemplates: PlanTemplate[];
  roomTemplates: RoomSharedTemplate[];
  currentUserId: string;
  isOwner: boolean;
  authorLabel?: string;
  onShareLocalTemplate: (tpl: PlanTemplate) => Promise<boolean>;
  onDeleteRoomTemplate: (id: string) => Promise<boolean>;
  onSaveLocalTemplate: (tpl: {
    name: string;
    category: string;
    description?: string;
    authorLabel?: string;
    items: PlanTemplate['items'];
  }) => Promise<void>;
  onToast: (msg: string, tone?: 'info' | 'success' | 'warning') => void;
}

export function RoomTemplatesTab({
  localTemplates,
  roomTemplates,
  currentUserId,
  isOwner,
  authorLabel,
  onShareLocalTemplate,
  onDeleteRoomTemplate,
  onSaveLocalTemplate,
  onToast,
}: RoomTemplatesTabProps) {
  const [pickOpen, setPickOpen] = useState(false);
  const [codeInput, setCodeInput] = useState('');

  const handleCopyCode = async (tpl: {
    name: string;
    category: string;
    description?: string;
    items: PlanTemplate['items'];
  }) => {
    const code = encodeTemplateShareCode(tpl, authorLabel);
    try {
      await navigator.clipboard.writeText(code);
      onToast('已复制模板分享口令，可直接发微信/QQ', 'success');
    } catch {
      onToast('当前环境不支持自动复制，请手动复制口令', 'warning');
    }
  };

  const handleImportCode = async () => {
    try {
      const draft = decodeTemplateShareCode(codeInput);
      await onSaveLocalTemplate({
        name: draft.name,
        category: draft.category,
        description: draft.description || `来自口令分享${draft.authorLabel ? `（${draft.authorLabel}）` : ''}`,
        authorLabel: draft.authorLabel,
        items: draft.items,
      });
      setCodeInput('');
      onToast(`已导入模板「${draft.name}」到我的模板库`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '口令解析失败', 'warning');
    }
  };

  return (
    <div className="space-y-4">
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">小队共享模板</h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              互相抄作业节奏，一键存入自己的本地模板库
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPickOpen(true)}
            className="flex shrink-0 items-center gap-1 rounded-xl bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
          >
            <Share2 className="h-3.5 w-3.5" />
            分享我的
          </button>
        </div>

        <div className="mt-3 space-y-2.5">
          {roomTemplates.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400 dark:border-slate-700">
              小队里还没有共享模板，点右上角分享一套吧
            </p>
          ) : (
            roomTemplates.map((tpl) => {
              const totalMin = tpl.items.reduce((s, it) => s + it.estimatedMinutes, 0);
              const canDelete = tpl.authorId === currentUserId || isOwner;
              return (
                <div
                  key={tpl.id}
                  className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                          {tpl.name}
                        </span>
                        <span className="shrink-0 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-800 dark:bg-blue-950 dark:text-sky-300">
                          {tpl.category}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {tpl.authorNickname} 分享 · {tpl.items.length} 条任务 · 约 {totalMin} 分钟
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleCopyCode(tpl)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
                        title="复制口令"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await onSaveLocalTemplate({
                            name: tpl.name,
                            category: tpl.category,
                            description: tpl.description || `来自小队成员 ${tpl.authorNickname}`,
                            authorLabel: tpl.authorNickname,
                            items: tpl.items,
                          });
                          onToast(`已将「${tpl.name}」存入我的模板库`, 'success');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                      >
                        <Download className="h-3 w-3" />
                        存入
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => void onDeleteRoomTemplate(tpl.id)}
                          className="rounded-lg p-1.5 text-slate-400 hover:text-rose-600"
                          title="删除"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
          <Import className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400" />
          粘贴口令导入模板（离线可用）
        </div>
        <textarea
          rows={2}
          value={codeInput}
          onChange={(e) => setCodeInput(e.target.value)}
          placeholder="粘贴以 QXB-TPL-1: 开头的模板口令..."
          className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        />
        <button
          type="button"
          disabled={!codeInput.trim()}
          onClick={() => void handleImportCode()}
          className="mt-2 w-full rounded-xl bg-cyan-700 py-2 text-xs font-semibold text-white transition hover:bg-cyan-800 disabled:opacity-50"
        >
          解析并存入我的模板库
        </button>
      </section>

      <ModalShell open={pickOpen} onClose={() => setPickOpen(false)} title="选择要分享的本地模板">
        <div className="space-y-2.5">
          {localTemplates.map((tpl) => (
            <div
              key={tpl.id}
              className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/70"
            >
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                  {tpl.name}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tpl.category} · {tpl.items.length} 条任务
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const ok = await onShareLocalTemplate(tpl);
                  if (ok) setPickOpen(false);
                }}
                className="shrink-0 rounded-xl bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white"
              >
                分享
              </button>
            </div>
          ))}
        </div>
      </ModalShell>
    </div>
  );
}
