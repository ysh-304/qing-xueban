import { useMemo, useState } from 'react';
import { Share2, Trash2 } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { ModalShell } from '../components/ModalShell';
import { PosterModal } from '../components/PosterModal';
import { ReviewDashboardTab } from '../components/review/ReviewDashboardTab';
import { ReviewTimelineTab } from '../components/review/ReviewTimelineTab';
import { ManualSessionModal } from '../components/review/ManualSessionModal';
import { ProofThumbnail, ReviewAlbumTab } from '../components/review/ReviewAlbumTab';
import { buildSubjectBreakdown } from '../utils/posterGenerator';
import {
  calculateFocusScore,
  formatClockTime,
  formatDurationZh,
  getHeatmapDateKeys,
  getRecentDateKeys,
  shiftDateKey,
} from '../utils/dateAndStats';
import type { FocusSession } from '../types/models';

type ReviewSubTab = 'dashboard' | 'timeline' | 'album';

export function ReviewPage() {
  const {
    todayKey,
    subjects,
    subjectMap,
    tasks,
    sessions,
    dailySummaries,
    settings,
    streakInfo,
    saveSession,
    updateSessionReflection,
    removeSession,
    removeSessionImage,
    useProtectCardForDate,
    toast,
  } = useAppData();

  const [subTab, setSubTab] = useState<ReviewSubTab>('dashboard');
  const [range, setRange] = useState<'today' | 'week' | 'month'>('week');
  const [timelineDate, setTimelineDate] = useState<string>(todayKey);
  const [albumSubject, setAlbumSubject] = useState<string>('all');
  const [posterOpen, setPosterOpen] = useState(false);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [detailSession, setDetailSession] = useState<FocusSession | null>(null);
  const [editingReflection, setEditingReflection] = useState('');

  const summaryMap = useMemo(() => {
    const map = new Map<string, (typeof dailySummaries)[number]>();
    for (const d of dailySummaries) map.set(d.dateKey, d);
    return map;
  }, [dailySummaries]);

  const rangeKeys = useMemo(() => {
    if (range === 'today') return [todayKey];
    if (range === 'week') return getRecentDateKeys(7, todayKey);
    return getRecentDateKeys(30, todayKey);
  }, [range, todayKey]);

  const rangeSessions = useMemo(() => {
    const set = new Set(rangeKeys);
    return sessions.filter((s) => s.status === 'completed' && set.has(s.dateKey));
  }, [sessions, rangeKeys]);

  const rangeTotalSec = useMemo(
    () => rangeSessions.reduce((acc, s) => acc + s.effectiveDurationSec, 0),
    [rangeSessions],
  );
  const rangeDistractionSec = useMemo(
    () => rangeSessions.reduce((acc, s) => acc + s.distractionTotalSec, 0),
    [rangeSessions],
  );
  const rangePurity =
    rangeTotalSec > 0
      ? Math.round((rangeTotalSec / Math.max(1, rangeTotalSec + rangeDistractionSec)) * 100)
      : 100;

  const rangeTasks = useMemo(() => {
    const set = new Set(rangeKeys);
    return tasks.filter((t) => set.has(t.dateKey));
  }, [tasks, rangeKeys]);
  const taskRate =
    rangeTasks.length > 0
      ? Math.round((rangeTasks.filter((t) => t.completed).length / rangeTasks.length) * 100)
      : 0;

  const todayScore = useMemo(() => {
    const daySes = sessions.filter((s) => s.status === 'completed' && s.dateKey === todayKey);
    const dayTsk = tasks.filter((t) => t.dateKey === todayKey);
    return calculateFocusScore({
      effectiveSec: daySes.reduce((a, b) => a + b.effectiveDurationSec, 0),
      distractionTotalSec: daySes.reduce((a, b) => a + b.distractionTotalSec, 0),
      distractionCount: daySes.reduce((a, b) => a + b.distractionCount, 0),
      dailyGoalMin: settings.dailyGoalMin,
      completedTasks: dayTsk.filter((t) => t.completed).length,
      totalTasks: dayTsk.length,
    });
  }, [sessions, tasks, todayKey, settings.dailyGoalMin]);

  const barData = useMemo(() => {
    const keys = range === 'month' ? getRecentDateKeys(14, todayKey) : getRecentDateKeys(7, todayKey);
    return keys.map((k) => {
      const sec = sessions
        .filter((s) => s.status === 'completed' && s.dateKey === k)
        .reduce((acc, s) => acc + s.effectiveDurationSec, 0);
      return { dateKey: k, minutes: Math.round(sec / 60), protected: Boolean(summaryMap.get(k)?.protectedByCard) };
    });
  }, [range, todayKey, sessions, summaryMap]);
  const maxBarMin = Math.max(settings.dailyGoalMin || 30, ...barData.map((b) => b.minutes));

  const subjectBreakdown = useMemo(
    () => buildSubjectBreakdown(rangeSessions, subjects),
    [rangeSessions, subjects],
  );
  const breakdownTotal = Math.max(1, subjectBreakdown.reduce((acc, b) => acc + b.seconds, 0));
  const donutSegments = useMemo(() => {
    const c = 2 * Math.PI * 56;
    let offset = 0;
    return subjectBreakdown.map((item) => {
      const len = (item.seconds / breakdownTotal) * c;
      const seg = { ...item, len, offset, c };
      offset += len;
      return seg;
    });
  }, [subjectBreakdown, breakdownTotal]);

  const heatmapKeys = useMemo(() => getHeatmapDateKeys(12, todayKey), [todayKey]);

  const timelineSessions = useMemo(
    () =>
      sessions
        .filter((s) => s.dateKey === timelineDate)
        .slice()
        .sort((a, b) => b.startedAt - a.startedAt),
    [sessions, timelineDate],
  );

  const albumSessions = useMemo(
    () =>
      sessions.filter(
        (s) => s.proofImageId && (albumSubject === 'all' || s.subjectId === albumSubject),
      ),
    [sessions, albumSubject],
  );

  const openDetail = (s: FocusSession) => {
    setDetailSession(s);
    setEditingReflection(s.reflection ?? '');
  };

  return (
    <div className="space-y-4 pb-6 animate-fade-in">
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex rounded-2xl bg-slate-200/70 p-1 dark:bg-slate-800/80">
          {([
            ['dashboard', '看板'],
            ['timeline', '时间轴'],
            ['album', '留痕相册'],
          ] as Array<[ReviewSubTab, string]>).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setSubTab(k)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                subTab === k
                  ? 'bg-white text-blue-800 shadow-sm dark:bg-slate-900 dark:text-sky-300'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setPosterOpen(true)}
          className="flex items-center gap-1.5 rounded-xl bg-blue-700 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-800"
        >
          <Share2 className="h-3.5 w-3.5" />
          打卡海报
        </button>
      </div>

      {subTab === 'dashboard' && (
        <ReviewDashboardTab
          range={range}
          rangeTotalSec={rangeTotalSec}
          rangeSessionsCount={rangeSessions.length}
          rangePurity={rangePurity}
          taskRate={taskRate}
          todayScore={todayScore}
          streakInfo={streakInfo}
          protectCardsRemaining={settings.protectCardsRemaining}
          dailyGoalMin={settings.dailyGoalMin}
          barData={barData}
          maxBarMin={maxBarMin}
          subjectBreakdown={subjectBreakdown}
          breakdownTotal={breakdownTotal}
          donutSegments={donutSegments}
          heatmapKeys={heatmapKeys}
          summaryMap={summaryMap}
          onChangeRange={setRange}
          onSelectDateForTimeline={(dateKey) => {
            setTimelineDate(dateKey);
            setSubTab('timeline');
          }}
          onUseProtectCard={(dateKey) => void useProtectCardForDate(dateKey)}
        />
      )}

      {subTab === 'timeline' && (
        <ReviewTimelineTab
          todayKey={todayKey}
          timelineDate={timelineDate}
          isProtectedDay={Boolean(summaryMap.get(timelineDate)?.protectedByCard)}
          timelineSessions={timelineSessions}
          subjectMap={subjectMap}
          onShiftDate={(delta) =>
            setTimelineDate((d) => {
              if (delta > 0 && d >= todayKey) return d;
              return shiftDateKey(d, delta);
            })
          }
          onOpenDetail={openDetail}
          onOpenManualModal={() => setManualModalOpen(true)}
        />
      )}

      {subTab === 'album' && (
        <ReviewAlbumTab
          subjects={subjects}
          subjectMap={subjectMap}
          albumSubject={albumSubject}
          albumSessions={albumSessions}
          onChangeSubject={setAlbumSubject}
          onOpenDetail={openDetail}
        />
      )}

      <ModalShell open={Boolean(detailSession)} onClose={() => setDetailSession(null)} title="专注记录详情">
        {detailSession && (
          <div className="space-y-4">
            {detailSession.proofImageId && (
              <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700">
                <ProofThumbnail
                  imageId={detailSession.proofImageId}
                  alt={detailSession.taskTitleSnapshot}
                  className="max-h-64 w-full"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!detailSession.proofImageId) return;
                    await removeSessionImage(detailSession.id, detailSession.proofImageId);
                    setDetailSession({ ...detailSession, proofImageId: undefined });
                  }}
                  className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-slate-900/75 px-2.5 py-1 text-xs text-white"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  仅删图片
                </button>
              </div>
            )}

            <div className="rounded-2xl bg-slate-50 p-3.5 text-xs text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {detailSession.taskTitleSnapshot}
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                <span>日期：{detailSession.dateKey}</span>
                <span>时长：{formatDurationZh(detailSession.effectiveDurationSec)}</span>
                <span>时段：{formatClockTime(detailSession.startedAt)} - {formatClockTime(detailSession.endedAt)}</span>
                <span>分心：{detailSession.distractionCount} 次（{detailSession.distractionTotalSec}s）</span>
              </div>
              {detailSession.abandonReason && (
                <div className="mt-1.5 text-orange-600 dark:text-orange-400">
                  放弃原因：{detailSession.abandonReason}
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                学习心得
              </label>
              <textarea
                rows={3}
                value={editingReflection}
                onChange={(e) => setEditingReflection(e.target.value)}
                placeholder="补写一句当时的小收获…"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={async () => {
                  await removeSession(detailSession.id);
                  setDetailSession(null);
                }}
                className="rounded-2xl border border-red-200 px-4 py-2.5 text-sm font-medium text-red-600 dark:border-red-900/60"
              >
                删除记录
              </button>
              <button
                type="button"
                onClick={async () => {
                  await updateSessionReflection(detailSession.id, editingReflection);
                  setDetailSession(null);
                }}
                className="flex-1 rounded-2xl bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
              >
                保存心得
              </button>
            </div>
          </div>
        )}
      </ModalShell>

      <PosterModal open={posterOpen} onClose={() => setPosterOpen(false)} />

      <ManualSessionModal
        open={manualModalOpen}
        defaultDateKey={timelineDate}
        todayKey={todayKey}
        onClose={() => setManualModalOpen(false)}
        onSave={saveSession}
        onToast={toast}
      />
    </div>
  );
}
