import { useEffect, useState } from 'react';
import { RotateCcw, Sparkles } from 'lucide-react';
import { ModalShell } from './ModalShell';
import { DEFAULT_LOCK_MOTTO, LOCK_MOTTO_PRESETS } from '../db/defaults';
import { normalizeLockMotto } from '../utils/focusGuard';

interface LockMottoModalProps {
  open: boolean;
  value: string;
  onClose: () => void;
  onSave: (motto: string) => Promise<void> | void;
}

const MAX_MOTTO_LEN = 60;

export function LockMottoModal({ open, value, onClose, onSave }: LockMottoModalProps) {
  const [draft, setDraft] = useState<string>(value || DEFAULT_LOCK_MOTTO);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(value || DEFAULT_LOCK_MOTTO);
    }
  }, [open, value]);

  const previewText = normalizeLockMotto(draft, DEFAULT_LOCK_MOTTO, MAX_MOTTO_LEN);

  const handleSave = async () => {
    try {
      setSaving(true);
      await onSave(previewText);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell open={open} onClose={onClose} title="自定义锁屏激励语" maxWidthClass="max-w-md">
      <div className="space-y-4">
        {/* 原生锁屏效果实时预览 */}
        <div className="rounded-3xl bg-gradient-to-br from-[#0B1220] via-[#172554] to-[#0F172A] px-5 py-6 text-center text-white shadow-inner">
          <div className="inline-flex items-center rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-sky-200">
            轻学伴 · 强制专注锁机
          </div>
          <div className="mt-4 text-lg font-extrabold leading-relaxed tracking-wide text-white">
            {previewText}
          </div>
          <div className="mt-2 text-[11px] text-slate-300">
            专注期间已锁定手机 · 示例任务
          </div>
          <div className="mt-3 tabular-nums text-4xl font-black tracking-tight text-white/95">
            25:00
          </div>
        </div>

        {/* 自定义输入区 */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              写一句话激励专注中的自己
            </span>
            <button
              type="button"
              onClick={() => setDraft(DEFAULT_LOCK_MOTTO)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline dark:text-sky-400"
            >
              <RotateCcw className="h-3 w-3" />
              恢复默认
            </button>
          </div>
          <textarea
            rows={2}
            maxLength={MAX_MOTTO_LEN}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={DEFAULT_LOCK_MOTTO}
            className="w-full resize-none rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm leading-relaxed outline-none transition focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>留空保存时将自动使用默认激励语</span>
            <span className="tabular-nums">{draft.length}/{MAX_MOTTO_LEN}</span>
          </div>
        </div>

        {/* 快捷励志预设 */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <Sparkles className="h-3.5 w-3.5 text-amber-500" />
            <span>快捷预设（点按填入后可继续编辑）</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {LOCK_MOTTO_PRESETS.map((preset) => {
              const selected = draft.trim() === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDraft(preset)}
                  className={`rounded-xl border px-2.5 py-1.5 text-left text-[11px] font-medium transition ${
                    selected
                      ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-sky-500 dark:bg-blue-950/60 dark:text-sky-200'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-300 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-2xl border border-slate-200 py-2.5 text-sm font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="rounded-2xl bg-blue-700 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 active:scale-[0.99] disabled:opacity-60"
          >
            {saving ? '保存中…' : '保存激励语'}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
