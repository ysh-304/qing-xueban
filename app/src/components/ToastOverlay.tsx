export interface ToastItem {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'warning';
}

export function ToastOverlay({ items }: { items: ToastItem[] }) {
  if (items.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[max(1rem,env(safe-area-inset-top))] z-[80] flex flex-col items-center gap-2 px-4">
      {items.map((t) => (
        <div
          key={t.id}
          className={`animate-fade-in rounded-full px-4 py-2 text-xs font-medium text-white shadow-lg ${
            t.tone === 'success'
              ? 'bg-emerald-600'
              : t.tone === 'warning'
                ? 'bg-amber-600'
                : 'bg-slate-900 dark:bg-blue-700'
          }`}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}
