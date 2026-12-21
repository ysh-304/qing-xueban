import type {
  AppSettings,
  DailySummary,
  ExamCountdown,
  FocusSession,
  PlanTemplate,
  ProofImageRecord,
  StorageStats,
  StudyTask,
  Subject,
} from '../types/models';
import {
  createBuiltinTemplates,
  createDefaultCountdowns,
  createDefaultSettings,
  createDefaultSubjects,
  getLocalMonthKey,
} from './defaults';

const DB_NAME = 'qingxueban_db';
const DB_VERSION = 1;

export const STORES = {
  subjects: 'subjects',
  tasks: 'tasks',
  sessions: 'sessions',
  countdowns: 'countdowns',
  templates: 'templates',
  dailySummaries: 'daily_summaries',
  settings: 'settings',
  proofImages: 'proof_images',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;
let recomputeChain: Promise<unknown> = Promise.resolve();

export function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.subjects)) {
        db.createObjectStore(STORES.subjects, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.tasks)) {
        const s = db.createObjectStore(STORES.tasks, { keyPath: 'id' });
        s.createIndex('dateKey', 'dateKey', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.sessions)) {
        const s = db.createObjectStore(STORES.sessions, { keyPath: 'id' });
        s.createIndex('dateKey', 'dateKey', { unique: false });
        s.createIndex('subjectId', 'subjectId', { unique: false });
        s.createIndex('startedAt', 'startedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.countdowns)) {
        db.createObjectStore(STORES.countdowns, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.templates)) {
        db.createObjectStore(STORES.templates, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.dailySummaries)) {
        db.createObjectStore(STORES.dailySummaries, { keyPath: 'dateKey' });
      }
      if (!db.objectStoreNames.contains(STORES.settings)) {
        db.createObjectStore(STORES.settings, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.proofImages)) {
        const s = db.createObjectStore(STORES.proofImages, { keyPath: 'id' });
        s.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    req.onblocked = () => {
      dbPromise = null;
      reject(new Error('数据库升级被其他页面阻塞，请关闭多余窗口后重试'));
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => {
        dbPromise = null;
      };
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function getAll<T>(storeName: string): Promise<T[]> {
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readonly');
  const res = await reqToPromise(tx.objectStore(storeName).getAll());
  return res as T[];
}

export async function getByKey<T>(storeName: string, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readonly');
  const res = await reqToPromise(tx.objectStore(storeName).get(key));
  return res as T | undefined;
}

export async function putOne<T>(storeName: string, value: T): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).put(value);
  await txDone(tx);
}

export async function putMany<T>(storeName: string, values: T[]): Promise<void> {
  if (values.length === 0) return;
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  const store = tx.objectStore(storeName);
  for (const v of values) store.put(v);
  await txDone(tx);
}

export async function deleteOne(storeName: string, key: IDBValidKey): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).delete(key);
  await txDone(tx);
}

export async function clearStore(storeName: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).clear();
  await txDone(tx);
}

export async function initDatabase(): Promise<void> {
  const [existingSubjects, existingTemplates, existingSettings, existingCountdowns] =
    await Promise.all([
      getAll<Subject>(STORES.subjects),
      getAll<PlanTemplate>(STORES.templates),
      getByKey<AppSettings>(STORES.settings, 'singleton'),
      getAll<ExamCountdown>(STORES.countdowns),
    ]);

  const now = Date.now();
  if (existingSubjects.length === 0) {
    await putMany(STORES.subjects, createDefaultSubjects(now));
  } else if (!existingSubjects.some((s) => s.id === 'other')) {
    await putOne<Subject>(STORES.subjects, {
      id: 'other',
      name: '不分类',
      color: '#64748B',
      icon: 'Layers',
      sortOrder: 99,
      isDefault: true,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    });
  }

  if (existingTemplates.length === 0) {
    await putMany(STORES.templates, createBuiltinTemplates(now));
  }

  if (!existingSettings) {
    await putOne(STORES.settings, createDefaultSettings());
    if (existingCountdowns.length === 0) {
      await putMany(STORES.countdowns, createDefaultCountdowns(now));
    }
  } else {
    const monthKey = getLocalMonthKey();
    if (existingSettings.protectCardMonthKey !== monthKey) {
      await putOne<AppSettings>(STORES.settings, {
        ...existingSettings,
        protectCardMonthKey: monthKey,
        protectCardsRemaining: 2,
      });
    }
  }
}

