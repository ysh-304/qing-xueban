import type { PlanTemplateItem } from './models';

export type PresenceStatus = 'idle' | 'focusing' | 'paused' | 'break';

export type InteractionKind = 'nudge' | 'cheer' | 'coffee';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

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
  todayMinutes: number;
  todayScore: number;
  todayTasksDone: number;
  weekKey: string;
  weekMinutes: number;
  streakDays: number;
}

export type WsServerMessage =
  | { type: 'connected'; serverTime: number }
  | { type: 'pong'; serverTime: number }
  | { type: 'room_snapshot'; snapshot: RoomSnapshot }
  | { type: 'interaction'; interaction: RoomInteraction }
  | { type: 'kicked'; roomCode: string };
