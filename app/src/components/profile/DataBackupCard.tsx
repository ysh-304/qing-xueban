import React, { useRef, useState } from 'react';
import { Database, Download, FileSpreadsheet, HardDrive, ShieldCheck, Upload } from 'lucide-react';
import { exportBackupJson, exportSessionsCsv } from '../../utils/exportImport';
import { formatBytes } from '../../utils/dateAndStats';
import type { StorageStats } from '../../types/models';

interface DataBackupCardProps {
  protectCardsRemaining: number;
  storageStats: StorageStats;
  importDisabledReason?: string;
  onPickedBackupJson: (jsonText: string) => void;
  onPruneImages: (days: number) => Promise<number>;
  onToast: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

export function DataBackupCard({
  protectCardsRemaining,
  storageStats,
  importDisabledReason,
  onPickedBackupJson,
  onPruneImages,
  onToast,
}: DataBackupCardProps) {
  const [exporting, setExporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleExportJson = async (includeImages: boolean) => {
    try {
      setExporting(true);
      const res = await exportBackupJson(includeImages);
      onToast(
        res.mode === 'downloaded'
          ? `备份已导出${includeImages ? `（含 ${res.imageCount} 张图）` : ''}`
          : '已调起系统分享备份文件',
        'success',
      );
    } catch {
      onToast('备份导出失败', 'warning');
    } finally {
      setExporting(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      setExporting(true);
      const res = await exportSessionsCsv();
      onToast(
        res.mode === 'downloaded'
          ? `已导出 ${res.count} 条记录（Excel 打开不乱码）`
          : '已调起系统分享 CSV',
        'success',
      );
    } catch {
      onToast('CSV 导出失败', 'warning');
    } finally {
      setExporting(false);
    }
  };

  const handlePickBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      onPickedBackupJson(text);
    } catch {
      onToast('读取文件失败', 'warning');
    }
  };

  return (
    <section className="space-y-3 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
          <Database className="h-4 w-4 text-blue-700 dark:text-sky-400" />
          <span>数据安全与换机备份</span>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-violet-700 dark:text-violet-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          保护卡 {protectCardsRemaining}/2
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleExportJson(false)}
          className="flex items-center justify-center gap-1.5 rounded-xl bg-blue-700 py-2.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" />
          JSON 备份（轻量）
        </button>
        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleExportJson(true)}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 py-2.5 text-xs font-semibold text-blue-800 dark:border-blue-800 dark:bg-blue-950/50 dark:text-sky-200"
        >
          <Download className="h-3.5 w-3.5" />
          含图完整备份
        </button>
        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleExportCsv()}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
          导出 CSV 表格
        </button>
        <button
          type="button"
          disabled={Boolean(importDisabledReason)}
          title={importDisabledReason}
          onClick={() => fileRef.current?.click()}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-xs font-semibold text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <Upload className="h-3.5 w-3.5 text-blue-600" />
          导入恢复备份
        </button>
        <input ref={fileRef} type="file" accept=".json,application/json" onChange={handlePickBackupFile} className="hidden" />
      </div>
      <p className="text-[11px] text-slate-400">
        {importDisabledReason || '隐私保护：导出 JSON 备份时自动剥离共学登录令牌与锁机密码。'}
      </p>

      <div className="rounded-2xl bg-slate-50 p-3 text-xs dark:bg-slate-800/70">
        <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
          <span className="flex items-center gap-1.5 font-medium">
            <HardDrive className="h-3.5 w-3.5" />
            本地空间占用
          </span>
          <span className="tabular-nums text-[11px] text-slate-400">
            数据 {formatBytes(storageStats.dataBytesEstimate)} · 图片 {formatBytes(storageStats.imageBytes)}（{storageStats.imageCount} 张）
          </span>
        </div>
        {storageStats.imageCount > 0 && (
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={async () => {
                const n = await onPruneImages(30);
                onToast(n > 0 ? `已清理 ${n} 张 30 天前图片` : '没有超过 30 天的留痕图片', 'info');
              }}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              清理 30 天前图片
            </button>
            <button
              type="button"
              onClick={async () => {
                const n = await onPruneImages(90);
                onToast(n > 0 ? `已清理 ${n} 张 90 天前图片` : '没有超过 90 天的留痕图片', 'info');
              }}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              清理 90 天前图片
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
