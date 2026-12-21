import { useEffect, useState } from 'react';
import { LockKeyhole } from 'lucide-react';
import { ModalShell } from './ModalShell';
import { NumericPinPad, usePinCooldown } from './NumericPinPad';
import { validateCustomPin, verifyLockPin } from '../utils/focusGuard';
import { triggerHaptic } from '../utils/feedback';
import { DEFAULT_LOCK_MOTTO } from '../db/defaults';

interface PinLockModalProps {
  open: boolean;
  mode: 'setup' | 'verify';
  expectedPin?: string;
  pinMode?: 'custom' | 'random';
  lockMotto?: string;
  actionLabel?: string;
  cooldownKey?: string;
  onClose: () => void;
  onSuccess: (pin: string) => void;
}

export function PinLockModal({
  open,
  mode,
  expectedPin = '',
  pinMode = 'custom',
  lockMotto,
  actionLabel = '继续操作',
  cooldownKey = 'pin_verify',
  onClose,
  onSuccess,
}: PinLockModalProps) {
  const [step, setStep] = useState<'first' | 'confirm'>('first');
  const [firstPin, setFirstPin] = useState('');
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const cooldown = usePinCooldown(cooldownKey);

  useEffect(() => {
    if (open) {
      setStep('first');
      setFirstPin('');
      setInput('');
      setError('');
    }
  }, [open, mode]);

  const handleConfirm = () => {
    if (mode === 'setup') {
      const check = validateCustomPin(input);
      if (!check.ok) {
        setError(check.message ?? '请输入 4~6 位纯数字密码');
        return;
      }
      if (step === 'first') {
        setFirstPin(input);
        setInput('');
        setStep('confirm');
        return;
      }
      if (input !== firstPin) {
        setError('两次输入的密码不一致，请重新设置');
        setStep('first');
        setFirstPin('');
        setInput('');
        triggerHaptic(true, [90, 50, 90]);
        return;
      }
      onSuccess(input);
      return;
    }

    if (cooldown.isCoolingDown) {
      setError(`输错次数过多，请 ${cooldown.coolingSec} 秒后再试`);
      return;
    }

    // verify 模式：纯密码比对，零生物识别 + 3 次错误 15 秒冷却
    if (!verifyLockPin(input, expectedPin)) {
      const res = cooldown.recordFailure();
      setInput('');
      setError(
        res.locked
          ? `输错过多，请 ${res.cooldownSec} 秒后再试`
          : `密码错误，还剩 ${res.leftTries} 次机会（不支持指纹/面容）`,
      );
      return;
    }
    cooldown.resetFailures();
    onSuccess(input);
  };

  const title =
    mode === 'setup'
      ? step === 'first'
        ? '设置专注强制锁屏密码'
        : '再次输入以确认密码'
      : '输入纯数字密码验证';

  const displayError =
    mode === 'verify' && cooldown.isCoolingDown
      ? `输错过多，请 ${cooldown.coolingSec} 秒后再试`
      : error;

  return (
    <ModalShell open={open} onClose={onClose} title={title} maxWidthClass="max-w-sm">
      <div className="space-y-4">
        {mode === 'verify' && (
          <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 px-4 py-3 text-center text-white shadow-sm">
            <div className="text-[10px] font-medium tracking-wider text-sky-200/80">
              写给此刻的自己
            </div>
            <div className="mt-1 text-sm font-bold leading-relaxed">
              {(lockMotto ?? '').trim() || DEFAULT_LOCK_MOTTO}
            </div>
          </div>
        )}
        <div className="flex items-start gap-2.5 rounded-2xl border border-blue-100 bg-blue-50/80 p-3 text-xs leading-relaxed text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-sky-200">
          <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-blue-700 dark:text-sky-400" />
          <div>
            {mode === 'setup' ? (
              <span>
                强制锁机期间<strong>仅支持此 4~6 位纯数字密码解锁，彻底禁用指纹与面容</strong>；倒计时结束会自动解锁，请牢记密码。
              </span>
            ) : pinMode === 'random' && expectedPin ? (
              <span>
                欲「{actionLabel}」请手动逐位输入本次 6 位防冲动口令：
                <strong className="ml-1 tracking-widest text-blue-800 dark:text-amber-300">
                  {expectedPin}
                </strong>
              </span>
            ) : (
              <span>
                强制锁机生效中。欲「{actionLabel}」，请输入预设的纯数字密码（不支持指纹/面容）。
              </span>
            )}
          </div>
        </div>

        <NumericPinPad
          value={input}
          dotCount={mode === 'verify' && expectedPin ? expectedPin.length : 6}
          errorText={displayError}
          disabled={mode === 'verify' && cooldown.isCoolingDown}
          onChange={(next) => {
            setInput(next);
            if (!cooldown.isCoolingDown) setError('');
          }}
        />

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-2xl border border-slate-200 py-2.5 text-sm font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
          >
            取消
          </button>
          <button
            type="button"
            disabled={mode === 'verify' && cooldown.isCoolingDown}
            onClick={handleConfirm}
            className="rounded-2xl bg-blue-700 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 active:scale-[0.99] disabled:opacity-50"
          >
            {mode === 'setup' ? (step === 'first' ? '下一步' : '确认密码') : '确认解锁'}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
