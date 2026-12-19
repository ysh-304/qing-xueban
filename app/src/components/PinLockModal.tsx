import { useEffect, useState } from 'react';
import { Delete, LockKeyhole } from 'lucide-react';
import { ModalShell } from './ModalShell';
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
  onClose,
  onSuccess,
}: PinLockModalProps) {
  const [step, setStep] = useState<'first' | 'confirm'>('first');
  const [firstPin, setFirstPin] = useState('');
  const [input, setInput] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setStep('first');
      setFirstPin('');
      setInput('');
      setError('');
    }
  }, [open, mode]);

  const appendDigit = (digit: string) => {
    if (input.length >= 6) return;
    setInput((prev) => prev + digit);
    setError('');
  };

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

    // verify 模式：纯密码比对，零生物识别
    if (!verifyLockPin(input, expectedPin)) {
      setError('密码错误，请手动重新输入（不支持指纹/面容）');
      setInput('');
      triggerHaptic(true, 120);
      return;
    }
    onSuccess(input);
  };

  const title =
    mode === 'setup'
      ? step === 'first'
        ? '设置专注强制锁屏密码'
        : '再次输入以确认密码'
      : '输入纯数字密码验证';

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

        {/* 密码圆点展示 */}
        <div className="flex h-14 items-center justify-center gap-3 rounded-2xl bg-slate-100 px-4 dark:bg-slate-800">
          {Array.from({ length: Math.max(4, Math.min(6, mode === 'verify' && expectedPin ? expectedPin.length : 6)) }).map(
            (_, idx) => {
              const filled = idx < input.length;
              return (
                <span
                  key={idx}
                  className={`h-3.5 w-3.5 rounded-full transition ${
                    filled
                      ? 'scale-110 bg-blue-700 dark:bg-sky-400'
                      : 'border-2 border-slate-300 dark:border-slate-600'
                  }`}
                />
              );
            },
          )}
        </div>

        <div className="min-h-[18px] text-center text-xs font-medium text-rose-600 dark:text-rose-400">
          {error}
        </div>

        {/* 纯数字 3×4 大按钮键盘 */}
        <div className="grid grid-cols-3 gap-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => appendDigit(d)}
              className="flex h-13 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-xl font-bold text-slate-900 transition active:scale-95 active:bg-blue-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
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
            className="flex h-13 items-center justify-center rounded-2xl border border-slate-200 bg-slate-100 text-xs font-semibold text-slate-600 active:scale-95 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300"
          >
            清空
          </button>
          <button
            type="button"
            onClick={() => appendDigit('0')}
            className="flex h-13 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-xl font-bold text-slate-900 transition active:scale-95 active:bg-blue-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            0
          </button>
          <button
            type="button"
            onClick={() => setInput((prev) => prev.slice(0, -1))}
            className="flex h-13 items-center justify-center rounded-2xl border border-slate-200 bg-slate-100 text-slate-600 active:scale-95 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300"
            aria-label="退格"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>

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
            onClick={handleConfirm}
            className="rounded-2xl bg-blue-700 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 active:scale-[0.99]"
          >
            {mode === 'setup' ? (step === 'first' ? '下一步' : '确认密码') : '确认解锁'}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
