import { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { getProofImage } from '../../db/imageStore';
import type { FocusSession, Subject } from '../../types/models';

export function ProofThumbnail({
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

interface ReviewAlbumTabProps {
  subjects: Subject[];
  subjectMap: Map<string, Subject>;
  albumSubject: string;
  albumSessions: FocusSession[];
  onChangeSubject: (subjectId: string) => void;
  onOpenDetail: (session: FocusSession) => void;
}

export function ReviewAlbumTab({
  subjects,
  subjectMap,
  albumSubject,
  albumSessions,
  onChangeSubject,
  onOpenDetail,
}: ReviewAlbumTabProps) {
  return (
    <div className="space-y-3">
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
        <button
          type="button"
          onClick={() => onChangeSubject('all')}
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
            onClick={() => onChangeSubject(sub.id)}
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
                onClick={() => onOpenDetail(ses)}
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
  );
}
