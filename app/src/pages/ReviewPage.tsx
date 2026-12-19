import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Flame,
  Image as ImageIcon,
  Share2,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { ModalShell } from '../components/ModalShell';
import { PosterModal } from '../components/PosterModal';
import { getProofImage } from '../db/imageStore';
import { buildSubjectBreakdown } from '../utils/posterGenerator';
import {
  calculateFocusScore,
  formatClockTime,
  formatDateLabel,
  formatDurationZh,
  formatShortDate,
  getHeatmapDateKeys,
  getLocalDateKey,
  getModeLabel,
  getRecentDateKeys,
  shiftDateKey,
} from '../utils/dateAndStats';
import type { FocusSession } from '../types/models';

type ReviewSubTab = 'dashboard' | 'timeline' | 'album';

function ProofThumbnail({
  imageId,
  alt,
  className,
}: {
  imageId: string;
  alt: string;
  className?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let objUrl: string | null = null;
    void getProofImage(imageId).then((rec) => {
      if (!alive || !rec) return;
      objUrl = URL.createObjectURL(rec.blob);
      setUrl(objUrl);
    });
    return () => {
      alive = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [imageId]);

  if (!url) {
    return (
      <div className={`flex items-center justify-center bg-slate-100 text-slate-400 dark:bg-slate-800 ${className ?? ''}`}>
        <ImageIcon className="h-4 w-4" />
      </div>
    );
  }
  return <img src={url} alt={alt} className={`object-cover ${className ?? ''}`} />;
}

export function ReviewPage() {
  const {
    subjects,
    subjectMap,
    tasks,
    sessions,
    dailySummaries,
    settings,
    streakInfo,
    updateSessionReflection,
    removeSession,
    removeSessionImage,
    useProtectCardForDate,
  } = useAppData();

  const todayKey = getLocalDateKey();
  const [subTab, setSubTab] = useState<ReviewSubTab>('dashboard');
  const [range, setRange] = useState<'today' | 'week' | 'month'>('week');
  const [timelineDate, setTimelineDate] = useState<string>(todayKey);
  const [albumSubject, setAlbumSubject] = useState<string>('all');
  const [posterOpen, setPosterOpen] = useState(false);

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
  const rangePurity = rangeTotalSec > 0
    ? Math.round((rangeTotalSec / Math.max(1, rangeTotalSec + rangeDistractionSec)) * 100)
    : 100;

  const rangeTasks = useMemo(() => {
    const set = new Set(rangeKeys);
    return tasks.filter((t) => set.has(t.dateKey));
  }, [tasks, rangeKeys]);
  const taskRate = rangeTasks.length > 0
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
    const r = 56;
    const c = 2 * Math.PI * r;
    let offset = 0;
    return subjectBreakdown.map((item) => {
      const frac = item.seconds / breakdownTotal;
      const len = frac * c;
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
      {/* 顶部子页切换 + 海报按钮 */}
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

      {/* 子页 1：数据看板 */}
      {subTab === 'dashboard' && (
        <div className="space-y-4">
          {/* 时间范围 */}
          <div className="flex gap-1.5">
            {([
              ['today', '今日'],
              ['week', '近 7 天'],
              ['month', '近 30 天'],
            ] as Array<['today' | 'week' | 'month', string]>).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setRange(k)}
                className={`rounded-full px-3.5 py-1 text-xs font-medium transition ${
                  range === k
                    ? 'bg-slate-900 text-white dark:bg-sky-500 dark:text-slate-950'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* 核心四联摘要 */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs text-slate-500 dark:text-slate-400">累计有效专注</div>
              <div className="mt-1 tabular-nums text-xl font-extrabold text-slate-900 dark:text-slate-50">
                {formatDurationZh(rangeTotalSec)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">共完成 {rangeSessions.length} 场</div>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs text-slate-500 dark:text-slate-400">纯净度 / 完成率</div>
              <div className="mt-1 tabular-nums text-xl font-extrabold text-cyan-700 dark:text-cyan-400">
                {rangePurity}%
                <span className="ml-1.5 text-xs font-medium text-slate-400">待办 {taskRate}%</span>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                平均单场 {rangeSessions.length > 0 ? Math.round(rangeTotalSec / rangeSessions.length / 60) : 0} 分钟
              </div>
            </div>
          </div>

          {/* 今日自律分 + 火苗保护卡 */}
          <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  今日自律分（V2 靠谱值基础）
                </div>
                <div className="mt-0.5 flex items-baseline gap-1">
                  <span className="tabular-nums text-3xl font-extrabold text-blue-800 dark:text-sky-300">
                    {todayScore.total}
                  </span>
                  <span className="text-xs text-slate-400">/ 100</span>
                </div>
              </div>
              <div className="flex flex-col items-end gap-1">
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                  <Flame className="h-3.5 w-3.5" />
                  连续 {streakInfo.currentStreak} 天（最长 {streakInfo.longestStreak}）
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] text-violet-700 dark:text-violet-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  本月保护卡余 {settings.protectCardsRemaining}/2 张
                </span>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              {[
                { label: '时长分', value: todayScore.goalPart, max: 45, color: '#2563EB' },
                { label: '纯净分', value: todayScore.purityPart, max: 35, color: '#0891B2' },
                { label: '任务分', value: todayScore.taskPart, max: 20, color: '#059669' },
              ].map((p) => (
                <div key={p.label} className="rounded-xl bg-slate-50 p-2.5 dark:bg-slate-800/70">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-500 dark:text-slate-400">{p.label}</span>
                    <span className="tabular-nums font-bold text-slate-700 dark:text-slate-200">
                      {p.value}/{p.max}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.round((p.value / p.max) * 100)}%`,
                        backgroundColor: p.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {streakInfo.canProtectYesterday && settings.protectCardsRemaining > 0 && (
              <button
                type="button"
                onClick={() => void useProtectCardForDate(streakInfo.yesterdayKey)}
                className="mt-3 w-full rounded-xl bg-violet-600 py-2 text-xs font-semibold text-white hover:bg-violet-700"
              >
                用 1 张保护卡护住昨日 ({streakInfo.yesterdayKey}) 火苗
              </button>
            )}
          </section>

          {/* 每日趋势柱状图 */}
          <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                每日专注趋势（分钟）
              </h3>
              <span className="text-[11px] text-slate-400">点击柱体看当日明细</span>
            </div>
            <div className="flex h-36 items-end justify-between gap-1.5 px-1">
              {barData.map((b) => {
                const hPct = Math.round((b.minutes / Math.max(1, maxBarMin)) * 100);
                const met = b.minutes >= settings.dailyGoalMin;
                return (
                  <button
                    key={b.dateKey}
                    type="button"
                    onClick={() => {
                      setTimelineDate(b.dateKey);
                      setSubTab('timeline');
                    }}
                    className="group flex h-full flex-1 flex-col items-center justify-end gap-1"
                  >
                    <span className="tabular-nums text-[10px] text-slate-400 group-hover:text-blue-700">
                      {b.minutes > 0 ? b.minutes : ''}
                    </span>
                    <div className="flex w-full flex-1 items-end justify-center">
                      <div
                        className={`w-full max-w-[26px] rounded-t-lg transition-all ${
                          b.protected
                            ? 'bg-violet-500'
                            : met
                              ? 'bg-gradient-to-t from-blue-800 to-cyan-500'
                              : b.minutes > 0
                                ? 'bg-blue-300 dark:bg-blue-800'
                                : 'bg-slate-100 dark:bg-slate-800'
                        }`}
                        style={{ height: `${b.minutes > 0 ? Math.max(8, hPct) : 6}%` }}
                      />
                    </div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                      {formatShortDate(b.dateKey)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 科目投入占比环形图 */}
          <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-100">
              科目投入占比
            </h3>
            {subjectBreakdown.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                当前时间范围暂无已完成专注记录
              </p>
            ) : (
              <div className="flex items-center gap-4">
                <div className="relative h-32 w-32 shrink-0">
                  <svg className="h-full w-full -rotate-90" viewBox="0 0 140 140">
                    <circle
                      cx="70"
                      cy="70"
                      r="56"
                      fill="none"
                      strokeWidth="18"
                      className="stroke-slate-100 dark:stroke-slate-800"
                    />
                    {donutSegments.map((seg) => (
                      <circle
                        key={seg.subject.id}
                        cx="70"
                        cy="70"
                        r="56"
                        fill="none"
                        stroke={seg.subject.color}
                        strokeWidth="18"
                        strokeDasharray={`${seg.len} ${seg.c - seg.len}`}
                        strokeDashoffset={-seg.offset}
                      />
                    ))}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-[10px] text-slate-400">合计</span>
                    <span className="tabular-nums text-xs font-bold text-slate-900 dark:text-slate-100">
                      {formatDurationZh(rangeTotalSec)}
                    </span>
                  </div>
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  {subjectBreakdown.slice(0, 5).map((item) => (
                    <div key={item.subject.id} className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.subject.color }}
                        />
                        <span className="truncate text-slate-700 dark:text-slate-200">
                          {item.subject.name}
                        </span>
                      </div>
                      <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400">
                        {Math.round((item.seconds / breakdownTotal) * 100)}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* 近 12 周热力图 */}
          <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                近 12 周学习热力图
              </h3>
              <div className="flex items-center gap-1 text-[10px] text-slate-400">
                <span>少</span>
                <span className="h-2.5 w-2.5 rounded-sm bg-slate-100 dark:bg-slate-800" />
                <span className="h-2.5 w-2.5 rounded-sm bg-cyan-200 dark:bg-cyan-900" />
                <span className="h-2.5 w-2.5 rounded-sm bg-blue-500" />
                <span className="h-2.5 w-2.5 rounded-sm bg-blue-800 dark:bg-sky-400" />
                <span>多</span>
                <span className="ml-1 h-2.5 w-2.5 rounded-sm bg-violet-500" title="保护日" />
              </div>
            </div>
            <div className="grid grid-flow-col grid-rows-7 gap-1 overflow-x-auto pb-1">
              {heatmapKeys.map((k) => {
                const s = summaryMap.get(k);
                const mins = Math.round((s?.totalEffectiveSec ?? 0) / 60);
                let cls = 'bg-slate-100 dark:bg-slate-800';
                if (s?.protectedByCard) cls = 'bg-violet-500';
                else if (mins >= 120) cls = 'bg-blue-800 dark:bg-sky-400';
                else if (mins >= 60) cls = 'bg-blue-500';
                else if (mins >= 25) cls = 'bg-cyan-300 dark:bg-cyan-800';
                else if (mins > 0) cls = 'bg-cyan-100 dark:bg-cyan-950';
                return (
                  <button
                    key={k}
                    type="button"
                    title={`${k}：${mins} 分钟${s?.protectedByCard ? '（保护日）' : ''}`}
                    onClick={() => {
                      setTimelineDate(k);
                      setSubTab('timeline');
                    }}
                    className={`h-3.5 w-3.5 rounded-[4px] transition hover:scale-110 ${cls}`}
                  />
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* 子页 2：今日/历史时间轴 */}
      {subTab === 'timeline' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setTimelineDate((d) => shiftDateKey(d, -1))}
              className="rounded-xl p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="h-4.5 w-4.5" />
            </button>
            <div className="text-center">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {formatDateLabel(timelineDate)}
              </div>
              {summaryMap.get(timelineDate)?.protectedByCard && (
                <span className="text-[11px] font-medium text-violet-600 dark:text-violet-400">
                  已使用保护卡护住火苗
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setTimelineDate((d) => (d < todayKey ? shiftDateKey(d, 1) : d))}
              disabled={timelineDate >= todayKey}
              className="rounded-xl p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ChevronRight className="h-4.5 w-4.5" />
            </button>
          </div>

          {timelineSessions.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-slate-300 bg-white/70 p-8 text-center text-xs text-slate-400 dark:border-slate-700 dark:bg-slate-900/50">
              这一天还没有专注记录
            </div>
          ) : (
            <div className="space-y-2.5">
              {timelineSessions.map((ses) => {
                const sub = subjectMap.get(ses.subjectId);
                return (
                  <button
                    key={ses.id}
                    type="button"
                    onClick={() => openDetail(ses)}
                    className="flex w-full items-start gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 text-left shadow-sm transition hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="w-12 shrink-0 text-right tabular-nums text-[11px] text-slate-400">
                      <div className="font-semibold text-slate-600 dark:text-slate-300">
                        {formatClockTime(ses.startedAt)}
                      </div>
                      <div>{formatClockTime(ses.endedAt)}</div>
                    </div>
                    <div
                      className="mt-1 h-10 w-1 shrink-0 rounded-full"
                      style={{ backgroundColor: ses.status === 'abandoned' ? '#94A3B8' : sub?.color ?? '#2563EB' }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                          {ses.taskTitleSnapshot}
                        </span>
                        {ses.status === 'abandoned' && (
                          <span className="shrink-0 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                            已放弃
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{sub?.name ?? '其他'}</span>
                        <span>· {getModeLabel(ses.mode)}</span>
                        <span className="tabular-nums font-medium text-blue-700 dark:text-sky-400">
                          {formatDurationZh(ses.effectiveDurationSec)}
                        </span>
                        <span>· 分心 {ses.distractionCount} 次</span>
                      </div>
                      {ses.reflection && (
                        <p className="mt-1.5 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">
                          “{ses.reflection}”
                        </p>
                      )}
                    </div>
                    {ses.proofImageId && (
                      <ProofThumbnail
                        imageId={ses.proofImageId}
                        alt={ses.taskTitleSnapshot}
                        className="h-14 w-14 shrink-0 rounded-xl"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 子页 3：努力留痕相册 */}
      {subTab === 'album' && (
        <div className="space-y-3">
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setAlbumSubject('all')}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${
                albumSubject === 'all'
                  ? 'bg-slate-900 text-white dark:bg-sky-500 dark:text-slate-950'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700'
              }`}
            >
              全部
            </button>
            {subjects.map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setAlbumSubject(sub.id)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${
                  albumSubject === sub.id
                    ? 'text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700'
                }`}
                style={albumSubject === sub.id ? { backgroundColor: sub.color } : undefined}
              >
                {sub.name}
              </button>
            ))}
          </div>

          {albumSessions.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-slate-300 bg-white/70 p-8 text-center text-xs text-slate-400 dark:border-slate-700 dark:bg-slate-900/50">
              还没有带图留痕记录。每次专注结束拍一张桌面或笔记，这里会变成你的备考轨迹相册
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {albumSessions.map((ses) => {
                const sub = subjectMap.get(ses.subjectId);
                return (
                  <button
                    key={ses.id}
                    type="button"
                    onClick={() => openDetail(ses)}
                    className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white text-left shadow-sm dark:border-slate-800 dark:bg-slate-900"
                  >
                    {ses.proofImageId && (
                      <ProofThumbnail
                        imageId={ses.proofImageId}
                        alt={ses.taskTitleSnapshot}
                        className="aspect-[4/3] w-full"
                      />
                    )}
                    <div className="p-2.5">
                      <div className="flex items-center justify-between gap-1 text-[10px] text-slate-400">
                        <span>{ses.dateKey}</span>
                        <span style={{ color: sub?.color }}>{sub?.name ?? '其他'}</span>
                      </div>
                      <div className="mt-0.5 truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {ses.taskTitleSnapshot}
                      </div>
                      {ses.reflection && (
                        <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {ses.reflection}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 记录详情与补写心得弹窗 */}
      <ModalShell
        open={Boolean(detailSession)}
        onClose={() => setDetailSession(null)}
        title="专注记录详情"
      >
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
    </div>
  );
}
