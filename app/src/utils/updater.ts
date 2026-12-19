import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import { Share } from '@capacitor/share';
import {
  APP_VERSION,
  GITHUB_OWNER,
  GITHUB_RELEASES_URL,
  GITHUB_REPO,
} from '../constants/version';

export const AUTO_UPDATE_STORAGE_KEY = 'qxb_auto_update_enabled';
export const IGNORED_UPDATE_VERSION_KEY = 'qxb_ignored_update_version';

export interface RemoteReleaseInfo {
  version: string;
  publishedAt: string;
  notes: string;
  apkUrl: string;
  mirrorApkUrl: string;
  candidateUrls: string[];
  releasePageUrl: string;
  hasUpdate: boolean;
}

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
  downloadAndVerifyApk(options: {
    urls: string[];
    fileName: string;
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

function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^[vV]/, '');
}

export function compareVersions(aRaw: string, bRaw: string): number {
  const a = normalizeVersion(aRaw)
    .split(/[.-]/)
    .map((n) => Number.parseInt(n, 10) || 0);
  const b = normalizeVersion(bRaw)
    .split(/[.-]/)
    .map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(a.length, b.length, 3);
  for (let i = 0; i < len; i += 1) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av > bv) return 1;
    if (av < bv) return -1;
  }
  return 0;
}

export function buildApkCandidateUrls(directGithubUrl: string): string[] {
  if (!directGithubUrl.startsWith('https://github.com/')) {
    return [directGithubUrl];
  }
  return [
    `https://ghfast.top/${directGithubUrl}`,
    `https://gh-proxy.com/${directGithubUrl}`,
    `https://ghproxy.net/${directGithubUrl}`,
    directGithubUrl,
  ];
}

function repoBaseUrl(): string {
  return `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`;
}

