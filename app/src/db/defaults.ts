import type {
  AppSettings,
  ExamCountdown,
  PlanTemplate,
  Subject,
} from '../types/models';

export const SUBJECT_COLOR_PRESETS = [
  '#2563EB', // 书院蓝
  '#0891B2', // 青湖蓝
  '#4F46E5', // 靛紫
  '#059669', // 松青绿
  '#D97706', // 暖琥珀
  '#DC2626', // 朱砂红
  '#7C3AED', // 雾紫
  '#DB2777', // 梅红
  '#475569', // 石墨灰
];

export const SUBJECT_ICON_OPTIONS = [
  'Calculator',
  'BookOpen',
  'GraduationCap',
  'FileText',
  'Code2',
  'Sunrise',
  'Layers',
  'Target',
  'PenTool',
  'FlaskConical',
  'Languages',
  'Brain',
] as const;

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalMonthKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function addDaysKey(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return getLocalDateKey(d);
}

export function createDefaultSubjects(now: number = Date.now()): Subject[] {
  return [
    { id: 'math', name: '高数/专业课', color: '#2563EB', icon: 'Calculator', sortOrder: 1, createdAt: now, updatedAt: now, syncStatus: 'local' },
    { id: 'english', name: '英语/四六级', color: '#0891B2', icon: 'Languages', sortOrder: 2, createdAt: now, updatedAt: now, syncStatus: 'local' },
    { id: 'exam', name: '考研/考公', color: '#4F46E5', icon: 'GraduationCap', sortOrder: 3, createdAt: now, updatedAt: now, syncStatus: 'local' },
    { id: 'thesis', name: '论文/大作业', color: '#7C3AED', icon: 'FileText', sortOrder: 4, createdAt: now, updatedAt: now, syncStatus: 'local' },
    { id: 'coding', name: '编程/刷题', color: '#059669', icon: 'Code2', sortOrder: 5, createdAt: now, updatedAt: now, syncStatus: 'local' },
    { id: 'reading', name: '早起/阅读', color: '#D97706', icon: 'Sunrise', sortOrder: 6, createdAt: now, updatedAt: now, syncStatus: 'local' },
    { id: 'other', name: '不分类', color: '#64748B', icon: 'Layers', sortOrder: 99, isDefault: true, createdAt: now, updatedAt: now, syncStatus: 'local' },
  ];
}