export async function loadAllData(): Promise<{
  subjects: Subject[];
  tasks: StudyTask[];
  sessions: FocusSession[];
  countdowns: ExamCountdown[];
  templates: PlanTemplate[];
  dailySummaries: DailySummary[];
  settings: AppSettings;
}> {
  const [subjects, tasks, sessions, countdowns, templates, dailySummaries, settingsRaw] =
    await Promise.all([
      getAll<Subject>(STORES.subjects),
      getAll<StudyTask>(STORES.tasks),
      getAll<FocusSession>(STORES.sessions),
      getAll<ExamCountdown>(STORES.countdowns),
      getAll<PlanTemplate>(STORES.templates),
      getAll<DailySummary>(STORES.dailySummaries),
      getByKey<AppSettings>(STORES.settings, 'singleton'),
    ]);

  subjects.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt);
  tasks.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt);
  sessions.sort((a, b) => b.startedAt - a.startedAt);
  countdowns.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.targetDate.localeCompare(b.targetDate));
  templates.sort((a, b) => Number(b.isBuiltin) - Number(a.isBuiltin) || b.updatedAt - a.updatedAt);

  return {
    subjects,
    tasks,
    sessions,
    countdowns,
    templates,
    dailySummaries,
    settings: settingsRaw
      ? { ...createDefaultSettings(), ...settingsRaw, id: 'singleton' }
      : createDefaultSettings(),
  };
}

/** 安全删除科目：在单一读写事务内将已有任务/记录/模板条目归入“不分类” */
export async function deleteSubjectSafely(subjectId: string): Promise<void> {
  if (subjectId === 'other') return;
  const now = Date.now();
  const db = await openDatabase();
  const tx = db.transaction(
    [STORES.subjects, STORES.tasks, STORES.sessions, STORES.templates],
    'readwrite',
  );
  const taskStore = tx.objectStore(STORES.tasks);
  const sessionStore = tx.objectStore(STORES.sessions);
  const tplStore = tx.objectStore(STORES.templates);
  const [tasks, sessions, templates] = await Promise.all([
    reqToPromise(taskStore.getAll()) as Promise<StudyTask[]>,
    reqToPromise(sessionStore.getAll()) as Promise<FocusSession[]>,
    reqToPromise(tplStore.getAll()) as Promise<PlanTemplate[]>,
  ]);

  tx.objectStore(STORES.subjects).delete(subjectId);
  for (const t of tasks) {
    if (t.subjectId === subjectId) {
      taskStore.put({ ...t, subjectId: 'other', updatedAt: now });
    }
  }
  for (const s of sessions) {
    if (s.subjectId === subjectId) {
      sessionStore.put({ ...s, subjectId: 'other', updatedAt: now });
    }
  }
  for (const tpl of templates) {
    if (tpl.items.some((i) => i.subjectId === subjectId)) {
      tplStore.put({
        ...tpl,
        items: tpl.items.map((i) => (i.subjectId === subjectId ? { ...i, subjectId: 'other' } : i)),
        updatedAt: now,
      });
    }
  }
  await txDone(tx);
}

/** 估算本地数据与图片各自占用的存储空间 */
export async function getStorageStats(): Promise<StorageStats> {
  const [subjects, tasks, sessions, countdowns, templates, summaries, images] = await Promise.all([
    getAll<Subject>(STORES.subjects),
    getAll<StudyTask>(STORES.tasks),
    getAll<FocusSession>(STORES.sessions),
    getAll<ExamCountdown>(STORES.countdowns),
    getAll<PlanTemplate>(STORES.templates),
    getAll<DailySummary>(STORES.dailySummaries),
    getAll<ProofImageRecord>(STORES.proofImages),
  ]);

  const encoder = new TextEncoder();
  const jsonText = JSON.stringify({
    subjects,
    tasks,
    sessions,
    countdowns,
    templates,
    summaries,
  });
  const imageBytes = images.reduce((acc, img) => acc + (img.sizeBytes || img.blob?.size || 0), 0);

  return {
    dataBytesEstimate: encoder.encode(jsonText).length,
    imageBytes,
    imageCount: images.length,
    sessionCount: sessions.length,
    taskCount: tasks.length,
  };
}

