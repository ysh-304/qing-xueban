import {
  APP_VERSION,
  GITHUB_OWNER,
  GITHUB_RELEASES_URL,
  GITHUB_REPO,
} from '../constants/version';

export interface RemoteReleaseInfo {
  version: string;
  publishedAt: string;
  notes: string;
  apkUrl: string;
  apkSha256?: string;
  mirrorApkUrl: string;
  candidateUrls: string[];
  releasePageUrl: string;
  hasUpdate: boolean;
}

export interface UpdateCheckTask {
  url: string;
  kind: 'manifest' | 'github';
}

export function normalizeVersion(raw: string): string {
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
    `https://edgeone.gh-proxy.org/${directGithubUrl}`,
    `https://gh-proxy.org/${directGithubUrl}`,
    `https://gh-proxy.com/${directGithubUrl}`,
    `https://hk.gh-proxy.org/${directGithubUrl}`,
    directGithubUrl,
  ];
}

function repoBaseUrl(): string {
  return `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`;
}

export function buildUpdateCheckTasks(isNative: boolean, ts: number): UpdateCheckTask[] {
  const rawUrl = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/main/version.json`;
  const tasks: UpdateCheckTask[] = [
    { url: `https://edgeone.gh-proxy.org/${rawUrl}?t=${ts}`, kind: 'manifest' },
    { url: `https://gh-proxy.org/${rawUrl}?t=${ts}`, kind: 'manifest' },
    {
      url: `https://cdn.jsdelivr.net/gh/${GITHUB_OWNER}/${GITHUB_REPO}@main/version.json?t=${ts}`,
      kind: 'manifest',
    },
    { url: `${rawUrl}?t=${ts}`, kind: 'manifest' },
    { url: `https://v6.gh-proxy.org/${rawUrl}?t=${ts}`, kind: 'manifest' },
    {
      url: `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`,
      kind: 'github',
    },
  ];
  // gh-proxy.com 无 CORS 响应头，仅在原生端通过 ApkUpdater.fetchText 并发请求
  if (isNative) {
    tasks.splice(2, 0, {
      url: `https://gh-proxy.com/${rawUrl}?t=${ts}`,
      kind: 'manifest',
    });
  }
  return tasks;
}

export function parseVersionJsonPayload(json: unknown): RemoteReleaseInfo | null {
  if (!json || typeof json !== 'object') return null;
  const obj = json as {
    version?: unknown;
    publishedAt?: unknown;
    notes?: unknown;
    apkUrl?: unknown;
    apkSha256?: unknown;
    releasePageUrl?: unknown;
  };
  if (typeof obj.version !== 'string' || !obj.version.trim()) return null;

  const remoteVer = normalizeVersion(obj.version);
  const directApk =
    typeof obj.apkUrl === 'string' && obj.apkUrl.trim()
      ? obj.apkUrl.trim()
      : `${repoBaseUrl()}/releases/download/v${remoteVer}/QingXueBan-v${remoteVer}.apk`;
  const apkSha256 =
    typeof obj.apkSha256 === 'string' && /^[a-fA-F0-9]{64}$/.test(obj.apkSha256.trim())
      ? obj.apkSha256.trim().toLowerCase()
      : undefined;
  const apkCandidates = buildApkCandidateUrls(directApk);

  return {
    version: remoteVer,
    publishedAt: typeof obj.publishedAt === 'string' ? obj.publishedAt : '',
    notes: (typeof obj.notes === 'string' && obj.notes.trim()
      ? obj.notes
      : '性能优化与功能更新'
    ).trim(),
    apkUrl: directApk,
    apkSha256,
    mirrorApkUrl: apkCandidates[0],
    candidateUrls: apkCandidates,
    releasePageUrl:
      typeof obj.releasePageUrl === 'string' && obj.releasePageUrl.trim()
        ? obj.releasePageUrl.trim()
        : GITHUB_RELEASES_URL,
    hasUpdate: compareVersions(remoteVer, APP_VERSION) > 0,
  };
}

export function parseGithubReleasePayload(json: unknown): RemoteReleaseInfo | null {
  if (!json || typeof json !== 'object') return null;
  const obj = json as {
    tag_name?: unknown;
    body?: unknown;
    published_at?: unknown;
    html_url?: unknown;
    assets?: Array<{ name?: string; browser_download_url?: string }>;
  };
  if (typeof obj.tag_name !== 'string' || !obj.tag_name.trim()) return null;

  const remoteVer = normalizeVersion(obj.tag_name);
  const apkAsset =
    obj.assets?.find((a) => a.name?.toLowerCase().endsWith('.apk')) ||
    obj.assets?.[0];
  const directApk =
    apkAsset?.browser_download_url ||
    `${repoBaseUrl()}/releases/download/v${remoteVer}/QingXueBan-v${remoteVer}.apk`;
  const candidates = buildApkCandidateUrls(directApk);

  return {
    version: remoteVer,
    publishedAt:
      typeof obj.published_at === 'string' ? obj.published_at.slice(0, 10) : '',
    notes: (typeof obj.body === 'string' && obj.body.trim()
      ? obj.body
      : '性能优化与体验提升'
    ).trim(),
    apkUrl: directApk,
    mirrorApkUrl: candidates[0],
    candidateUrls: candidates,
    releasePageUrl:
      typeof obj.html_url === 'string' && obj.html_url.trim()
        ? obj.html_url.trim()
        : GITHUB_RELEASES_URL,
    hasUpdate: compareVersions(remoteVer, APP_VERSION) > 0,
  };
}

export function sortReleaseInfos(infos: RemoteReleaseInfo[]): RemoteReleaseInfo[] {
  return [...infos].sort((a, b) => {
    const cmp = compareVersions(b.version, a.version);
    if (cmp !== 0) return cmp;
    if (a.publishedAt && !b.publishedAt) return -1;
    if (!a.publishedAt && b.publishedAt) return 1;
    return b.notes.length - a.notes.length;
  });
}

export function createFallbackCurrentReleaseInfo(): RemoteReleaseInfo {
  const directApk = `${repoBaseUrl()}/releases/download/v${APP_VERSION}/QingXueBan-v${APP_VERSION}.apk`;
  const candidates = buildApkCandidateUrls(directApk);
  return {
    version: APP_VERSION,
    publishedAt: '',
    notes:
      '1. 原生免 CORS 并发更新引擎：多高速节点并发取最高版本，秒级推送新版\n2. 支持启动与切回前台 60 秒节流自动检测及底部「我的」红点提示\n3. App 内原生下载校验与直接调起系统覆盖安装，保留转发 QQ 与存到 Download 双备用通道',
    apkUrl: directApk,
    mirrorApkUrl: candidates[0],
    candidateUrls: candidates,
    releasePageUrl: GITHUB_RELEASES_URL,
    hasUpdate: false,
  };
}
