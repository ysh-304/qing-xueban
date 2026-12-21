import { useCallback, useEffect, useState } from 'react';
import { Delete } from 'lucide-react';
import { triggerHaptic } from '../utils/feedback';

const MAX_PIN_FAILS = 3;
const PIN_COOLDOWN_MS = 15_000;

interface CooldownState {
  fails: number;
  untilMs: number;
}

function readCooldownState(key: string): CooldownState {
  try {
    const raw = sessionStorage.getItem(`qxb_pin_cd_${key}`);
    if (!raw) return { fails: 0, untilMs: 0 };
    const parsed = JSON.parse(raw) as Partial<CooldownState>;
    return {
      fails: typeof parsed.fails === 'number' ? parsed.fails : 0,
      untilMs: typeof parsed.untilMs === 'number' ? parsed.untilMs : 0,
    };
  } catch {
    return { fails: 0, untilMs: 0 };
  }
}

function writeCooldownState(key: string, state: CooldownState): void {
  try {
    if (state.fails === 0 && state.untilMs === 0) {
      sessionStorage.removeItem(`qxb_pin_cd_${key}`);
    } else {
      sessionStorage.setItem(`qxb_pin_cd_${key}`, JSON.stringify(state));
    }
  } catch {
    // 忽略存储异常
  }
}

export interface PinCooldownController {
  coolingSec: number;
  isCoolingDown: boolean;
  recordFailure: () => { locked: boolean; leftTries: number; cooldownSec: number };
  resetFailures: () => void;
}

/** 持久化于 sessionStorage 的 3 次连错 15 秒退避冷却控制器（关弹窗重开不重置） */
export function usePinCooldown(cooldownKey: string): PinCooldownController {
  const [state, setState] = useState<CooldownState>(() => readCooldownState(cooldownKey));
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setState(readCooldownState(cooldownKey));
    setNowMs(Date.now());
  }, [cooldownKey]);

  const remainMs = Math.max(0, state.untilMs - nowMs);
  const isCoolingDown = remainMs > 0;
  const coolingSec = isCoolingDown ? Math.ceil(remainMs / 1000) : 0;

  useEffect(() => {
    if (!isCoolingDown) {
      if (state.untilMs > 0) {
        const cleared = { fails: 0, untilMs: 0 };
        setState(cleared);
        writeCooldownState(cooldownKey, cleared);
      }
      return;
    }
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 400);
    return () => window.clearInterval(id);
  }, [cooldownKey, isCoolingDown, state.untilMs]);

  const recordFailure = useCallback(() => {
    const current = readCooldownState(cooldownKey);
    const now = Date.now();
    if (current.untilMs > now) {
      setState(current);
      setNowMs(now);
      return {
        locked: true,
        leftTries: 0,
        cooldownSec: Math.ceil((current.untilMs - now) / 1000),
      };
    }
    const nextFails = current.fails + 1;
    if (nextFails >= MAX_PIN_FAILS) {
      const next: CooldownState = { fails: nextFails, untilMs: now + PIN_COOLDOWN_MS };
      setState(next);
      setNowMs(now);
      writeCooldownState(cooldownKey, next);
      triggerHaptic(true, [120, 60, 120]);
      return { locked: true, leftTries: 0, cooldownSec: Math.ceil(PIN_COOLDOWN_MS / 1000) };
    }
    const next: CooldownState = { fails: nextFails, untilMs: 0 };
    setState(next);
    writeCooldownState(cooldownKey, next);
    triggerHaptic(true, 120);
    return { locked: false, leftTries: MAX_PIN_FAILS - nextFails, cooldownSec: 0 };
  }, [cooldownKey]);

  const resetFailures = useCallback(() => {
    const cleared = { fails: 0, untilMs: 0 };
    setState(cleared);
    writeCooldownState(cooldownKey, cleared);
  }, [cooldownKey]);

  return { coolingSec, isCoolingDown, recordFailure, resetFailures };
}

interface NumericPinPadProps {
  value: string;
  dotCount: number;
  errorText: string;
  disabled?: boolean;
  compact?: boolean;
  onChange: (next: string) => void;
}

/** 通用 3×4 纯数字密码输入键盘与圆点指示器 */
export function NumericPinPad({
  value,
  dotCount,
  errorText,
  disabled = false,
  compact = false,
  onChange,
}: NumericPinPadProps) {
  const safeDots = Math.max(4, Math.min(6, dotCount));
  const btnHeight = compact ? 'h-11' : 'h-13';
  const btnRound = compact ? 'rounded-xl' : 'rounded-2xl';
  const dotSize = compact ? 'h-3 w-3' : 'h-3.5 w-3.5';

  const appendDigit = (digit: string) => {
    if (disabled || value.length >= 6) return;
    onChange(value + digit);
  };

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      <div
        className={`flex ${compact ? 'h-12' : 'h-14'} items-center justify-center gap-3 rounded-2xl bg-slate-100 px-4 dark:bg-slate-800`}
      >
        {Array.from({ length: safeDots }).map((_, idx) => (
          <span
            key={idx}
            className={`${dotSize} rounded-full transition ${
              idx < value.length
                ? 'scale-110 bg-blue-700 dark:bg-sky-400'
                : 'border-2 border-slate-300 dark:border-slate-600'
            }`}
          />
        ))}
      </div>

      <div className="min-h-[18px] text-center text-xs font-medium text-rose-600 dark:text-rose-400">
        {errorText}
      </div>

      <div className={`grid grid-cols-3 ${compact ? 'gap-1.5' : 'gap-2'}`}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button
            key={d}
            type="button"
            disabled={disabled}
            onClick={() => appendDigit(d)}
            className={`flex ${btnHeight} items-center justify-center ${btnRound} border border-slate-200 bg-slate-50 ${compact ? 'text-lg' : 'text-xl'} font-bold text-slate-900 transition active:scale-95 active:bg-blue-50 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100`}
          >
            {d}
          </button>
        ))}
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange('')}
          className={`flex ${btnHeight} items-center justify-center ${btnRound} border border-slate-200 bg-slate-100 text-xs font-semibold text-slate-600 active:scale-95 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300`}
        >
          清空
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => appendDigit('0')}
          className={`flex ${btnHeight} items-center justify-center ${btnRound} border border-slate-200 bg-slate-50 ${compact ? 'text-lg' : 'text-xl'} font-bold text-slate-900 transition active:scale-95 active:bg-blue-50 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100`}
        >
          0
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange(value.slice(0, -1))}
          className={`flex ${btnHeight} items-center justify-center ${btnRound} border border-slate-200 bg-slate-100 text-slate-600 active:scale-95 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300`}
          aria-label="退格"
        >
          <Delete className={compact ? 'h-4.5 w-4.5' : 'h-5 w-5'} />
        </button>
      </div>
    </div>
  );
}
