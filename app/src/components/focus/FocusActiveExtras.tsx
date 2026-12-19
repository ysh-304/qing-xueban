import { ExternalLink, Grid2x2Check, Quote } from 'lucide-react';
import type { ActiveFocusState } from '../../types/models';

interface FocusActiveExtrasProps {
  active: ActiveFocusState;
  fallbackMotto: string;
  onLaunchAllowedApp: (packageName: string, appName: string) => void;
}

export function FocusActiveExtras({
  active,
  fallbackMotto,
  onLaunchAllowedApp,
}: FocusActiveExtrasProps) {
  return (
    <div className="space-y-3">
      <section className="rounded-3xl bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 p-4 text-center text-white shadow-sm">
        <div className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-medium text-sky-200">
          <Quote className="h-3 w-3" />
          <span>专注激励</span>
        </div>
        <p className="mt-2 text-sm font-bold leading-relaxed tracking-wide">
          {(active.lockMotto ?? '').trim() || fallbackMotto}
        </p>
      </section>

      {active.forceLock && (active.allowedApps?.length ?? 0) > 0 && (
        <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2.5 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
              <Grid2x2Check className="h-4 w-4 text-violet-600 dark:text-violet-400" />
              <span>锁机允许使用的应用</span>
            </div>
            <span className="text-[11px] text-slate-400">点击直达不计分心</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {(active.allowedApps ?? []).map((app) => (
              <button
                key={app.packageName}
                type="button"
                onClick={() => onLaunchAllowedApp(app.packageName, app.appName)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-800 transition hover:bg-violet-100 active:scale-95 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-200"
              >
                <span>{app.appName}</span>
                <ExternalLink className="h-3.5 w-3.5 opacity-70" />
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
