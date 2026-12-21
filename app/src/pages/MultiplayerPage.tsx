import { useState } from 'react';
import {
  Copy,
  Edit3,
  LogOut,
  RefreshCw,
  Server,
  Settings2,
  Trophy,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { useMultiplayer } from '../context/MultiplayerContext';
import { ServerSetupCard } from '../components/multiplayer/ServerSetupCard';
import { RoomLobbyView } from '../components/multiplayer/RoomLobbyView';
import { MemberStatusWall } from '../components/multiplayer/MemberStatusWall';
import { RoomLeaderboardTab } from '../components/multiplayer/RoomLeaderboardTab';
import { RoomTemplatesTab } from '../components/multiplayer/RoomTemplatesTab';
import { ModalShell } from '../components/ModalShell';
import { DEFAULT_MP_SERVER_URL, resolveInitialServerUrl } from '../utils/multiplayerApi';

type RoomTabKey = 'wall' | 'board' | 'templates';

export function MultiplayerPage() {
  const { templates, settings, saveTemplate, toast } = useAppData();
  const mp = useMultiplayer();

  const [roomTab, setRoomTab] = useState<RoomTabKey>('wall');
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [editNickname, setEditNickname] = useState('');
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [editTeamName, setEditTeamName] = useState('');
  const [editTeamMax, setEditTeamMax] = useState(6);
  const [editTeamGoalHours, setEditTeamGoalHours] = useState('10');
  const [savingTeam, setSavingTeam] = useState(false);

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast(`已复制邀请码 ${code}`, 'success');
    } catch {
      toast(`邀请码：${code}（请手动复制）`, 'info');
    }
  };

  const connBadge =
    mp.connectionState === 'connected'
      ? { label: '实时在线', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300', Icon: Wifi }
      : mp.connectionState === 'reconnecting' || mp.connectionState === 'connecting'
        ? { label: '连接中…', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300', Icon: RefreshCw }
        : { label: '离线降级', cls: 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300', Icon: WifiOff };
  const ConnIcon = connBadge.Icon;

  const isOwner = Boolean(mp.snapshot && mp.user && mp.snapshot.room.ownerId === mp.user.id);

  return (
    <div className="space-y-4 pb-6 animate-fade-in">
      <section className="flex items-center justify-between gap-2 rounded-3xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white"
            style={{ backgroundColor: mp.user?.avatarColor || settings.multiplayerAvatarColor || '#2563EB' }}
          >
            {mp.user ? Array.from(mp.user.nickname)[0] || '学' : <Users className="h-4.5 w-4.5" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                {mp.user ? mp.user.nickname : '多人共学'}
              </span>
              <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${connBadge.cls}`}>
                <ConnIcon className="h-3 w-3" />
                {connBadge.label}
              </span>
            </div>
            {mp.serverUrl && (
              <p className="truncate text-[10px] text-slate-400">
                {DEFAULT_MP_SERVER_URL && mp.serverUrl.trim() === DEFAULT_MP_SERVER_URL
                  ? '已连接云端共学服务'
                  : mp.serverUrl}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {mp.user && (
            <>
              <button
                type="button"
                onClick={() => {
                  setEditNickname(mp.user?.nickname || '');
                  setProfileModalOpen(true);
                }}
                className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                title="修改昵称"
              >
                <Edit3 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => void mp.refreshRoom()}
                className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                title="手动刷新"
              >
                <RefreshCw className={`h-4 w-4 ${mp.loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (mp.coopLockActive) {
                    toast('共学双人联锁专注进行中，不可切换或重置服务器', 'warning');
                    return;
                  }
                  if (window.confirm('确定切换或重置共学服务端吗？本地学习记录完全保留。')) {
                    void mp.resetServerConfig();
                  }
                }}
                className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                title="切换服务器"
              >
                <Server className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </section>

      {!mp.token ? (
        <ServerSetupCard
          initialServerUrl={resolveInitialServerUrl(mp.serverUrl)}
          defaultServerUrl={DEFAULT_MP_SERVER_URL}
          initialNickname={settings.displayName || ''}
          initialColor={settings.multiplayerAvatarColor || '#2563EB'}
          loading={mp.loading}
          errorText={mp.errorText}
          onTestConnection={mp.testConnection}
          onSubmit={mp.setupProfile}
        />
      ) : !mp.user ? (
        <section className="space-y-3 rounded-3xl border border-slate-200/80 bg-white p-5 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-300">
            <WifiOff className="h-5 w-5" />
          </div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {mp.loading ? '正在同步共学档案…' : '暂时无法连上共学服务器'}
          </h3>
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            已为你安全保留原有账号凭证（不会覆盖或丢失小队身份）。网络恢复后点重试即可回到大厅，单人计时与待办不受任何影响。
          </p>
          {mp.errorText && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              {mp.errorText}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={mp.loading}
              onClick={() => void mp.refreshRoom()}
              className="rounded-2xl bg-blue-700 py-2.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {mp.loading ? '重连中…' : '重试连接'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (mp.coopLockActive) {
                  toast('共学双人联锁专注进行中，不可重置或切换服务器', 'warning');
                  return;
                }
                if (window.confirm('确定断开并重置本地共学凭证吗？重置后需重新创建昵称档案。')) {
                  void mp.resetServerConfig();
                }
              }}
              className="rounded-2xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
            >
              切换/重置账号
            </button>
          </div>
        </section>
      ) : !mp.snapshot ? (
        <RoomLobbyView
          loading={mp.loading}
          onJoin={mp.joinTeam}
          onCreate={mp.createTeam}
        />
      ) : (
        <>
          <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="truncate text-base font-bold text-slate-900 dark:text-slate-100">
                  {mp.snapshot.room.name}
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <button
                    type="button"
                    onClick={() => void handleCopyCode(mp.snapshot!.room.code)}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-0.5 font-mono font-bold tracking-wider text-blue-800 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-sky-300"
                  >
                    {mp.snapshot.room.code}
                    <Copy className="h-3 w-3" />
                  </button>
                  <span className="tabular-nums">
                    成员 {mp.snapshot.members.length}/{mp.snapshot.room.maxMembers}
                  </span>
                  <span className="tabular-nums text-emerald-600 dark:text-emerald-400">
                    在线 {mp.onlineMemberCount}
                  </span>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditTeamName(mp.snapshot!.room.name);
                      setEditTeamMax(mp.snapshot!.room.maxMembers);
                      setEditTeamGoalHours(
                        String(Math.max(1, Math.round(mp.snapshot!.room.weeklyGoalMin / 60))),
                      );
                      setTeamModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:text-slate-300"
                    title="编辑小队信息"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    设置
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (mp.coopLockActive) {
                      toast('共学双人联锁专注进行中，不可退出小队', 'warning');
                      return;
                    }
                    if (window.confirm('确定退出当前小队吗？本地学习记录不受影响。')) {
                      void mp.leaveTeam();
                    }
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-rose-300 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  退出
                </button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1 dark:bg-slate-800">
              {([
                ['wall', '状态墙', Users],
                ['board', '排行榜', Trophy],
                ['templates', '共享模板', Copy],
              ] as const).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setRoomTab(key)}
                  className={`flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-semibold transition ${
                    roomTab === key
                      ? 'bg-white text-blue-800 shadow-sm dark:bg-slate-900 dark:text-sky-300'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>
          </section>

          {roomTab === 'wall' && (
            <MemberStatusWall
              members={mp.snapshot.members}
              interactions={mp.snapshot.interactions}
              currentUserId={mp.user.id}
              isOwner={isOwner}
              onInteract={mp.interactWithMember}
              onKick={mp.kickTeammate}
            />
          )}

          {roomTab === 'board' && (
            <RoomLeaderboardTab
              room={mp.snapshot.room}
              weekKey={mp.snapshot.weekKey}
              teamWeekMinutes={mp.snapshot.teamWeekMinutes}
              members={mp.snapshot.members}
              currentUserId={mp.user.id}
              isOwner={isOwner}
              onUpdateGoal={(weeklyGoalMin) => mp.updateTeam({ weeklyGoalMin })}
            />
          )}

          {roomTab === 'templates' && (
            <RoomTemplatesTab
              localTemplates={templates}
              roomTemplates={mp.snapshot.templates}
              currentUserId={mp.user.id}
              isOwner={isOwner}
              authorLabel={mp.user.nickname}
              onShareLocalTemplate={mp.publishTemplateToRoom}
              onDeleteRoomTemplate={mp.removeRoomTemplate}
              onSaveLocalTemplate={saveTemplate}
              onToast={toast}
            />
          )}
        </>
      )}

      <ModalShell open={profileModalOpen} onClose={() => setProfileModalOpen(false)} title="修改共学昵称">
        <div className="space-y-3">
          <input
            type="text"
            maxLength={16}
            value={editNickname}
            onChange={(e) => setEditNickname(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="button"
            disabled={!editNickname.trim()}
            onClick={async () => {
              const ok = await mp.renameProfile(editNickname.trim());
              if (ok) setProfileModalOpen(false);
            }}
            className="w-full rounded-2xl bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            保存昵称
          </button>
        </div>
      </ModalShell>

      <ModalShell open={teamModalOpen} onClose={() => setTeamModalOpen(false)} title="编辑小队信息">
        <div className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              小队名称（1~20 字）
            </label>
            <input
              type="text"
              maxLength={20}
              value={editTeamName}
              onChange={(e) => setEditTeamName(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                人数上限（2~6 人）
              </label>
              <select
                value={editTeamMax}
                onChange={(e) => setEditTeamMax(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {[2, 3, 4, 5, 6].map((n) => (
                  <option
                    key={n}
                    value={n}
                    disabled={n < (mp.snapshot?.members.length ?? 2)}
                  >
                    {n} 人
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                共同周目标（小时）
              </label>
              <input
                type="number"
                min={1}
                max={168}
                value={editTeamGoalHours}
                onChange={(e) => setEditTeamGoalHours(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm tabular-nums outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>
          <button
            type="button"
            disabled={savingTeam || !editTeamName.trim()}
            onClick={async () => {
              const safeHours = Math.min(168, Math.max(1, Math.round(Number(editTeamGoalHours) || 10)));
              setSavingTeam(true);
              const ok = await mp.updateTeam({
                name: editTeamName.trim(),
                maxMembers: editTeamMax,
                weeklyGoalMin: safeHours * 60,
              });
              setSavingTeam(false);
              if (ok) setTeamModalOpen(false);
            }}
            className="w-full rounded-2xl bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {savingTeam ? '保存中…' : '保存小队设置'}
          </button>
        </div>
      </ModalShell>
    </div>
  );
}
