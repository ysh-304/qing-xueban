/** 同步状态（V2 联机预留） */
export type SyncStatus = 'local' | 'pending' | 'synced' | 'conflict';

/** 互审验收状态（V2 搭子验收预留） */
export type PeerReviewStatus = 'none' | 'pending' | 'approved' | 'rejected';

/** 计时模式 */
export type FocusMode = 'pomodoro' | 'stopwatch' | 'countdown' | 'micro5' | 'manual';

/** 主题偏好 */
export type ThemeMode = 'light' | 'dark' | 'system';

/** 强制锁机期间允许使用的应用条目 */
export interface AllowedAppItem {
  packageName: string;
  appName: string;
}

/** 科目/标签 */
export interface Subject {
  id: string;
  name: string;
  color: string;
  icon: string;
  sortOrder: number;
  isDefault?: boolean;
  createdAt: number;
  updatedAt: number;
  // [V2 预留]
  syncStatus?: SyncStatus;
}

/** 学习待办任务 */
export interface StudyTask {
  id: string;
  title: string;
  subjectId: string;
  dateKey: string; // YYYY-MM-DD
  estimatedMinutes: number;
  microStep?: string;
  note?: string;
  priority: 'low' | 'medium' | 'high';
  completed: boolean;
  completedAt?: number;
  repeatDaily?: boolean;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
  // [V2 预留]
  uuid?: string;
  sourceTemplateId?: string;
  syncStatus?: SyncStatus;
}

/** 单次专注记录 */
export interface FocusSession {
  id: string;
  taskId?: string;
  taskTitleSnapshot: string;
  subjectId: string;
  dateKey: string;
  mode: FocusMode;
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
  createdAt: number;
  updatedAt: number;
  // [V2 预留]
  uuid?: string;
  syncStatus?: SyncStatus;
  peerReviewStatus?: PeerReviewStatus;
  peerReviewerId?: string;
  peerComment?: string;
  peerReviewedAt?: number;
  remoteProofUrl?: string;
}

/** 考试/目标倒计时 */
export interface ExamCountdown {
  id: string;
  title: string;
  targetDate: string; // YYYY-MM-DD
  color: string;
  note?: string;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  // [V2 预留]
  syncStatus?: SyncStatus;
}

/** 模板任务条目 */
export interface PlanTemplateItem {
  title: string;
  subjectId: string;
  estimatedMinutes: number;
  microStep?: string;
}

/** 可复用学习计划模板 */
export interface PlanTemplate {
  id: string;
  name: string;
  category: string;
  description?: string;
  isBuiltin: boolean;
  items: PlanTemplateItem[];
  createdAt: number;
  updatedAt: number;
  // [V2 预留]
  shareCode?: string;
  authorLabel?: string;
  syncStatus?: SyncStatus;
}

/** 每日汇总与自律分缓存 */
export interface DailySummary {
  dateKey: string;
  totalEffectiveSec: number;
  completedSessions: number;
  completedTasks: number;
  distractionCount: number;
  focusScore: number;
  goalMet: boolean;
  protectedByCard: boolean;
  updatedAt: number;
  // [V2 预留]
  syncStatus?: SyncStatus;
}

/** 独立图片 Blob 存储记录 */
export interface ProofImageRecord {
  id: string;
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  createdAt: number;
}

/** 全局设置 */
export interface AppSettings {
  id: 'singleton';
  schemaVersion: number;
  theme: ThemeMode;
  defaultFocusMode: FocusMode;
  pomodoroFocusMin: number;
  pomodoroShortBreakMin: number;
  pomodoroLongBreakMin: number;
  customFocusMinutes?: number;
  dailyGoalMin: number;
  strictModeDefault: boolean;
  forceLockDefault?: boolean;
  focusLockPinMode?: 'custom' | 'random';
  focusLockPin?: string;
  focusLockMotto?: string;
  focusAllowedApps?: AllowedAppItem[];
  leaveGraceSec: number;
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  protectCardMonthKey: string;
  protectCardsRemaining: number;
  // [V2 预留]
  userId?: string;
  displayName?: string;
  reliabilityScore?: number;
  activePartnerCode?: string;
  multiplayerEnabled?: boolean;
  multiplayerServerUrl?: string;
  multiplayerToken?: string;
  multiplayerRoomCode?: string;
  multiplayerRoomRole?: 'owner' | 'member' | '';
  multiplayerRoomMemberCount?: number;
  multiplayerAvatarColor?: string;
}

/** 进行中的专注会话持久化状态（防止锁屏或杀后台丢失） */
export interface ActiveFocusState {
  sessionId: string;
  phase: 'focus' | 'break';
  mode: FocusMode;
  taskId?: string;
  taskTitle: string;
  subjectId: string;
  targetDurationSec: number; // 0 表示正计时
  startedAt: number; // 本次会话首次开始时间
  segmentStartedAt: number | null; // 当前连续运行段开始时间戳，暂停时为 null
  accumulatedMs: number; // 之前各运行段累计有效毫秒
  pausedTotalMs: number;
  pauseStartedAt: number | null;
  strictMode: boolean;
  forceLock?: boolean;
  coopLockRequired?: boolean;
  groupRoundId?: string;
  activeLockPin?: string;
  activeLockPinMode?: 'custom' | 'random';
  lockMotto?: string;
  allowedApps?: AllowedAppItem[];
  leaveGraceSec: number;
  distractionCount: number;
  distractionTotalMs: number;
  lastLeftAppAt: number | null;
  isRunning: boolean;
  completedPomodoroRound: number;
  sourceMicroStep?: string;
}

/** 专注结束待保存草稿 */
export interface FocusFinishDraft {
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
  recommendedBreakMin?: number;
}

/** 备份文件结构 */
export interface BackupPayload {
  app: 'qingxueban';
  schemaVersion: number;
  exportedAt: string;
  data: {
    subjects: Subject[];
    tasks: StudyTask[];
    sessions: FocusSession[];
    countdowns: ExamCountdown[];
    templates: PlanTemplate[];
    dailySummaries: DailySummary[];
    settings: AppSettings;
    images?: Array<{
      id: string;
      mimeType: string;
      width: number;
      height: number;
      createdAt: number;
      dataUrl: string;
    }>;
  };
}

/** 存储占用统计 */
export interface StorageStats {
  dataBytesEstimate: number;
  imageBytes: number;
  imageCount: number;
  sessionCount: number;
  taskCount: number;
}
