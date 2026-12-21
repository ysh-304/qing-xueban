import { useEffect, useState } from 'react';
import { Download, Image as ImageIcon, Loader2 } from 'lucide-react';
import { ModalShell } from './ModalShell';
import { useAppData } from '../context/AppDataContext';
import { getProofImage } from '../db/imageStore';
import { buildSubjectBreakdown, generateReviewPoster } from '../utils/posterGenerator';
import { saveOrShareBlobFile } from '../utils/exportImport';
import {
  calculateFocusScore,
  formatDateLabel,
  formatShortDate,
  getLocalDateKey,
  getRecentDateKeys,
} from '../utils/dateAndStats';

interface PosterModalProps {
  open: boolean;
  onClose: () => void;
}

export function PosterModal({ open, onClose }: PosterModalProps) {
  const { sessions, tasks, subjects, countdowns, streakInfo, settings, toast } = useAppData();
  const [scope, setScope] = useState<'today' | 'week'>('today');
  const [includePhoto, setIncludePhoto] = useState(true);
  const [posterBlob, setPosterBlob] = useState<Blob | null>(null);
  const [posterUrl, setPosterUrl] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    (async () => {
      setGenerating(true);
      try {
        const todayKey = getLocalDateKey();
        const validKeys = new Set(scope === 'today' ? [todayKey] : getRecentDateKeys(7, todayKey));
        const scopedSessions = sessions.filter((s) => s.status === 'completed' && validKeys.has(s.dateKey));
        const scopedTasks = tasks.filter((t) => validKeys.has(t.dateKey));
        const totalEffectiveSec = scopedSessions.reduce((acc, s) => acc + s.effectiveDurationSec, 0);
        const distractionTotalSec = scopedSessions.reduce((acc, s) => acc + s.distractionTotalSec, 0);
        const distractionCount = scopedSessions.reduce((acc, s) => acc + s.distractionCount, 0);
        const completedTasks = scopedTasks.filter((t) => t.completed).length;

        const score = calculateFocusScore({
          effectiveSec: totalEffectiveSec,
          distractionTotalSec,
          distractionCount,
          dailyGoalMin: scope === 'week' ? settings.dailyGoalMin * 7 : settings.dailyGoalMin,
          completedTasks,
          totalTasks: scopedTasks.length,
        });

        let photoBlob: Blob | undefined;
        if (includePhoto) {
          const withImg = scopedSessions.find((s) => s.proofImageId);
          if (withImg?.proofImageId) {
            const rec = await getProofImage(withImg.proofImageId);
            photoBlob = rec?.blob;
          }
        }

        const reflection = scopedSessions.find((s) => s.reflection?.trim())?.reflection;
        const pinnedCountdown = countdowns.find((c) => c.pinned) ?? countdowns[0];
        const titleDate =
          scope === 'today'
            ? formatDateLabel(todayKey)
            : `${formatShortDate(getRecentDateKeys(7, todayKey)[0])} - ${formatShortDate(todayKey)}`;

        const blob = await generateReviewPoster({
          scope,
          titleDate,
          totalEffectiveSec,
          sessionCount: scopedSessions.length,
          streakDays: streakInfo.currentStreak,
          focusScore: score.total,
          completedTasks,
          pinnedCountdown,
          subjectBreakdown: buildSubjectBreakdown(scopedSessions, subjects),
          reflectionText: reflection,
          proofImageBlob: photoBlob,
        });

        if (!alive) return;
        setPosterBlob(blob);
        setPosterUrl((old) => {
          if (old) URL.revokeObjectURL(old);
          return URL.createObjectURL(blob);
        });
      } catch {
        if (alive) toast('生成海报失败，请稍后重试', 'warning');
      } finally {
        if (alive) setGenerating(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [open, scope, includePhoto, sessions, tasks, subjects, countdowns, streakInfo.currentStreak, settings.dailyGoalMin, toast]);

  useEffect(() => {
    return () => {
      if (posterUrl) URL.revokeObjectURL(posterUrl);
    };
  }, [posterUrl]);

  const handleSave = async () => {
    if (!posterBlob) return;
    const filename = `轻学伴打卡海报-${scope === 'today' ? getLocalDateKey() : '本周'}.png`;
    const mode = await saveOrShareBlobFile(posterBlob, filename, '分享我的轻学伴复盘海报');
    toast(mode === 'downloaded' ? '海报已保存到本地' : '已调起系统分享', 'success');
  };

  return (
    <ModalShell open={open} onClose={onClose} title="生成复盘打卡海报" maxWidthClass="max-w-md">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setScope('today')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
                scope === 'today'
                  ? 'bg-white text-blue-700 shadow-sm dark:bg-slate-700 dark:text-sky-300'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              今日海报
            </button>
            <button
              type="button"
              onClick={() => setScope('week')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
                scope === 'week'
                  ? 'bg-white text-blue-700 shadow-sm dark:bg-slate-700 dark:text-sky-300'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              本周海报
            </button>
          </div>
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={includePhoto}
              onChange={(e) => setIncludePhoto(e.target.checked)}
              className="accent-blue-700"
            />
            <ImageIcon className="h-3.5 w-3.5" />
            拼入留痕图
          </label>
        </div>

        <div className="relative flex min-h-[280px] items-center justify-center overflow-hidden rounded-2xl bg-slate-100 p-2 dark:bg-slate-800">
          {generating && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-900/20 backdrop-blur-[1px]">
              <Loader2 className="h-7 w-7 animate-spin text-white" />
            </div>
          )}
          {posterUrl && (
            <img
              src={posterUrl}
              alt="复盘打卡海报预览"
              className="max-h-[420px] w-auto rounded-xl shadow-md"
            />
          )}
        </div>

        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={!posterBlob || generating}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-700 py-3 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          保存 / 分享高清海报 PNG
        </button>
      </div>
    </ModalShell>
  );
}
