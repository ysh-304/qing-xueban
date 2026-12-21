import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Copy,
  Edit3,
  LogOut,
  RefreshCw,
  Server,
  Settings2,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { useFocus } from '../context/FocusContext';
import { useMultiplayer } from '../context/MultiplayerContext';
import { useFocusGuardControls } from '../hooks/useFocusGuardControls';
import { ServerSetupCard } from '../components/multiplayer/ServerSetupCard';
import { RoomLobbyView } from '../components/multiplayer/RoomLobbyView';
import { GroupFocusPanel } from '../components/multiplayer/GroupFocusPanel';
import { MemberStatusWall } from '../components/multiplayer/MemberStatusWall';
import { PinLockModal } from '../components/PinLockModal';
import { CoopUnlockModal } from '../components/focus/CoopUnlockModal';
import { AllowedAppsModal } from '../components/AllowedAppsModal';
import { ModalShell } from '../components/ModalShell';
import { DEFAULT_MP_SERVER_URL, resolveInitialServerUrl } from '../utils/multiplayerApi';
import { generateRandomPin } from '../utils/focusGuard';
import type { RoomFocusConfig } from '../types/multiplayer';
import type { UnlockAction } from '../types/multiplayer';

export function MultiplayerPage() {
  const { settings, toast } = useAppData();
  const { active, togglePause, finishNow, openAbandonModal } = useFocus();
  const mp = useMultiplayer();
  const guard = useFocusGuardControls();

  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [editNickname, setEditNickname] = useState('');
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [editTeamName, setEditTeamName] = useState('');
  const [editTeamMax, setEditTeamMax] = useState(6);
  const [savingTeam, setSavingTeam] = useState(false);

  const [allowedAppsOpen, setAllowedAppsOpen] = useState(false);
  const [pinSetupOpen, setPinSetupOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<'pause' | 'finish' | 'abandon' | null>(null);
  const [coopUnlockOpen, setCoopUnlockOpen] = useState(false);
  const [coopUnlockAction, setCoopUnlockAction] = useState<UnlockAction>('abandon');
  const [leaveRoomRandomPin, setLeaveRoomRandomPin] = useState('');
  const [pendingPinIntent, setPendingPinIntent] = useState<'none' | 'join_round' | 'start_round' | 'leave_room'>('none');
  const pendingStartCfgRef = useRef<RoomFocusConfig | null>(null);

  // 若收到需要强锁密码的全队同步开卷信号，自动弹出个人密码设置
  useEffect(() => {
    if (!mp.pendingPinJoinRound) return;
    setPendingPinIntent('join_round');
    setPinSetupOpen(true);
  }, [mp.pendingPinJoinRound]);

  // 密码落盘后自动衔接「加入当前全队轮次」或「发起全队强锁轮次」，避免读取过期 settings
  useEffect(() => {
    if (pendingPinIntent === 'none' || !settings.focusLockPin) return;
    const intent = pendingPinIntent;
    const startCfg = pendingStartCfgRef.current;
    pendingStartCfgRef.current = null;
    setPendingPinIntent('none');
    if (intent === 'join_round') {
      mp.joinActiveGroupRound();
    } else if (intent === 'start_round' && startCfg) {
      void mp.startGroupFocus(startCfg);
    } else if (intent === 'leave_room') {
      setCoopUnlockAction('leave_room');
      setCoopUnlockOpen(true);
    }
  }, [mp.joinActiveGroupRound, mp.startGroupFocus, pendingPinIntent, settings.focusLockPin]);

  // 审批生效消费在 AppShell 中执行，此处仅同步收起弹窗
  useEffect(() => {
    if (mp.approvedUnlockRequest && active && mp.approvedUnlockRequest.sessionId === active.sessionId) {
      setCoopUnlockOpen(false);
      setPendingAction(null);
    }
  }, [active, mp.approvedUnlockRequest]);

  const guardAction = useCallback(
    (action: 'pause' | 'finish' | 'abandon') => {
      if (action === 'pause' && active && !active.isRunning) {
        togglePause();
        return;
      }
      if (active?.forceLock && active.phase === 'focus') {
        if (active.coopLockRequired && mp.coopLockAvailable && mp.snapshot && mp.user) {
          setCoopUnlockAction(action);
          setCoopUnlockOpen(true);
          return;
        }
        setPendingAction(action);
        return;
      }
      if (action === 'pause') togglePause();
      else if (action === 'finish') finishNow();
      else openAbandonModal();
    },
    [active, finishNow, mp.coopLockAvailable, mp.snapshot, mp.user, openAbandonModal, togglePause],
  );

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
  const pinMode: 'custom' | 'random' = settings.focusLockPinMode ?? 'custom';
  const pinReady = pinMode === 'random' || Boolean(settings.focusLockPin);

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
                  if (!isOwner && mp.snapshot && mp.snapshot.members.length >= 2) {
                    toast('普通成员退出房间需先向任意 1 位队友发起双人密码申请，退房后再切换服务器', 'warning');
                    return;
                  }
                  const confirmMsg =
                    isOwner && mp.snapshot
                      ? '你当前是房主，切换或重置服务器将先关闭当前共学房间并让全员退出，确定继续吗？'
                      : '确定切换或重置共学服务端吗？本地学习记录完全保留。';
                  if (window.confirm(confirmMsg)) {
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
                      setTeamModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:text-slate-300"
                    title="编辑小队信息"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    设置
                  </button>
                )}
                {isOwner ? (
                  <button
                    type="button"
                    disabled={mp.loading}
                    onClick={() => {
                      if (window.confirm('确定关闭整个共学房间吗？所有成员将立即退出房间，本地学习记录完全保留。')) {
                        void mp.closeTeam();
                      }
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-300"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    关闭房间
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={mp.loading}
                    onClick={() => {
                      if (!mp.snapshot || mp.snapshot.members.length < 2) {
                        if (window.confirm('确定退出当前共学房间吗？本地学习记录不受影响。')) {
                          void mp.leaveTeam();
                        }
                        return;
                      }
                      if (mp.outgoingUnlockRequest?.action === 'leave_room') {
                        setCoopUnlockAction('leave_room');
                        setCoopUnlockOpen(true);
                        return;
                      }
                      if (pinMode === 'custom' && !settings.focusLockPin) {
                        toast('退出房间需双人密码验证，请先设置你的 4~6 位纯数字密码', 'warning');
                        setPendingPinIntent('leave_room');
                        setPinSetupOpen(true);
                        return;
                      }
                      if (pinMode === 'random' && !(active?.forceLock && active.activeLockPin)) {
                        setLeaveRoomRandomPin(generateRandomPin(6));
                      }
                      setCoopUnlockAction('leave_room');
                      setCoopUnlockOpen(true);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-amber-300 hover:text-amber-700 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    {mp.outgoingUnlockRequest?.action === 'leave_room' ? '退房审批中' : '申请退出'}
                  </button>
                )}
              </div>
            </div>
          </section>

          {mp.roomFocusConfig && (
            <GroupFocusPanel
              isOwner={isOwner}
              teamName={mp.snapshot.room.name}
              roomConfig={mp.roomFocusConfig}
              activeRound={mp.activeGroupRound}
              serverOffsetMs={mp.serverOffsetMs}
              activeFocus={active}
              coopLockAvailable={mp.coopLockAvailable}
              pendingUnlockRequest={mp.outgoingUnlockRequest}
              allowedAppsCount={guard.allowedApps.length}
              pinReady={pinReady}
              pinMode={pinMode}
              loading={mp.loading}
              onSaveConfig={(cfg) => mp.updateTeam({ focusConfig: cfg })}
              onStartGroupFocus={async (cfg) => {
                const res = await mp.startGroupFocus(cfg);
                if (res === 'need_pin') {
                  pendingStartCfgRef.current = cfg;
                  setPendingPinIntent('start_round');
                  setPinSetupOpen(true);
                }
              }}
              onStopGroupFocus={async () => {
                await mp.stopGroupFocus();
              }}
              onJoinRound={() => {
                const res = mp.joinActiveGroupRound();
                if (res === 'need_pin') {
                  setPendingPinIntent('join_round');
                  setPinSetupOpen(true);
                }
              }}
              onGuardAction={guardAction}
              onOpenAllowedApps={() => setAllowedAppsOpen(true)}
              onOpenPinSetup={() => {
                setPendingPinIntent('none');
                setPinSetupOpen(true);
              }}
              onOpenCoopUnlock={() => {
                setCoopUnlockAction(mp.outgoingUnlockRequest?.action ?? 'abandon');
                setCoopUnlockOpen(true);
              }}
              fallbackMotto={guard.lockMotto}
              onLaunchAllowedApp={(pkg, name) => void guard.launchAllowedApp(pkg, name)}
            />
          )}

          <MemberStatusWall
            members={mp.snapshot.members}
            currentUserId={mp.user.id}
            isOwner={isOwner}
            onKick={mp.kickTeammate}
          />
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
          <button
            type="button"
            disabled={savingTeam || !editTeamName.trim()}
            onClick={async () => {
              setSavingTeam(true);
              const ok = await mp.updateTeam({
                name: editTeamName.trim(),
                maxMembers: editTeamMax,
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

      <AllowedAppsModal
        open={allowedAppsOpen}
        selected={guard.allowedApps}
        usageStatsGranted={guard.perms.usageStatsGranted}
        accessibilityGranted={guard.perms.accessibilityGranted}
        onRequestUsageAccess={guard.requestUsageAccess}
        onClose={() => setAllowedAppsOpen(false)}
        onSave={guard.saveAllowedApps}
      />

      <PinLockModal
        open={pinSetupOpen}
        mode="setup"
        onClose={() => {
          setPinSetupOpen(false);
          setPendingPinIntent('none');
          pendingStartCfgRef.current = null;
          mp.clearPendingPinJoinRound();
        }}
        onSuccess={async (pin) => {
          await guard.savePinOnly(pin);
          setPinSetupOpen(false);
          mp.clearPendingPinJoinRound();
        }}
      />

      <PinLockModal
        open={pendingAction !== null}
        mode="verify"
        expectedPin={active?.activeLockPin ?? ''}
        pinMode={active?.activeLockPinMode ?? 'custom'}
        lockMotto={active?.lockMotto ?? guard.lockMotto}
        cooldownKey={`focus_${active?.sessionId ?? 'verify'}`}
        actionLabel={
          pendingAction === 'pause'
            ? '暂停专注'
            : pendingAction === 'finish'
              ? '提前结算'
              : '放弃专注'
        }
        onClose={() => setPendingAction(null)}
        onSuccess={() => {
          const act = pendingAction;
          setPendingAction(null);
          if (act === 'pause') togglePause();
          else if (act === 'finish') finishNow();
          else if (act === 'abandon') openAbandonModal();
        }}
      />

      {(active || coopUnlockAction === 'leave_room') && mp.snapshot && mp.user && (
        <CoopUnlockModal
          open={coopUnlockOpen}
          action={coopUnlockAction}
          sessionId={active?.sessionId || 'leave_room'}
          expectedPin={
            coopUnlockAction === 'leave_room'
              ? active?.forceLock && active.activeLockPin
                ? active.activeLockPin
                : pinMode === 'random'
                  ? leaveRoomRandomPin
                  : settings.focusLockPin ?? ''
              : active?.activeLockPin ?? ''
          }
          pinMode={
            active?.forceLock ? active.activeLockPinMode ?? 'custom' : pinMode
          }
          lockMotto={active?.lockMotto ?? guard.lockMotto}
          members={mp.snapshot.members}
          currentUserId={mp.user.id}
          pendingRequest={mp.outgoingUnlockRequest}
          onClose={() => setCoopUnlockOpen(false)}
          onSubmitRequest={mp.requestCoopUnlock}
          onCancelRequest={mp.cancelCoopUnlock}
        />
      )}
    </div>
  );
}
