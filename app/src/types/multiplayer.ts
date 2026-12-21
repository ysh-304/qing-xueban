import type { PlanTemplateItem } from './models';

export type PresenceStatus = 'idle' | 'focusing' | 'paused' | 'break';

export type InteractionKind = 'nudge' | 'cheer' | 'coffee';

export type UnlockAction = 'pause' | 'finish' | 'abandon' | 'leave_room';

export type UnlockRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled' | 'expired';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export type RoomFocusMode = 'pomodoro' | 'countdown' | 'stopwatch' | 'micro5';

export interface RoomFocusConfig {
  mode: RoomFocusMode;
  durationMin: number;
  strictMode: boolean;
  forceLock: boolean;
  leaveGraceSec: number;
  taskTitle: string;
}

export interface RoomActiveRound extends RoomFocusConfig {
  id: string;
  targetDurationSec: number;
  startedAt: number;
  endsAt: number | null;
  startedBy: string;
}

export interface MultiplayerUser {
  id: string;
  nickname: string;
  avatarColor: string;
  createdAt: number;
  updatedAt: number;
}

export interface MemberPresence {
  status: PresenceStatus;
  taskTitle: string;
  subjectName: string;
  subjectColor: string;
  startedAt: number | null;
  targetDurationSec: number;
  strictMode: boolean;
  forceLock: boolean;
  forceLockEnabled: boolean;
  leaveGraceSec: number;
  allowedAppNames: string[];
  todayMinutes: number;
  todayScore: number;
  todayTasksDone: number;
  weekMinutes: number;
  streakDays: number;
  updatedAt: number;
}

export interface RoomInfo {
  code: string;
  name: string;
  ownerId: string;
  maxMembers: number;
  weeklyGoalMin: number;
  focusConfig?: RoomFocusConfig;
  activeRound?: RoomActiveRound | null;
  createdAt: number;
  updatedAt: number;
}

export interface RoomMemberView {
  userId: string;
  nickname: string;
  avatarColor: string;
  role: 'owner' | 'member';
  joinedAt: number;
  online: boolean;
  presence: MemberPresence;
}

export interface RoomInteraction {
  id: string;
  roomCode: string;
  fromUserId: string;
  fromNickname: string;
  fromAvatarColor: string;
  toUserId: string | null;
  toNickname: string | null;
  kind: InteractionKind;
  message: string;
  createdAt: number;
}

export interface RoomSharedTemplate {
  id: string;
  roomCode: string;
  authorId: string;
  authorNickname: string;
  name: string;
  category: string;
  description: string;
  items: PlanTemplateItem[];
  createdAt: number;
}

export interface RoomSnapshot {
  room: RoomInfo;
  weekKey: string;
  teamTodayMinutes: number;
  teamWeekMinutes: number;
  members: RoomMemberView[];
  interactions: RoomInteraction[];
  templates: RoomSharedTemplate[];
  serverTime: number;
}

export interface PresenceReportPayload {
  status: PresenceStatus;
  taskTitle: string;
  subjectName: string;
  subjectColor: string;
  startedAt: number | null;
  targetDurationSec: number;
  strictMode: boolean;
  forceLock: boolean;
  forceLockEnabled: boolean;
  leaveGraceSec: number;
  allowedAppNames: string[];
  todayMinutes: number;
  todayScore: number;
  todayTasksDone: number;
  weekKey: string;
  weekMinutes: number;
  streakDays: number;
}

export interface UnlockRequest {
  id: string;
  roomCode: string;
  requesterId: string;
  requesterNickname: string;
  requesterAvatarColor: string;
  targetUserId: string;
  targetNickname: string;
  action: UnlockAction;
  sessionId: string;
  reason: string;
  status: UnlockRequestStatus;
  createdAt: number;
  expiresAt: number;
  resolvedAt: number | null;
}

export type WsServerMessage =
  | { type: 'connected'; serverTime: number }
  | { type: 'pong'; serverTime: number }
  | { type: 'room_snapshot'; snapshot: RoomSnapshot }
  | { type: 'interaction'; interaction: RoomInteraction }
  | { type: 'unlock_request'; request: UnlockRequest }
  | { type: 'unlock_resolved'; request: UnlockRequest }
  | { type: 'unlock_sync'; requests: UnlockRequest[] }
  | { type: 'group_focus_started'; round: RoomActiveRound; snapshot: RoomSnapshot }
  | { type: 'group_focus_stopped'; roundId: string | null; snapshot: RoomSnapshot }
  | { type: 'room_closed'; roomCode: string; closedByUserId: string; closedByNickname: string }
  | { type: 'kicked'; roomCode: string };
