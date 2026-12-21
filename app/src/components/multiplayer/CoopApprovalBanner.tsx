import { useState } from 'react';
import { LockKeyhole, ShieldCheck } from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { useFocus } from '../../context/FocusContext';
import { useMultiplayer } from '../../context/MultiplayerContext';
import type { UnlockAction, UnlockRequest } from '../../types/multiplayer';
import { ModalShell } from '../ModalShell';
import { PinLockModal } from '../PinLockModal';

const ACTION_TEXT: Record<UnlockAction, string> = {
  pause: '暂停专注',
  finish: '提前结算',
  abandon: '放弃专注',
  leave_room: '退出共学房间',
};

/** 仅向被定向点名邀请的队友展示全局顶部提醒条与纯数字密码审批窗 */
export function CoopApprovalBanner() {
  const { settings, updateSettings } = useAppData();
  const { active } = useFocus();
  const mp = useMultiplayer();

  const [reviewing, setReviewing] = useState<UnlockRequest | null>(null);
  const [pinModalOpen, setPinModalOpen] = useState(false);

  if (!mp.enabled || mp.incomingUnlockRequests.length === 0) return null;

  const first = mp.incomingUnlockRequests[0];
  const ownExpectedPin =
    (active?.forceLock && active.activeLockPin) || settings.focusLockPin || '';
  const pinMode: 'verify' | 'setup' = ownExpectedPin ? 'verify' : 'setup';

  return (
    <>
      <div className="mx-auto max-w-2xl px-4 pt-2">
        <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 shadow-sm dark:border-amber-700/70 dark:bg-amber-950/60">
          <div className="flex min-w-0 items-center gap-2 text-xs text-amber-950 dark:text-amber-100">
            <LockKeyhole className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="truncate font-semibold">
              {first.action === 'leave_room'
                ? `${first.requesterNickname} 申请退出共学房间，请输密码审批`
                : `${first.requesterNickname} 邀请你输密码协助「${ACTION_TEXT[first.action]}」`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setReviewing(first)}
            className="shrink-0 rounded-xl bg-amber-500 px-3 py-1 text-xs font-bold text-white hover:bg-amber-600"
          >
            去处理
          </button>
        </div>
      </div>

      <ModalShell
        open={Boolean(reviewing) && !pinModalOpen}
        onClose={() => setReviewing(null)}
        title={reviewing?.action === 'leave_room' ? '审批成员退房申请' : '协助队友解锁申请'}
        maxWidthClass="max-w-sm"
      >
        {reviewing && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-slate-50 p-3.5 dark:bg-slate-800/70">
              <div className="flex items-center gap-2">
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white"
                  style={{ backgroundColor: reviewing.requesterAvatarColor }}
                >
                  {Array.from(reviewing.requesterNickname)[0] || '学'}
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {reviewing.requesterNickname}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    申请操作：{ACTION_TEXT[reviewing.action]}
                  </div>
                </div>
              </div>
              {reviewing.reason && (
                <p className="mt-2.5 rounded-xl bg-white px-3 py-2 text-xs text-slate-700 dark:bg-slate-900 dark:text-slate-200">
                  理由：{reviewing.reason}
                </p>
              )}
            </div>

            <div className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-700 dark:text-sky-400" />
              <span>
                此邀请仅定向发送给你本人。确认协助解锁需输入<strong>你自己的 4~6 位纯数字密码</strong>（禁指纹与面容）。
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={async () => {
                  const ok = await mp.respondCoopUnlock(reviewing.id, 'reject');
                  if (ok) setReviewing(null);
                }}
                className="rounded-2xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                暂不同意
              </button>
              <button
                type="button"
                onClick={() => setPinModalOpen(true)}
                className="rounded-2xl bg-blue-700 py-2.5 text-xs font-semibold text-white hover:bg-blue-800"
              >
                输我的密码同意
              </button>
            </div>
          </div>
        )}
      </ModalShell>

      <PinLockModal
        open={pinModalOpen && Boolean(reviewing)}
        mode={pinMode}
        expectedPin={ownExpectedPin}
        pinMode={active?.forceLock ? active.activeLockPinMode ?? 'custom' : 'custom'}
        lockMotto={reviewing ? `正在为「${reviewing.requesterNickname}」进行双人联锁核验` : undefined}
        actionLabel={reviewing ? `同意「${reviewing.requesterNickname}」解锁` : '协助解锁'}
        onClose={() => setPinModalOpen(false)}
        onSuccess={async (enteredPin) => {
          const target = reviewing;
          setPinModalOpen(false);
          setReviewing(null);
          if (!ownExpectedPin) {
            await updateSettings({ focusLockPin: enteredPin, focusLockPinMode: 'custom' });
          }
          if (target) {
            await mp.respondCoopUnlock(target.id, 'approve');
          }
        }}
      />
    </>
  );
}
