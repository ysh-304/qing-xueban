import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FolderDown,
  HelpCircle,
  Share2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { ModalShell } from './ModalShell';
import { APP_VERSION } from '../constants/version';
import {
  downloadVerifiedApkInApp,
  getCachedApkForVersion,
  openExternalDownload,
  saveVerifiedApkToPhoneDownloads,
  shareVerifiedApkToQQ,
  triggerNativeApkInstall,
  type CachedApkResult,
  type RemoteReleaseInfo,
} from '../utils/updater';

interface UpdateModalProps {
  open: boolean;
  info: RemoteReleaseInfo | null;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'warning') => void;
  onIgnoreThisVersion?: (version: string) => void;
}

export function UpdateModal({
  open,
  info,
  onClose,
  onNotify,
  onIgnoreThisVersion,
}: UpdateModalProps) {
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageText, setStageText] = useState('');
  const [cachedApk, setCachedApk] = useState<CachedApkResult | null>(null);
  const [showBypassGuide, setShowBypassGuide] = useState(false);

  useEffect(() => {
    if (!open || !info) return;
    setCachedApk(getCachedApkForVersion(info.version));
    setDownloading(false);
    setProgress(0);
    setStageText('');
  }, [open, info]);

  if (!open || !info) return null;

  const ensureDownloaded = async (): Promise<CachedApkResult | null> => {
    if (cachedApk && cachedApk.version === info.version) return cachedApk;
    setDownloading(true);
    setProgress(2);
    setStageText('正在连接更新节点...');
    const res = await downloadVerifiedApkInApp(info, (pct, stage) => {
      setProgress(pct);
      setStageText(stage);
    });
    setDownloading(false);
    if (!res.ok) {
      onNotify(res.message, 'warning');
      return null;
    }
    setCachedApk(res.cached);
    return res.cached;
  };

  const handleDirectInAppInstall = async () => {
    if (downloading) return;
    const ready = await ensureDownloaded();
    if (!ready) return;
    const installRes = await triggerNativeApkInstall(ready.filePath);
    onNotify(installRes.message, installRes.ok ? 'success' : 'warning');
  };

  const handleShareToQQ = async () => {
    if (downloading) return;
    const ready = await ensureDownloaded();
    if (!ready) return;
    const shareRes = await shareVerifiedApkToQQ(ready);
    onNotify(shareRes.message, shareRes.ok ? 'info' : 'warning');
  };

  const handleSaveToDownloads = async () => {
    if (downloading) return;
    const ready = await ensureDownloaded();
    if (!ready) return;
    const saveRes = await saveVerifiedApkToPhoneDownloads(ready);
    onNotify(saveRes.message, saveRes.ok ? 'success' : 'warning');
  };

  const isNewer = info.hasUpdate;

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={isNewer ? `发现新版本 v${info.version}` : `应用内自动更新器 (v${APP_VERSION})`}
      maxWidthClass="max-w-md"
    >
      <div className="space-y-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-sky-300">
            <Sparkles className="h-5 w-5" />
          </span>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            当前已装 <strong className="text-slate-800 dark:text-slate-200">v{APP_VERSION}</strong>
            {info.publishedAt ? ` · 发布于 ${info.publishedAt}` : ''}
            {!isNewer && ' · 已是最新版'}
          </div>
        </div>

        {/* 更新内容 */}
        <div className="max-h-40 overflow-y-auto rounded-2xl border border-slate-100 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-800/70">
          <div className="mb-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
            版本更新内容
          </div>
          <div className="whitespace-pre-line text-xs leading-relaxed text-slate-700 dark:text-slate-200">
            {info.notes || '功能优化与体验升级'}
          </div>
        </div>

        {/* 原生直装安全说明 */}
        <div className="flex items-start gap-2 rounded-xl border border-blue-100 bg-blue-50/90 px-3 py-2 text-[11px] leading-relaxed text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-sky-200">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-700 dark:text-sky-400" />
          <div>
            <strong>原生应用内直装（免浏览器拦截）</strong>：安装包在软件内直接下载并校验包名与文件头，<strong>不经过手机自带浏览器</strong>。首次开启“允许轻学伴安装应用”后即可一键覆盖升级，原有学习记录与留痕相册 100% 保留。
          </div>
        </div>

        {/* 实时下载进度 */}
        {downloading && (
          <div className="rounded-2xl border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/70">
            <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-blue-700 dark:text-sky-300">
              <span className="truncate pr-2">{stageText || '正在下载更新包...'}</span>
              <span className="shrink-0 tabular-nums">{progress}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-700 to-cyan-500 transition-all duration-150"
                style={{ width: `${Math.max(4, progress)}%` }}
              />
            </div>
          </div>
        )}

        {/* 下载完成就绪提示 */}
        {!downloading && cachedApk && (
          <div className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              安装包已校验通过（{(cachedApk.sizeBytes / 1048576).toFixed(2)} MB），可直接安装或走下方备用通道
            </span>
          </div>
        )}

        {/* 主按钮 + 双备用防拦截通道 */}
        <div className="space-y-2">
          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDirectInAppInstall()}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-2xl bg-blue-700 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800 disabled:opacity-65"
          >
            <Download className="h-4 w-4" />
            <span>
              {downloading
                ? `正在下载校验 (${progress}%)...`
                : cachedApk
                  ? '立即调起系统覆盖安装'
                  : isNewer
                    ? 'App 内一键下载并直接安装（推荐）'
                    : '重新下载并校验当前版本安装包'}
            </span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleShareToQQ()}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-2 py-2.5 text-xs font-semibold text-blue-800 transition hover:bg-blue-100 disabled:opacity-60 dark:border-blue-800 dark:bg-blue-950/50 dark:text-sky-200"
            >
              <Share2 className="h-3.5 w-3.5" /> 转发到 QQ 安装
            </button>
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleSaveToDownloads()}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-100 px-2 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <FolderDown className="h-3.5 w-3.5" /> 存到 Download
            </button>
          </div>
        </div>

        {/* 各品牌手机放行指南 */}
        <div className="overflow-hidden rounded-2xl border border-slate-200/80 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setShowBypassGuide((v) => !v)}
            className="flex w-full items-center justify-between bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-600 dark:bg-slate-800/80 dark:text-slate-300"
          >
            <span className="inline-flex items-center gap-1.5">
              <HelpCircle className="h-3.5 w-3.5 text-amber-500" />
              如果系统仍弹出“未备案 / 纯净模式拦截”怎么办？
            </span>
            {showBypassGuide ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          {showBypassGuide && (
            <div className="space-y-1.5 border-t border-slate-100 bg-white px-3.5 py-3 text-[11px] leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              <div>
                <strong>• 华为 / 荣耀（鸿蒙）</strong>：打开「设置 → 系统和更新 → 纯净模式」，关闭<strong>“增强防护”</strong>，安装时选“了解风险 → 仍要安装”。
              </div>
              <div>
                <strong>• 小米 / 红米（澎湃OS）</strong>：安装界面右上角设置图标暂时关闭“安全守护”，或选择单次授权安装。
              </div>
              <div>
                <strong>• OPPO / 一加 / vivo / iQOO</strong>：弹窗点“更多详情 / 了解风险 → 继续安装”（验证锁屏密码即可）。
              </div>
              <div>
                <strong>• 万能方式</strong>：下载后点击<strong>「转发到 QQ 安装」</strong>发到“我的电脑”，在手机 QQ 聊天窗点开即可顺畅覆盖升级。
              </div>
            </div>
          )}
        </div>

        {/* 底部辅助链接 */}
        <div className="flex items-center justify-between px-1 pt-1">
          <button
            type="button"
            onClick={() => openExternalDownload(info.releasePageUrl)}
            className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-blue-700 dark:hover:text-sky-400"
          >
            <ExternalLink className="h-3 w-3" /> 查看 GitHub 发布页
          </button>

          {isNewer && onIgnoreThisVersion && (
            <button
              type="button"
              onClick={() => {
                onIgnoreThisVersion(info.version);
                onClose();
              }}
              className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              忽略此版本弹窗
            </button>
          )}
        </div>
      </div>
    </ModalShell>
  );
}
