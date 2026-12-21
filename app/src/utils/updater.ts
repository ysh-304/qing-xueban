import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import { Share } from '@capacitor/share';
import {
  buildApkCandidateUrls,
  buildUpdateCheckTasks,
  compareVersions,
  createFallbackCurrentReleaseInfo,
  parseGithubReleasePayload,
  parseVersionJsonPayload,
  sortReleaseInfos,
  type RemoteReleaseInfo,
} from './updaterSources';

export {
  buildApkCandidateUrls,
  compareVersions,
  createFallbackCurrentReleaseInfo,
  type RemoteReleaseInfo,
};

export const AUTO_UPDATE_STORAGE_KEY = 'qxb_auto_update_enabled';
export const IGNORED_UPDATE_VERSION_KEY = 'qxb_ignored_update_version';

export interface CachedApkResult {
  version: string;
  filePath: string;
  contentUri: string;
  sizeBytes: number;
}

interface DownloadProgressEvent {
  percent: number;
  stage?: string;
  downloadedBytes?: number;
  totalBytes?: number;
}

interface ApkUpdaterNativePlugin {
  canInstall(): Promise<{ granted: boolean }>;
  openInstallSettings(): Promise<{ granted: boolean; started?: boolean; error?: string }>;
  fetchText(options: {
    url: string;
    timeoutMs?: number;
  }): Promise<{
    ok: boolean;
    status: number;
    body: string;
  }>;
  checkCachedApk(options: { filePath: string }): Promise<{ exists: boolean; sizeBytes: number }>;
  downloadAndVerifyApk(options: {
    urls: string[];
    fileName: string;
    expectedSha256?: string;
  }): Promise<{
    ok: boolean;
    filePath: string;
    contentUri: string;
    sizeBytes: number;
    usedUrl: string;
  }>;
  installApk(options: { filePath: string }): Promise<{
    started?: boolean;
    granted?: boolean;
    error?: string;
  }>;
  saveApkToDownloads(options: { filePath: string; fileName: string }): Promise<{
    ok: boolean;
    savedPath: string;
  }>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (event: DownloadProgressEvent) => void,
  ): Promise<PluginListenerHandle>;
}

const ApkUpdater = registerPlugin<ApkUpdaterNativePlugin>('ApkUpdater');

export function getAutoUpdateEnabled(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_UPDATE_STORAGE_KEY);
    if (raw === null) return true;
    return raw === 'true';
  } catch {
    return true;
  }
}

export function setAutoUpdateEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_UPDATE_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // 忽略本地存储异常
  }
}

async function fetchWithTimeout(url: string, timeoutMs = 4500): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * 原生端直接走 ApkUpdater.fetchText（绕过 WebView CORS 且避免超时后双倍等待），网页端走 fetch
 */