export function createBuiltinTemplates(now: number = Date.now()): PlanTemplate[] {
  return [
    {
      id: 'tpl-daily-3h',
      name: '日常自习 3 小时标准节奏',
      category: '日常自习',
      description: '适合课后去图书馆稳扎稳打推进主线科目',
      isBuiltin: true,
      items: [
        { title: '整理今日复习提纲与错题', subjectId: 'math', estimatedMinutes: 25, microStep: '先打开课本和错题本，写出 3 个待解决点' },
        { title: '专业课核心例题精练', subjectId: 'math', estimatedMinutes: 50, microStep: '翻到本节第 1 道例题开始抄条件' },
        { title: '核心词汇与长难句', subjectId: 'english', estimatedMinutes: 35, microStep: '先打开词书过完前 10 个单词' },
        { title: '算法题 / 作业推进', subjectId: 'coding', estimatedMinutes: 50, microStep: '先读懂第 1 题并写出输入输出框架' },
        { title: '睡前复盘与明日清单', subjectId: 'reading', estimatedMinutes: 20, microStep: '打开笔记本写下今天学懂的 1 件事' },
      ],
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'tpl-finals-sprint',
      name: '期末突击全天冲刺',
      category: '期末突击',
      description: '考试周模块化推进重点章节与历年真题',
      isBuiltin: true,
      items: [
        { title: '早间背诵重点概念公式', subjectId: 'math', estimatedMinutes: 45, microStep: '先看目录画出 3 个高频章节' },
        { title: '历年期末试卷模拟', subjectId: 'math', estimatedMinutes: 90, microStep: '定好时间写出试卷第 1 大题' },
        { title: '错题归因与重算', subjectId: 'math', estimatedMinutes: 50, microStep: '挑出最先看懂的 1 道错题重算' },
        { title: '大作业/实验报告收尾', subjectId: 'thesis', estimatedMinutes: 60, microStep: '先补齐报告的标题与图表占位' },
        { title: '易忘考点睡前快过', subjectId: 'reading', estimatedMinutes: 30, microStep: '翻开标记页快速浏览 3 页' },
      ],
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'tpl-cet-daily',
      name: '四六级每日 1.5h 打卡',
      category: '四六级',
      description: '听力、词汇、阅读三线并进，轻松坚持',
      isBuiltin: true,
      items: [
        { title: '高频单词刷词 + 复习', subjectId: 'english', estimatedMinutes: 25, microStep: '先刷完今日前 15 个单词' },
        { title: '真题听力精听与跟读', subjectId: 'english', estimatedMinutes: 30, microStep: '戴好耳机播放第 1 段短对话' },
        { title: '两篇仔细阅读限时练', subjectId: 'english', estimatedMinutes: 25, microStep: '先圈出第 1 篇的 5 道题干关键词' },
        { title: '翻译/作文句型积累', subjectId: 'english', estimatedMinutes: 15, microStep: '抄写并仿写 2 句高级过渡句' },
      ],
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'tpl-kaoyan-mock',
      name: '考研作息模考日',
      category: '考研/考公',
      description: '还原考场时间节奏，高强度输出与复盘',
      isBuiltin: true,
      items: [
        { title: '上午专业课/数学整套模考', subjectId: 'exam', estimatedMinutes: 120, microStep: '铺开答题纸写上考试起止时间' },
        { title: '下午英语真题精析', subjectId: 'english', estimatedMinutes: 60, microStep: '先梳理 1 篇阅读的段落主旨' },
        { title: '政治/行测高频错题复盘', subjectId: 'exam', estimatedMinutes: 50, microStep: '翻开错题本回顾 5 道易混题' },
        { title: '晚间核心知识框架默写', subjectId: 'exam', estimatedMinutes: 45, microStep: '拿一张白纸写出今天章节的总标题' },
      ],
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
  ];
}

export function createDefaultCountdowns(now: number = Date.now()): ExamCountdown[] {
  return [
    {
      id: 'cd-finals',
      title: '期末考试周',
      targetDate: addDaysKey(28),
      color: '#2563EB',
      note: '可点击编辑为你学校的真实考试日期',
      pinned: true,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
    {
      id: 'cd-cet',
      title: '英语四六级',
      targetDate: addDaysKey(75),
      color: '#0891B2',
      note: '每天稳住词汇和听力节奏',
      pinned: false,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'local',
    },
  ];
}

export const DEFAULT_LOCK_MOTTO = '此刻稳住心神，离目标就更近一步';

export const LOCK_MOTTO_PRESETS: string[] = [
  '此刻稳住心神，离目标就更近一步',
  '别刷手机了，你的未来正在等你',
  '再坚持这一轮，今天就能安心休息',
  '顶峰相见，先拿下眼前这道题',
  '少一次分心，多一分上岸底气',
];

export function createDefaultSettings(): AppSettings {
  return {
    id: 'singleton',
    schemaVersion: 1,
    theme: 'system',
    defaultFocusMode: 'pomodoro',
    pomodoroFocusMin: 25,
    pomodoroShortBreakMin: 5,
    pomodoroLongBreakMin: 15,
    dailyGoalMin: 30,
    strictModeDefault: false,
    forceLockDefault: false,
    focusLockPinMode: 'custom',
    focusLockPin: '',
    focusLockMotto: DEFAULT_LOCK_MOTTO,
    focusAllowedApps: [],
    leaveGraceSec: 20,
    soundEnabled: true,
    vibrateEnabled: true,
    protectCardMonthKey: getLocalMonthKey(),
    protectCardsRemaining: 2,
    reliabilityScore: 100,
    multiplayerEnabled: false,
  };
}

export const MICRO_STEP_PRESETS = [
  { title: '翻开教材写完第 1 道例题', subjectId: 'math' },
  { title: '背诵 10 个核心高频单词', subjectId: 'english' },
  { title: '整理桌面并回顾 2 道旧错题', subjectId: 'exam' },
  { title: '写出论文大纲前 3 个小标题', subjectId: 'thesis' },
  { title: '读懂题目并敲完代码输入框架', subjectId: 'coding' },
  { title: '翻开书本安静阅读 3 页', subjectId: 'reading' },
];

export const ABANDON_REASONS = [
  '临时有课或急事',
  '题目难度卡壳想歇一下',
  '没忍住切出去刷手机',
  '身体疲惫/需要补充精力',
  '切换学习计划',
];
