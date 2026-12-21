import { useEffect, useMemo, useState } from 'react';
import { Clock, Delete, LockKeyhole, ShieldAlert, UserCheck } from 'lucide-react';
import type { RoomMemberView, UnlockAction, UnlockRequest } from '../../types/multiplayer';
import { verifyLockPin } from '../../utils/focusGuard';
import { triggerHaptic } from '../../utils/feedback';
import { DEFAULT_LOCK_MOTTO } from '../../db/defaults';
import { ModalShell } from '../ModalShell';

const ACTION_LABELS: Record<UnlockAction, string> = {
  pause: '暂停专注',
  finish: '提前结算',
  abandon: '放弃专注',
};

interface CoopUnlockModalProps {
  open: boolean;
  action: UnlockAction;
  sessionId: string;
  expectedPin: string;
  pinMode?: 'custom' | 'random';
  lockMotto?: string;
  members: RoomMemberView[];
  currentUserId: string;
  pendingRequest: UnlockRequest | null;
  onClose: () => void;
  onSubmitRequest: (params: {
    targetUserId: string;
    action: UnlockAction;
    sessionId: string;
    reason?: string;
  }) => Promise<boolean>;
  onCancelRequest: (requestId: string) => Promise<boolean>;
}

export function CoopUnlockModal({
  open,
  action,
  sessionId,
  expectedPin,
  pinMode = 'custom',
  lockMotto,
  members,
  currentUserId,
  pendingRequest,
  onClose,
  onSubmitRequest,
  onCancelRequest,
}: CoopUnlockModalProps) {
  const candidates = useMemo(
    () => members.filter((m) => m.userId !== currentUserId),
    [currentUserId, members],
  );
  const [selectedTargetId, setSelectedTargetId] = useState<string>('');
  const [reason, setReason] = useState('');
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setInput('');
    setError('');
    setReason('');
    if (candidates.length === 1) {
      setSelectedTargetId(candidates[0].userId);
    } else if (!candidates.some((c) => c.userId === selectedTargetId)) {
      setSelectedTargetId(candidates[0]?.userId ?? '');
    }
  }, [candidates, open, selectedTargetId]);

  const appendDigit = (digit: string) => {
    if (input.length >= 6) return;
    setInput((prev) => prev + digit);
    setError('');
  };

  const handleConfirm = async () => {
    if (!selectedTargetId) {
      setError('请选择 1 位要邀请协助解锁的队友');
      return;
    }
    if (!verifyLockPin(input, expectedPin)) {
      setError('你的锁机密码不正确，请手动重试（禁用指纹/面容）');
      setInput('');
      triggerHaptic(true, 120);
      return;
    }
    setSubmitting(true);
    const ok = await onSubmitRequest({
      targetUserId: selectedTargetId,
      action,
      sessionId,
      reason: reason.trim() || undefined,
    });
    setSubmitting(false);
    if (ok) {
      setInput('');
      setError('');
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={pendingRequest ? '等待指定队友输密码' : '共学双人联锁解锁'}
      maxWidthClass="max-w-sm"
    >
      {pendingRequest ? (
        <div className="space-y-4">
          <div className="flex flex-col items-center rounded-2xl bg-amber-50 px-4 py-5 text-center dark:bg-amber-950/40">
            <Clock className="h-9 w-9 text-amber-500" />
            <div className="mt-2 text-sm font-bold text-slate-900 dark:text-slate-100">
              已定向邀请「{pendingRequest.targetNickname}」协助解锁
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              仅发送给了 {pendingRequest.targetNickname}（未通知其他队友）。对方输入自己的纯数字密码同意后，本机将自动执行「{ACTION_LABELS[pendingRequest.action]}」。
            </p>
            {pendingRequest.reason && (
              <p className="mt-1.5 rounded-lg bg-white/80 px-2.5 py-1 text-[11px] text-slate-600 dark:bg-slate-900/60 dark:text-slate-300">
                备注：{pendingRequest.reason}
              </p>
            )}
          </div>
          <div className="flex items-start gap-2 rounded-xl bg-slate-100 px-3 py-2 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-700 dark:text-sky-400" />
            <span>联锁严格模式无单人绕过通道；若对方暂时没看手机，你可先返回继续学，或等倒计时结束自动解锁。</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void onCancelRequest(pendingRequest.id)}
              className="rounded-2xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              撤回 / 改邀他人
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-2xl bg-blue-700 py-2.5 text-xs font-semibold text-white hover:bg-blue-800"
            >
              收起继续专注
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3.5">
          <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 px-3.5 py-2.5 text-center text-white">
            <div className="text-[10px] text-sky-200/80">共学双人联锁保护中</div>
            <div className="mt-0.5 text-xs font-bold leading-relaxed">
              {(lockMotto ?? '').trim() || DEFAULT_LOCK_MOTTO}
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-2xl border border-blue-100 bg-blue-50/80 p-2.5 text-[11px] leading-relaxed text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-sky-200">
            <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-blue-700 dark:text-sky-400" />
            <span>
              欲「{ACTION_LABELS[action]}」需 <strong>你 + 1 位指定队友</strong>各输各的纯数字密码（禁指纹/面容）。
              {pinMode === 'random' && expectedPin ? (
                <strong className="ml-1 tracking-wider text-amber-600 dark:text-amber-300">
                  本次口令：{expectedPin}
                </strong>
              ) : null}
            </span>
          </div>

          <div>
            <div className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300">
              <UserCheck className="h-3.5 w-3.5 text-blue-700 dark:text-sky-400" />
              指定 1 位队友协助输密码（不群发）
            </div>
            <div className="flex flex-wrap gap-1.5">
              {candidates.map((m) => {
                const selected = selectedTargetId === m.userId;
                return (
                  <button
                    key={m.userId}
                    type="button"
                    onClick={() => setSelectedTargetId(m.userId)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                      selected
                        ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-sky-400 dark:bg-blue-950/70 dark:text-sky-200'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${m.online ? 'bg-emerald-500' : 'bg-slate-400'}`}
                    />
                    <span>{m.nickname}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <input
            type="text"
            maxLength={40}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="选填理由（例：接导师电话 / 临时去上课）"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />

          <div className="flex h-12 items-center justify-center gap-3 rounded-2xl bg-slate-100 px-4 dark:bg-slate-800">
            {Array.from({ length: Math.max(4, Math.min(6, expectedPin ? expectedPin.length : 6)) }).map(
              (_, idx) => (
                <span
                  key={idx}
                  className={`h-3 w-3 rounded-full transition ${
                    idx < input.length
                      ? 'scale-110 bg-blue-700 dark:bg-sky-400'
                      : 'border-2 border-slate-300 dark:border-slate-600'
                  }`}
                />
              ),
            )}
          </div>

          <div className="min-h-[16px] text-center text-xs font-medium text-rose-600 dark:text-rose-400">
            {error}
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => appendDigit(d)}
                className="flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-lg font-bold text-slate-900 active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setInput('');
                setError('');
              }}
              className="flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300"
            >
              清空
            </button>
            <button
              type="button"
              onClick={() => appendDigit('0')}
              className="flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-lg font-bold text-slate-900 active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              0
            </button>
            <button
              type="button"
              onClick={() => setInput((prev) => prev.slice(0, -1))}
              className="flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300"
              aria-label="退格"
            >
              <Delete className="h-4.5 w-4.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-0.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-2xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
            >
              返回继续学
            </button>
            <button
              type="button"
              disabled={submitting || !selectedTargetId}
              onClick={() => void handleConfirm()}
              className="rounded-2xl bg-blue-700 py-2.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              验证并邀请队友
            </button>
          </div>
        </div>
      )}
    </ModalShell>
  );
}
