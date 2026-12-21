import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type {
  AppSettings,
  BackupPayload,
  DailySummary,
  FocusSession,
  ProofImageRecord,
  Subject,
} from '../types/models';
import {
  clearStore,
  getAll,
  getByKey,
  putMany,
  putOne,
  recomputeDailySummaries,
  STORES,
} from '../db/database';
import { blobToDataUrl, dataUrlToBlob } from '../db/imageStore';
import { createDefaultSettings } from '../db/defaults';
import { buildSessionsCsv, calculateFocusScore, getLocalDateKey } from './dateAndStats';

/** 导出备份时剥离敏感凭证（共学 Token 与专注锁机密码），避免备份文件明文泄露 */
export function sanitizeSettingsForBackup(settings: AppSettings): AppSettings {
  return {
    ...settings,
    multiplayerToken: '',
    focusLockPin: '',
  };
}

/** 合并导入设置时保留本机已有的敏感凭证与设备级联机状态，避免被脱敏备份抹除或篡改 */
export function mergeImportedSettings(
  existing: AppSettings | undefined,
  incoming: Partial<AppSettings>,
  defaults: AppSettings = createDefaultSettings(),
): AppSettings {
  const merged: AppSettings = { ...defaults, ...(existing ?? {}), ...incoming, id: 'singleton' };
  if (existing) {
    if (!incoming.multiplayerToken && existing.multiplayerToken) {
      merged.multiplayerToken = existing.multiplayerToken;
    }
    if (!incoming.focusLockPin && existing.focusLockPin) {
      merged.focusLockPin = existing.focusLockPin;
    }
    if (!incoming.multiplayerServerUrl && existing.multiplayerServerUrl) {
      merged.multiplayerServerUrl = existing.multiplayerServerUrl;
    }
    if (!incoming.multiplayerRoomCode && existing.multiplayerRoomCode) {
      merged.multiplayerRoomCode = existing.multiplayerRoomCode;
    }
    if (existing.multiplayerEnabled && incoming.multiplayerEnabled === undefined) {
      merged.multiplayerEnabled = existing.multiplayerEnabled;
    }
    // 合并模式不通过脱敏备份意外关闭当前已开启的多人模式
    if (existing.multiplayerEnabled && !incoming.multiplayerToken) {
      merged.multiplayerEnabled = true;
    }
  }
  return merged;
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function saveOrShareTextFile(
  content: string,
  filename: string,
  mimeType: string,
  shareTitle: string,
): Promise<'downloaded' | 'shared'> {
  if (!Capacitor.isNativePlatform()) {
    triggerBrowserDownload(new Blob([content], { type: mimeType }), filename);
    return 'downloaded';
  }
  const writeRes = await Filesystem.writeFile({
    path: filename,
    data: content,
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
    recursive: true,
  });
  await Share.share({
    title: shareTitle,
    text: shareTitle,
    url: writeRes.uri,
    dialogTitle: shareTitle,
  });
  return 'shared';
}

export async function saveOrShareBlobFile(
  blob: Blob,
  filename: string,
  shareTitle: string,
): Promise<'downloaded' | 'shared'> {
  if (!Capacitor.isNativePlatform()) {
    triggerBrowserDownload(blob, filename);
    return 'downloaded';
  }
  const base64 = await blobToBase64(blob);
  const writeRes = await Filesystem.writeFile({
    path: filename,
    data: base64,
    directory: Directory.Cache,
    recursive: true,
  });
  await Share.share({
    title: shareTitle,
    text: shareTitle,
    url: writeRes.uri,
    dialogTitle: shareTitle,
  });
  return 'shared';
}

export async function exportBackupJson(includeImages: boolean): Promise<{
  filename: string;
  mode: 'downloaded' | 'shared';
  imageCount: number;
}> {
  const [subjects, tasks, sessions, countdowns, templates, dailySummaries, settingsRaw] =
    await Promise.all([
      getAll(STORES.subjects),
      getAll(STORES.tasks),
      getAll(STORES.sessions),
      getAll(STORES.countdowns),
      getAll(STORES.templates),
      getAll<DailySummary>(STORES.dailySummaries),
      getByKey(STORES.settings, 'singleton'),
    ]);

  let imagesPayload: NonNullable<BackupPayload['data']['images']> | undefined;
  if (includeImages) {
    const imgs = await getAll<ProofImageRecord>(STORES.proofImages);
    imagesPayload = [];
    for (const img of imgs) {
      const dataUrl = await blobToDataUrl(img.blob);
      imagesPayload.push({
        id: img.id,
        mimeType: img.mimeType,
        width: img.width,
        height: img.height,
        createdAt: img.createdAt,
        dataUrl,
      });
    }
  }

  const rawSettings = (settingsRaw as BackupPayload['data']['settings']) ?? createDefaultSettings();
  const payload: BackupPayload = {
    app: 'qingxueban',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    data: {
      subjects: subjects as BackupPayload['data']['subjects'],
      tasks: tasks as BackupPayload['data']['tasks'],
      sessions: sessions as BackupPayload['data']['sessions'],
      countdowns: countdowns as BackupPayload['data']['countdowns'],
      templates: templates as BackupPayload['data']['templates'],
      dailySummaries,
      settings: sanitizeSettingsForBackup(rawSettings),
      ...(includeImages ? { images: imagesPayload } : {}),
    },
  };

  const filename = `轻学伴备份-${getLocalDateKey()}${includeImages ? '-含图' : ''}.json`;
  const mode = await saveOrShareTextFile(
    JSON.stringify(payload, null, 2),
    filename,
    'application/json;charset=utf-8',
    '导出轻学伴完整备份',
  );
  return { filename, mode, imageCount: imagesPayload?.length ?? 0 };
}

export async function importBackupJson(
  jsonText: string,
  mode: 'merge' | 'overwrite',
): Promise<{
  sessions: number;
  tasks: number;
  subjects: number;
  images: number;
}> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('备份文件不是有效的 JSON 格式');
  }

  const payload = parsed as Partial<BackupPayload>;
  if (!payload || payload.app !== 'qingxueban' || !payload.data) {
    throw new Error('该文件不是轻学伴生成的有效备份');
  }

  const d = payload.data;
  const subjects = Array.isArray(d.subjects) ? d.subjects : [];
  const tasks = Array.isArray(d.tasks) ? d.tasks : [];
  const sessions = Array.isArray(d.sessions) ? d.sessions : [];
  const countdowns = Array.isArray(d.countdowns) ? d.countdowns : [];
  const templates = Array.isArray(d.templates) ? d.templates : [];
  const dailySummaries = Array.isArray(d.dailySummaries) ? d.dailySummaries : [];
  const settings = d.settings ?? createDefaultSettings();
  const images = Array.isArray(d.images) ? d.images : [];

  const existingSettings =
    mode === 'merge' ? await getByKey<AppSettings>(STORES.settings, 'singleton') : undefined;

  if (mode === 'overwrite') {
    await Promise.all([
      clearStore(STORES.subjects),
      clearStore(STORES.tasks),
      clearStore(STORES.sessions),
      clearStore(STORES.countdowns),
      clearStore(STORES.templates),
      clearStore(STORES.dailySummaries),
      clearStore(STORES.settings),
      clearStore(STORES.proofImages),
    ]);
  }

  if (subjects.length > 0) await putMany(STORES.subjects, subjects);
  if (tasks.length > 0) await putMany(STORES.tasks, tasks);
  if (sessions.length > 0) await putMany(STORES.sessions, sessions);
  if (countdowns.length > 0) await putMany(STORES.countdowns, countdowns);
  if (templates.length > 0) await putMany(STORES.templates, templates);
  if (dailySummaries.length > 0) await putMany(STORES.dailySummaries, dailySummaries);
  const nextSettings =
    mode === 'overwrite'
      ? { ...createDefaultSettings(), ...settings, id: 'singleton' as const }
      : mergeImportedSettings(existingSettings, settings);
  await putOne(STORES.settings, nextSettings);

  let restoredImages = 0;
  if (images.length > 0) {
    const records: ProofImageRecord[] = [];
    for (const img of images) {
      if (!img.id || !img.dataUrl) continue;
      const blob = await dataUrlToBlob(img.dataUrl);
      records.push({
        id: img.id,
        blob,
        mimeType: img.mimeType || blob.type || 'image/jpeg',
        sizeBytes: blob.size,
        width: img.width || 0,
        height: img.height || 0,
        createdAt: img.createdAt || Date.now(),
      });
    }
    if (records.length > 0) {
      await putMany(STORES.proofImages, records);
      restoredImages = records.length;
    }
  }

  await recomputeDailySummaries(settings.dailyGoalMin ?? 30, calculateFocusScore);

  return {
    sessions: sessions.length,
    tasks: tasks.length,
    subjects: subjects.length,
    images: restoredImages,
  };
}

export async function exportSessionsCsv(): Promise<{
  filename: string;
  mode: 'downloaded' | 'shared';
  count: number;
}> {
  const [sessions, subjects] = await Promise.all([
    getAll<FocusSession>(STORES.sessions),
    getAll<Subject>(STORES.subjects),
  ]);
  const map = new Map<string, string>();
  for (const s of subjects) map.set(s.id, s.name);

  const csv = buildSessionsCsv(sessions, map);
  const filename = `轻学伴学习记录-${getLocalDateKey()}.csv`;
  const mode = await saveOrShareTextFile(
    csv,
    filename,
    'text/csv;charset=utf-8',
    '导出轻学伴 CSV 学习记录',
  );
  return { filename, mode, count: sessions.length };
}