async function fetchWithTimeout(url: string, timeoutMs = 6000): Promise<Response> {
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

async function checkViaGithubApi(): Promise<RemoteReleaseInfo> {
  const apiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
  const res = await fetchWithTimeout(apiUrl, 6000);
  if (res.status === 404) {
    const fallbackApk = `${repoBaseUrl()}/releases/download/v${APP_VERSION}/QingXueBan-v${APP_VERSION}.apk`;
    const candidates = buildApkCandidateUrls(fallbackApk);
    return {
      version: APP_VERSION,
      publishedAt: '',
      notes: '仓库暂未发布新版本',
      apkUrl: fallbackApk,
      mirrorApkUrl: candidates[0],
      candidateUrls: candidates,
      releasePageUrl: GITHUB_RELEASES_URL,
      hasUpdate: false,
    };
  }
  if (!res.ok) {
    throw new Error(`GitHub API HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    tag_name?: string;
    body?: string;
    published_at?: string;
    html_url?: string;
    assets?: Array<{ name?: string; browser_download_url?: string }>;
  };

  const remoteVer = normalizeVersion(json.tag_name || APP_VERSION);
  const apkAsset =
    json.assets?.find((a) => a.name?.toLowerCase().endsWith('.apk')) ||
    json.assets?.[0];
  const directApk =
    apkAsset?.browser_download_url ||
    `${repoBaseUrl()}/releases/download/v${remoteVer}/QingXueBan-v${remoteVer}.apk`;
  const candidates = buildApkCandidateUrls(directApk);

  return {
    version: remoteVer,
    publishedAt: json.published_at ? json.published_at.slice(0, 10) : '',
    notes: (json.body || '性能优化与体验提升').trim(),
    apkUrl: directApk,
    mirrorApkUrl: candidates[0],
    candidateUrls: candidates,
    releasePageUrl: json.html_url || GITHUB_RELEASES_URL,
    hasUpdate: compareVersions(remoteVer, APP_VERSION) > 0,
  };
}

async function checkViaVersionJson(): Promise<RemoteReleaseInfo> {
  const ts = Date.now();
  const rawUrl = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/main/version.json`;
  const candidates = [
    `https://testingcf.jsdelivr.net/gh/${GITHUB_OWNER}/${GITHUB_REPO}@main/version.json?t=${ts}`,
    `https://fastly.jsdelivr.net/gh/${GITHUB_OWNER}/${GITHUB_REPO}@main/version.json?t=${ts}`,
    `https://ghfast.top/${rawUrl}?t=${ts}`,
    `https://gh-proxy.com/${rawUrl}?t=${ts}`,
    `${rawUrl}?t=${ts}`,
  ];

  let lastErr: unknown;
  for (const url of candidates) {
    try {
      const res = await fetchWithTimeout(url, 5000);
      if (!res.ok) continue;
      const json = (await res.json()) as {
        version?: string;
        publishedAt?: string;
        notes?: string;
        apkUrl?: string;
        releasePageUrl?: string;
      };
      if (!json || typeof json.version !== 'string') continue;

      const remoteVer = normalizeVersion(json.version);
      const directApk =
        json.apkUrl ||
        `${repoBaseUrl()}/releases/download/v${remoteVer}/QingXueBan-v${remoteVer}.apk`;
      const apkCandidates = buildApkCandidateUrls(directApk);

      return {
        version: remoteVer,
        publishedAt: json.publishedAt || '',
        notes: (json.notes || '性能优化与功能更新').trim(),
        apkUrl: directApk,
        mirrorApkUrl: apkCandidates[0],
        candidateUrls: apkCandidates,
        releasePageUrl: json.releasePageUrl || GITHUB_RELEASES_URL,
        hasUpdate: compareVersions(remoteVer, APP_VERSION) > 0,
      };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('无法连接更新源');
}

export function createFallbackCurrentReleaseInfo(): RemoteReleaseInfo {
  const directApk = `${repoBaseUrl()}/releases/download/v${APP_VERSION}/QingXueBan-v${APP_VERSION}.apk`;
  const candidates = buildApkCandidateUrls(directApk);
  return {
    version: APP_VERSION,
    publishedAt: '',
    notes:
      '1. 支持启动时自动检测更新开关与手动立即检测\n2. 新增 App 内原生下载校验与免浏览器直接覆盖安装\n3. 配备转发到 QQ 安装与存到手机 Download 目录双备用防拦截通道',
    apkUrl: directApk,
    mirrorApkUrl: candidates[0],
    candidateUrls: candidates,
    releasePageUrl: GITHUB_RELEASES_URL,
    hasUpdate: false,
  };
}

/** 双源并发检测更新：同时请求 GitHub Releases API 与国内 CDN 清单，取版本号更高者 */
export async function checkForAppUpdate(): Promise<
  { ok: true; info: RemoteReleaseInfo } | { ok: false; error: string }
> {
  const results = await Promise.allSettled([
    checkViaGithubApi(),
    checkViaVersionJson(),
  ]);

  const validInfos: RemoteReleaseInfo[] = [];
  for (const r of results) {
    if (r.status === 'fulfilled') validInfos.push(r.value);
  }

  if (validInfos.length === 0) {
    return {
      ok: false,
      error: '暂时无法连接 GitHub 更新源，请检查手机网络后重试',
    };
  }

  validInfos.sort((a, b) => compareVersions(b.version, a.version));
  return { ok: true, info: validInfos[0] };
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

export function getCachedApkForVersion(version: string): CachedApkResult | null {
  if (lastCachedApk && lastCachedApk.version === version) return lastCachedApk;
  return null;
}

/** App 内原生多线路下载与三重 APK 校验（不经过手机自带浏览器） */
export async function downloadVerifiedApkInApp(
  info: RemoteReleaseInfo,
  onProgress: (pct: number, stageText: string) => void,
): Promise<{ ok: true; cached: CachedApkResult } | { ok: false; message: string }> {
  const existing = getCachedApkForVersion(info.version);
  if (existing) {
    onProgress(100, '安装包已在本地校验就绪');
    return { ok: true, cached: existing };
  }

  if (!Capacitor.isNativePlatform()) {
    openExternalDownload(info.mirrorApkUrl);
    return {
      ok: false,
      message: '当前为网页预览模式，已触发浏览器下载（手机安装 APK 后支持应用内直装）',
    };
  }

  const fileName = `轻学伴-v${info.version}.apk`;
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
    });

    const cached: CachedApkResult = {
      version: info.version,
      filePath: dlRes.filePath,
      contentUri: dlRes.contentUri,
      sizeBytes: dlRes.sizeBytes,
    };
    lastCachedApk = cached;
    onProgress(100, '安装包完整性校验通过');
    return { ok: true, cached };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '网络异常';
    return {
      ok: false,
      message: `${msg}（可尝试切换网络或点击下方备用通道）`,
    };
  } finally {
    if (listener) {
      await listener.remove().catch(() => {});
    }
  }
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
    return { ok: false, message: msg };
  }
}
