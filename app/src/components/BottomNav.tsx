import { CalendarCheck2, BarChart3, Timer, UserRound } from 'lucide-react';
import { useAppData, type TabKey } from '../context/AppDataContext';
import { useFocus } from '../context/FocusContext';

const ITEMS: Array<{ key: TabKey; label: string; icon: typeof CalendarCheck2 }> = [
  { key: 'today', label: '今日', icon: CalendarCheck2 },
  { key: 'focus', label: '专注', icon: Timer },
  { key: 'review', label: '复盘', icon: BarChart3 },
  { key: 'profile', label: '我的', icon: UserRound },
];

export function BottomNav({ hasAppUpdate = false }: { hasAppUpdate?: boolean }) {
  const { activeTab, setActiveTab } = useAppData();
  const { active } = useFocus();

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/80 bg-white/95 pb-safe backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95">
      <div className="mx-auto grid max-w-2xl grid-cols-4 px-2 py-1.5">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const selected = activeTab === item.key;
          const showFocusDot = item.key === 'focus' && Boolean(active);
          const showUpdateDot = item.key === 'profile' && hasAppUpdate;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setActiveTab(item.key)}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-2xl py-1.5 transition active:scale-95 ${
                selected
                  ? 'text-blue-700 dark:text-sky-400'
                  : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <span
                className={`relative flex h-7 w-12 items-center justify-center rounded-full transition ${
                  selected ? 'bg-blue-50 dark:bg-blue-950/70' : ''
                }`}
              >
                <Icon className="h-[19px] w-[19px]" strokeWidth={selected ? 2.3 : 1.9} />
                {showFocusDot && (
                  <span className="absolute right-2.5 top-0.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-slate-900" />
                )}
                {showUpdateDot && (
                  <span className="absolute right-2.5 top-0.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900" />
                )}
              </span>
              <span className="text-[11px] font-medium">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