async function fetchJsonSmart(url: string, timeoutMs = 4500): Promise<unknown> {
  if (Capacitor.isNativePlatform()) {
    const nativeRes = await ApkUpdater.fetchText({ url, timeoutMs });
    if (!nativeRes || typeof nativeRes.body !== 'string') {
      throw new Error('原生更新请求未返回有效内容');
    }
    return JSON.parse(nativeRes.body) as unknown;
  }
  const res = await fetchWithTimeout(url, timeoutMs);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

/**
 * 全源并发竞速检测更新：
 * 淘汰长缓存别名（testingcf/fastly jsdelivr）及失效节点（ghfast/ghproxy.net），
 * 所有高速节点并发查询，取最高版本号，彻底避免被单一旧缓存节点截胡。
 */
export async function checkForAppUpdate(): Promise<
  { ok: true; info: RemoteReleaseInfo } | { ok: false; error: string }
> {
  const tasks = buildUpdateCheckTasks(Capacitor.isNativePlatform(), Date.now());

  return new Promise((resolve) => {
    const validInfos: RemoteReleaseInfo[] = [];
    let settledCount = 0;
    let finished = false;
    let earlyTimer: number | null = null;

    const finalize = () => {
      if (finished) return;
      finished = true;
      if (earlyTimer !== null) {
        window.clearTimeout(earlyTimer);
        earlyTimer = null;
      }
      if (validInfos.length === 0) {
        resolve({
          ok: false,
          error: '暂时无法连接更新源，请检查手机网络后重试',
        });
        return;
      }
      const sorted = sortReleaseInfos(validInfos);
      resolve({ ok: true, info: sorted[0] });
    };

    tasks.forEach((task) => {
      fetchJsonSmart(task.url, 4500)
        .then((payload) => {
          const parsed =
            task.kind === 'github'
              ? parseGithubReleasePayload(payload)
              : parseVersionJsonPayload(payload);
          if (parsed) {
            validInfos.push(parsed);
            // 至少等 900ms 让更多高速节点返回，避免单一旧缓存节点 350ms 截胡最新版
            if (parsed.hasUpdate && earlyTimer === null && !finished) {
              earlyTimer = window.setTimeout(finalize, 900);
            }
          }
        })
        .catch(() => {
          // 单个节点失败不阻断其他节点并发竞速
        })
        .finally(() => {
          settledCount += 1;
          if (settledCount === tasks.length) {
            finalize();
          }
        });
    });
  });
}

export function openExternalDownload(url: string): void {
  if (Capacitor.isNativePlatform()) {
    window.location.href = url;
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function checkNativeInstallPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return true;
  try {
    const res = await ApkUpdater.canInstall();
    return Boolean(res.granted);
  } catch {
    return false;
  }
}

export async function requestNativeInstallPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return true;
  try {
    const res = await ApkUpdater.openInstallSettings();
    return Boolean(res.granted);
  } catch {
    return false;
  }
}

let lastCachedApk: CachedApkResult | null = null;
let inFlightDownload: Promise<
  { ok: true; cached: CachedApkResult } | { ok: false; message: string }
> | null = null;

export function getCachedApkForVersion(version: string): CachedApkResult | null {
  if (lastCachedApk && lastCachedApk.version === version) return lastCachedApk;
  return null;
}

export function clearCachedApk(): void {
  lastCachedApk = null;
}

/** App 内原生多线路下载与五重 APK 校验（带缓存存在性复查与并发防重锁） */
export async function downloadVerifiedApkInApp(
  info: RemoteReleaseInfo,
  onProgress: (pct: number, stageText: string) => void,
): Promise<{ ok: true; cached: CachedApkResult } | { ok: false; message: string }> {
  const existing = getCachedApkForVersion(info.version);
  if (existing) {
    if (Capacitor.isNativePlatform()) {
      try {
        const check = await ApkUpdater.checkCachedApk({ filePath: existing.filePath });
        if (check?.exists) {
          onProgress(100, '安装包已在本地校验就绪');
          return { ok: true, cached: existing };
        }
      } catch {
        // 校验失败时继续重下
      }
      lastCachedApk = null;
    } else {
      onProgress(100, '安装包已在本地校验就绪');
      return { ok: true, cached: existing };
    }
  }

  if (!Capacitor.isNativePlatform()) {
    openExternalDownload(info.mirrorApkUrl);
    return {
      ok: false,
      message: '当前为网页预览模式，已触发浏览器下载（手机安装 APK 后支持应用内直装）',
    };
  }

  if (inFlightDownload) {
    return inFlightDownload;
  }

  const fileName = `轻学伴-v${info.version}.apk`;
  inFlightDownload = (async () => {
    let listener: PluginListenerHandle | null = null;
    try {
      listener = await ApkUpdater.addListener('downloadProgress', (evt) => {
        onProgress(
          typeof evt.percent === 'number' ? evt.percent : 10,
          evt.stage || '正在下载更新包...',
        );
      });

      onProgress(2, '正在连接高速更新节点...');
      const dlRes = await ApkUpdater.downloadAndVerifyApk({
        urls:
          info.candidateUrls && info.candidateUrls.length > 0
            ? info.candidateUrls
            : buildApkCandidateUrls(info.apkUrl),
        fileName,
        expectedSha256: info.apkSha256,
      });

      const cached: CachedApkResult = {
        version: info.version,
        filePath: dlRes.filePath,
        contentUri: dlRes.contentUri,
        sizeBytes: dlRes.sizeBytes,
      };
      lastCachedApk = cached;
      onProgress(100, '安装包完整性校验通过');
      return { ok: true as const, cached };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '网络异常';
      return {
        ok: false as const,
        message: `${msg}（可尝试切换网络或点击下方备用通道）`,
      };
    } finally {
      if (listener) {
        await listener.remove().catch(() => {});
      }
      inFlightDownload = null;
    }
  })();

  return inFlightDownload;
}

/** 调起安卓原生系统安装器进行同签名覆盖升级 */
export async function triggerNativeApkInstall(
  filePath: string,
): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await ApkUpdater.installApk({ filePath });
    if (res.started) {
      return {
        ok: true,
        message: '已调起系统安装界面，点击“更新/继续安装”即可保留全部学习数据升级',
      };
    }
    if (res.granted === false) {
      return {
        ok: false,
        message: '请先开启“允许轻学伴安装应用”，再点击立即安装',
      };
    }
    return {
      ok: true,
      message: '已请求系统安装器，请按屏幕提示完成升级',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '未知错误';
    if (msg.includes('不存在')) {
      lastCachedApk = null;
    }
    return {
      ok: false,
      message: `系统安装器被拦截（${msg}），可点击下方“转发到 QQ 安装”或“存到 Download 目录”`,
    };
  }
}

/** 备用通道 1：零重复下载直接分享到 QQ 安装 */
export async function shareVerifiedApkToQQ(
  cached: CachedApkResult,
): Promise<{ ok: boolean; message: string }> {
  try {
    await Share.share({
      title: `轻学伴 v${cached.version} 更新包`,
      text: `轻学伴 v${cached.version} 安装包（发到 QQ 后点击即可覆盖升级）`,
      url: cached.contentUri,
      dialogTitle: '选择发送给 QQ“我的电脑”即可免拦截安装',
    });
    return { ok: true, message: '请在分享面板选择 QQ 发送，在 QQ 内点击即可安装' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '取消分享';
    return { ok: false, message: `未完成分享：${msg}` };
  }
}

/** 备用通道 2：保存到手机系统 Download 目录 */
export async function saveVerifiedApkToPhoneDownloads(
  cached: CachedApkResult,
): Promise<{ ok: boolean; message: string }> {
  try {
    const fileName = `轻学伴-v${cached.version}.apk`;
    const res = await ApkUpdater.saveApkToDownloads({
      filePath: cached.filePath,
      fileName,
    });
    return {
      ok: true,
      message: `已保存至「文件管理 → ${res.savedPath}」，点击即可安装升级`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '保存失败';
    return { ok: false, message: `保存失败：${msg}` };
  }
}
