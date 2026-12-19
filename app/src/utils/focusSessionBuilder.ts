import type { FocusMode, FocusSession } from '../types/models';
import { generateId } from '../db/imageStore';
import { getLocalDateKey } from './dateAndStats';

export interface BuildFocusSessionInput {
  mode: FocusMode;
  taskId?: string;
  taskTitle: string;
  subjectId: string;
  targetDurationSec: number;
  effectiveDurationSec: number;
  startedAt: number;
  endedAt: number;
  pausedTotalSec: number;
  strictMode: boolean;
  distractionCount: number;
  distractionTotalSec: number;
  status: 'completed' | 'abandoned';
  abandonReason?: string;
  reflection?: string;
  proofImageId?: string;
}

/** 统一构造专注记录实体，消除各结束分支中的重复对象拼装 */
export function buildFocusSessionRecord(
  input: BuildFocusSessionInput,
  now: number = Date.now(),
): FocusSession {
  return {
    id: generateId('ses'),
    uuid: generateId('uuid'),
    taskId: input.taskId,
    taskTitleSnapshot: input.taskTitle,
    subjectId: input.subjectId,
    dateKey: getLocalDateKey(new Date(input.startedAt)),
    mode: input.mode,
    targetDurationSec: input.targetDurationSec,
    effectiveDurationSec: input.effectiveDurationSec,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    pausedTotalSec: input.pausedTotalSec,
    strictMode: input.strictMode,
    distractionCount: input.distractionCount,
    distractionTotalSec: input.distractionTotalSec,
    status: input.status,
    abandonReason: input.abandonReason,
    reflection: input.reflection?.trim() || undefined,
    proofImageId: input.proofImageId,
    createdAt: now,
    updatedAt: now,
    syncStatus: 'local',
    peerReviewStatus: 'none',
  };
}
