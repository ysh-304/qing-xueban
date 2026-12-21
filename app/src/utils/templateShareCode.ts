import type { PlanTemplateItem } from '../types/models';

export const TEMPLATE_SHARE_PREFIX = 'QXB-TPL-1:';
const MAX_SHARE_ITEMS = 30;

export interface SharedTemplateDraft {
  name: string;
  category: string;
  description?: string;
  authorLabel?: string;
  items: PlanTemplateItem[];
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const normalized = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const binary = atob(normalized + '='.repeat(padLen));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/** 将学习计划模板编码为纯文本离线分享口令（UTF-8 安全，兼容中文） */
export function encodeTemplateShareCode(
  template: {
    name: string;
    category: string;
    description?: string;
    items: PlanTemplateItem[];
  },
  authorLabel?: string,
): string {
  const cleanName = template.name.trim().slice(0, 30);
  if (!cleanName) {
    throw new Error('模板名称不能为空，无法生成分享口令');
  }
  const cleanItems = template.items
    .map((it) => ({
      t: it.title.trim().slice(0, 40),
      s: it.subjectId?.trim().slice(0, 32) || 'other',
      m: Math.min(240, Math.max(5, Math.round(Number(it.estimatedMinutes) || 25))),
      p: it.microStep?.trim().slice(0, 60) || undefined,
    }))
    .filter((it) => Boolean(it.t))
    .slice(0, MAX_SHARE_ITEMS);
  if (cleanItems.length === 0) {
    throw new Error('模板至少需要包含 1 条有效任务才能生成分享口令');
  }
  const payload = {
    v: 1,
    n: cleanName,
    c: template.category.trim().slice(0, 16) || '日常自习',
    d: (template.description || '').trim().slice(0, 100) || undefined,
    a: authorLabel?.trim().slice(0, 16) || undefined,
    i: cleanItems,
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  return `${TEMPLATE_SHARE_PREFIX}${bytesToBase64Url(jsonBytes)}`;
}

/** 从粘贴文本中提取并解析学习计划模板口令 */
export function decodeTemplateShareCode(rawText: string): SharedTemplateDraft {
  if (rawText.length > 16384) {
    throw new Error('输入内容过长，请仅粘贴模板口令');
  }
  const match = rawText.match(/(?:^|[^A-Za-z0-9_-])QXB-TPL-1:([A-Za-z0-9_-]{1,16384})(?![A-Za-z0-9_-])/);
  if (!match) {
    throw new Error('未识别到有效的轻学伴模板口令（应以 QXB-TPL-1: 开头）');
  }
  let parsed: unknown;
  try {
    const bytes = base64UrlToBytes(match[1]);
    const jsonText = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('模板口令内容已损坏或被截断，请重新复制');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('模板口令结构无效');
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.v !== 1) {
    throw new Error('不支持的模板口令版本，请更新软件后重试');
  }
  const name = typeof obj.n === 'string' ? obj.n.trim().slice(0, 30) : '';
  if (!name) throw new Error('模板口令缺少模板名称');
  const category = typeof obj.c === 'string' && obj.c.trim() ? obj.c.trim().slice(0, 16) : '共享模板';
  const description = typeof obj.d === 'string' ? obj.d.trim().slice(0, 100) : undefined;
  const authorLabel = typeof obj.a === 'string' ? obj.a.trim().slice(0, 16) : undefined;

  if (!Array.isArray(obj.i) || obj.i.length === 0) {
    throw new Error('模板口令中没有任务条目');
  }
  if (obj.i.length > MAX_SHARE_ITEMS) {
    throw new Error(`单个模板最多支持 ${MAX_SHARE_ITEMS} 条任务`);
  }

  const items: PlanTemplateItem[] = obj.i.map((raw) => {
    if (!raw || typeof raw !== 'object') {
      throw new Error('模板口令包含无效的任务条目');
    }
    const r = raw as Record<string, unknown>;
    const title = typeof r.t === 'string' ? r.t.trim().slice(0, 40) : '';
    if (!title) throw new Error('模板口令存在空任务标题');
    const subjectId = typeof r.s === 'string' && r.s.trim() ? r.s.trim().slice(0, 32) : 'other';
    const rawMin = Number(r.m);
    if (!Number.isFinite(rawMin) || rawMin < 5 || rawMin > 240) {
      throw new Error('模板任务预估时长需在 5~240 分钟之间');
    }
    const microStep = typeof r.p === 'string' && r.p.trim() ? r.p.trim().slice(0, 60) : undefined;
    return {
      title,
      subjectId,
      estimatedMinutes: Math.round(rawMin),
      microStep,
    };
  });

  return { name, category, description, authorLabel, items };
}