/** 清理早于 N 天的留痕图片（单一读写事务原子清理并解除记录引用） */
export async function pruneOldProofImages(olderThanDays: number): Promise<number> {
  const cutoff = Date.now() - olderThanDays * 24 * 60 * 60 * 1000;
  const db = await openDatabase();
  const tx = db.transaction([STORES.proofImages, STORES.sessions], 'readwrite');
  const imgStore = tx.objectStore(STORES.proofImages);
  const sesStore = tx.objectStore(STORES.sessions);
  const [images, sessions] = await Promise.all([
    reqToPromise(imgStore.getAll()) as Promise<ProofImageRecord[]>,
    reqToPromise(sesStore.getAll()) as Promise<FocusSession[]>,
  ]);

  const deleteIds = new Set(images.filter((img) => img.createdAt < cutoff).map((i) => i.id));
  if (deleteIds.size === 0) {
    await txDone(tx);
    return 0;
  }
  const now = Date.now();
  for (const id of deleteIds) imgStore.delete(id);
  for (const s of sessions) {
    if (s.proofImageId && deleteIds.has(s.proofImageId)) {
      sesStore.put({ ...s, proofImageId: undefined, updatedAt: now });
    }
  }
  await txDone(tx);
  return deleteIds.size;
}

/** 单张删除留痕图片并解除记录引用（单一读写事务） */
export async function removeProofImageFromSession(sessionId: string, imageId: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction([STORES.proofImages, STORES.sessions], 'readwrite');
  const sesStore = tx.objectStore(STORES.sessions);
  const session = (await reqToPromise(sesStore.get(sessionId))) as FocusSession | undefined;
  tx.objectStore(STORES.proofImages).delete(imageId);
  if (session) {
    sesStore.put({
      ...session,
      proofImageId: undefined,
      updatedAt: Date.now(),
    });
  }
  await txDone(tx);
}

/** 在单一事务内原子重算 DailySummary（串行排队防并发覆盖保护卡与历史汇总） */
export function recomputeDailySummaries(
  dailyGoalMin: number,
  calculateScoreFn: (args: {
    effectiveSec: number;
    distractionTotalSec: number;
    distractionCount: number;
    dailyGoalMin: number;
    completedTasks: number;
    totalTasks: number;
  }) => { total: number },
): Promise<DailySummary[]> {
  const task = async (): Promise<DailySummary[]> => {
    const db = await openDatabase();
    const tx = db.transaction(
      [STORES.sessions, STORES.tasks, STORES.dailySummaries],
      'readwrite',
    );
    const sesStore = tx.objectStore(STORES.sessions);
    const taskStore = tx.objectStore(STORES.tasks);
    const sumStore = tx.objectStore(STORES.dailySummaries);

    const [sessions, tasks, existingSummaries] = await Promise.all([
      reqToPromise(sesStore.getAll()) as Promise<FocusSession[]>,
      reqToPromise(taskStore.getAll()) as Promise<StudyTask[]>,
      reqToPromise(sumStore.getAll()) as Promise<DailySummary[]>,
    ]);

    const protectedMap = new Map<string, boolean>();
    for (const s of existingSummaries) {
      if (s.protectedByCard) protectedMap.set(s.dateKey, true);
    }

    const allDates = new Set<string>(protectedMap.keys());
    for (const s of sessions) allDates.add(s.dateKey);
    for (const t of tasks) allDates.add(t.dateKey);

    const now = Date.now();
    const results: DailySummary[] = [];

    for (const dateKey of allDates) {
      const daySessions = sessions.filter((s) => s.dateKey === dateKey && s.status === 'completed');
      const dayTasks = tasks.filter((t) => t.dateKey === dateKey);
      const effectiveSec = daySessions.reduce((acc, s) => acc + s.effectiveDurationSec, 0);
      const distractionTotalSec = daySessions.reduce((acc, s) => acc + s.distractionTotalSec, 0);
      const distractionCount = daySessions.reduce((acc, s) => acc + s.distractionCount, 0);
      const completedTasks = dayTasks.filter((t) => t.completed).length;
      const goalMet = effectiveSec >= Math.max(1, dailyGoalMin) * 60;
      const protectedByCard = Boolean(protectedMap.get(dateKey));
      const score = calculateScoreFn({
        effectiveSec,
        distractionTotalSec,
        distractionCount,
        dailyGoalMin,
        completedTasks,
        totalTasks: dayTasks.length,
      });

      results.push({
        dateKey,
        totalEffectiveSec: effectiveSec,
        completedSessions: daySessions.length,
        completedTasks,
        distractionCount,
        focusScore: score.total,
        goalMet,
        protectedByCard,
        updatedAt: now,
        syncStatus: 'local',
      });
    }

    sumStore.clear();
    for (const row of results) {
      sumStore.put(row);
    }
    await txDone(tx);
    return results;
  };

  const next = recomputeChain.then(task, task);
  recomputeChain = next.catch(() => {});
  return next;
}
