import { useState } from 'react';
import { CheckCircle2, Loader2, Server, Sparkles } from 'lucide-react';

const AVATAR_COLORS = [
  '#2563EB',
  '#0891B2',
  '#4F46E5',
  '#059669',
  '#D97706',
  '#7C3AED',
  '#DB2777',
  '#0F766E',
];

interface ServerSetupCardProps {
  initialServerUrl: string;
  initialNickname: string;
  initialColor: string;
  loading: boolean;
  errorText: string;
  onTestConnection: (rawUrl: string) => Promise<boolean>;
  onSubmit: (rawUrl: string, nickname: string, avatarColor: string) => Promise<boolean>;
}

export function ServerSetupCard({
  initialServerUrl,
  initialNickname,
  initialColor,
  loading,
  errorText,
  onTestConnection,
  onSubmit,
}: ServerSetupCardProps) {
  const [url, setUrl] = useState(initialServerUrl || 'http://192.168.1.100:3780');
  const [nickname, setNickname] = useState(initialNickname);
  const [color, setColor] = useState(initialColor || AVATAR_COLORS[0]);
  const [testing, setTesting] = useState(false);
  const [pingOk, setPingOk] = useState(false);

  const handleTest = async () => {
    setTesting(true);
    setPingOk(false);
    const ok = await onTestConnection(url);
    setPingOk(ok);
    setTesting(false);
  };

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nickname.trim()) return;
    await onSubmit(url, nickname.trim(), color);
  };

  return (
    <form
      onSubmit={(e) => void handleConnect(e)}
      className="space-y-4 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-sky-300">
          <Server className="h-5 w-5" />
        </div>
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            连接自建共学服务端
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            无需手机号与密码，仅填服务端地址与昵称即可与同桌/室友实时联机。本地联调请在电脑启动 <code className="rounded bg-slate-100 px-1 py-0.5 text-[11px] dark:bg-slate-800">server/</code> 服务。
          </p>
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
          服务器地址
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setPingOk(false);
            }}
            placeholder="http://192.168.1.100:3780"
            className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="button"
            disabled={testing || !url.trim()}
            onClick={() => void handleTest()}
            className="flex shrink-0 items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50 dark:border-blue-900 dark:bg-blue-950/60 dark:text-sky-300"
          >
            {testing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : pingOk ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            ) : null}
            测连接
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
          我的共学昵称（1~16 字）
        </label>
        <input
          type="text"
          maxLength={16}
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          placeholder="例：小林 / 研友阿明"
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        />
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
          头像色
        </label>
        <div className="flex flex-wrap items-center gap-2">
          {AVATAR_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              className={`h-7 w-7 rounded-full transition ${
                color === c ? 'scale-110 ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-slate-900' : ''
              }`}
              style={{ backgroundColor: c }}
              aria-label={`选择头像色 ${c}`}
            />
          ))}
        </div>
      </div>

      {errorText && (
        <div className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          {errorText}
        </div>
      )}

      <button
        type="submit"
        disabled={loading || !url.trim() || !nickname.trim()}
        className="flex w-full items-center justify-center gap-1.5 rounded-2xl bg-blue-700 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 disabled:opacity-50"
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        连接并创建共学档案
      </button>
    </form>
  );
}
