import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { ProofThumbnail } from './ReviewAlbumTab';
import { formatClockTime, formatDateLabel, formatDurationZh, getModeLabel } from '../../utils/dateAndStats';
import type { FocusSession, Subject } from '../../types/models';

interface ReviewTimelineTabProps {
  todayKey: string;
  timelineDate: string;
  isProtectedDay: boolean;
  timelineSessions: FocusSession[];
  subjectMap: Map<string, Subject>;
  onShiftDate: (delta: number) => void;
  onOpenDetail: (session: FocusSession) => void;
  onOpenManualModal: () => void;
}

export function ReviewTimelineTab({
  todayKey,
  timelineDate,
  isProtectedDay,
  timelineSessions,
  subjectMap,
  onShiftDate,
  onOpenDetail,
  onOpenManualModal,
}: ReviewTimelineTabProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
          当日共 <strong className="tabular-nums text-slate-800 dark:text-slate-200">{timelineSessions.length}</strong> 条记录
        </span>
        <button
          type="button"
          onClick={onOpenManualModal}
          className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 dark:border-sky-800 dark:bg-blue-950/50 dark:text-sky-300"
        >
          <Plus className="h-3.5 w-3.5" />
          补录线下专注
        </button>
      </div>

      <div className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => onShiftDate(-1)}
          className="rounded-xl p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <ChevronLeft className="h-4.5 w-4.5" />
        </button>
        <div className="text-center">
          <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {formatDateLabel(timelineDate)}
          </div>
          {isProtectedDay && (
            <span className="text-[11px] font-medium text-violet-600 dark:text-violet-400">
              已使用保护卡护住火苗
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => onShiftDate(1)}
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
                onClick={() => onOpenDetail(ses)}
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
  );
}
