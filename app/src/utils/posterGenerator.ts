import type { ExamCountdown, FocusSession, Subject } from '../types/models';
import { formatDurationZh, getDaysDiffFromToday } from './dateAndStats';

export interface PosterInput {
  scope: 'today' | 'week';
  titleDate: string;
  totalEffectiveSec: number;
  sessionCount: number;
  streakDays: number;
  focusScore: number;
  completedTasks: number;
  pinnedCountdown?: ExamCountdown;
  subjectBreakdown: Array<{ subject: Subject; seconds: number }>;
  reflectionText?: string;
  proofImageBlob?: Blob;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());
  const lines: string[] = [];
  let line = '';
  for (const ch of chars) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line.length > 0) {
      lines.push(line);
      line = ch;
      if (lines.length >= maxLines) break;
    } else {
      line = test;
    }
  }
  if (lines.length < maxLines && line) {
    lines.push(line);
  } else if (lines.length === maxLines && chars.join('').length > lines.join('').length) {
    lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + '…';
  }
  return lines;
}

function loadBlobImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('留痕图片加载失败'));
    };
    img.src = url;
  });
}

export async function generateReviewPoster(input: PosterInput): Promise<Blob> {
  const W = 900;
  const hasPhoto = Boolean(input.proofImageBlob);
  const H = hasPhoto ? 1480 : 1200;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('不支持 Canvas 绘制');

  // 书院蓝青渐变背景
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#0F172A');
  grad.addColorStop(0.45, '#1E3A8A');
  grad.addColorStop(1, '#0E7490');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // 装饰光晕
  const glow = ctx.createRadialGradient(760, 140, 20, 760, 140, 380);
  glow.addColorStop(0, 'rgba(56, 189, 248, 0.28)');
  glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // 顶部抬头
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 42px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('轻学伴', 64, 98);

  ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
  ctx.font = '24px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(input.scope === 'today' ? '今日自律复盘卡' : '本周自律复盘卡', 208, 96);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(226, 232, 240, 0.9)';
  ctx.font = '24px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(input.titleDate, W - 64, 96);
  ctx.textAlign = 'left';

  // 倒计时徽章
  if (input.pinnedCountdown) {
    const diff = getDaysDiffFromToday(input.pinnedCountdown.targetDate);
    const badgeText =
      diff >= 0
        ? `距离「${input.pinnedCountdown.title}」还有 ${diff} 天`
        : `「${input.pinnedCountdown.title}」已完成`;
    ctx.font = 'bold 24px "PingFang SC", "Microsoft YaHei", sans-serif';
    const bw = Math.min(W - 128, ctx.measureText(badgeText).width + 54);
    drawRoundedRect(ctx, 64, 134, bw, 52, 26);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fill();
    ctx.fillStyle = '#FDE68A';
    ctx.fillText(badgeText, 90, 169);
  }

  // 主白色卡片
  const cardTop = 224;
  const cardH = H - 300;
  drawRoundedRect(ctx, 48, cardTop, W - 96, cardH, 36);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.98)';
  ctx.fill();

  // 核心大字专注时长
  ctx.fillStyle = '#64748B';
  ctx.font = '26px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(input.scope === 'today' ? '今日有效专注' : '近 7 日有效专注', 96, cardTop + 82);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 84px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(formatDurationZh(input.totalEffectiveSec), 96, cardTop + 178);

  // 三联指标卡
  const statsY = cardTop + 224;
  const boxW = 228;
  const stats = [
    { label: '专注场次', value: `${input.sessionCount} 次`, color: '#1E3A8A' },
    { label: '连续火苗', value: `${input.streakDays} 天`, color: '#D97706' },
    { label: input.scope === 'today' ? '今日自律分' : '完成任务', value: input.scope === 'today' ? `${input.focusScore} 分` : `${input.completedTasks} 项`, color: '#0891B2' },
  ];
  stats.forEach((item, idx) => {
    const bx = 96 + idx * (boxW + 14);
    drawRoundedRect(ctx, bx, statsY, boxW, 118, 22);
    ctx.fillStyle = '#F1F5F9';
    ctx.fill();
    ctx.fillStyle = '#64748B';
    ctx.font = '22px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(item.label, bx + 24, statsY + 44);
    ctx.fillStyle = item.color;
    ctx.font = 'bold 40px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(item.value, bx + 24, statsY + 92);
  });

  // 科目投入分布
  let curY = statsY + 178;
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 28px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('科目投入分布', 96, curY);
  curY += 32;

  const topList = input.subjectBreakdown.filter((s) => s.seconds > 0).slice(0, 4);
  const sumSec = Math.max(1, topList.reduce((a, b) => a + b.seconds, 0));
  if (topList.length === 0) {
    ctx.fillStyle = '#94A3B8';
    ctx.font = '24px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('暂未产生已完成的专注记录，先开启 5 分钟微起步吧', 96, curY + 34);
    curY += 90;
  } else {
    for (const item of topList) {
      const pct = Math.round((item.seconds / sumSec) * 100);
      ctx.fillStyle = '#334155';
      ctx.font = '24px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(item.subject.name, 96, curY + 26);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#64748B';
      ctx.fillText(`${formatDurationZh(item.seconds)} · ${pct}%`, W - 96, curY + 26);
      ctx.textAlign = 'left';

      drawRoundedRect(ctx, 96, curY + 42, W - 192, 18, 9);
      ctx.fillStyle = '#E2E8F0';
      ctx.fill();

      const fillW = Math.max(18, Math.round(((W - 192) * item.seconds) / sumSec));
      drawRoundedRect(ctx, 96, curY + 42, fillW, 18, 9);
      ctx.fillStyle = item.subject.color || '#2563EB';
      ctx.fill();

      curY += 80;
    }
  }

  // 精选学习心得
  const quoteText = input.reflectionText?.trim() || '慢一点没关系，只要今天比昨天多专注了一小步。';
  curY += 20;
  drawRoundedRect(ctx, 96, curY, W - 192, 148, 24);
  ctx.fillStyle = '#EFF6FF';
  ctx.fill();
  ctx.fillStyle = '#1E3A8A';
  ctx.font = '24px "PingFang SC", "Microsoft YaHei", sans-serif';
  const lines = wrapTextLines(ctx, `“${quoteText}”`, W - 264, 3);
  lines.forEach((line, idx) => {
    ctx.fillText(line, 132, curY + 52 + idx * 38);
  });
  curY += 180;

  // 可选拼入最新留痕照片
  if (input.proofImageBlob) {
    try {
      const img = await loadBlobImage(input.proofImageBlob);
      const pw = W - 192;
      const ph = 290;
      ctx.save();
      drawRoundedRect(ctx, 96, curY, pw, ph, 24);
      ctx.clip();
      const imgRatio = img.width / img.height;
      const boxRatio = pw / ph;
      let sx = 0, sy = 0, sw = img.width, sh = img.height;
      if (imgRatio > boxRatio) {
        sw = img.height * boxRatio;
        sx = (img.width - sw) / 2;
      } else {
        sh = img.width / boxRatio;
        sy = (img.height - sh) / 2;
      }
      ctx.drawImage(img, sx, sy, sw, sh, 96, curY, pw, ph);
      ctx.restore();
    } catch {
      // 图片失败不影响海报导出
    }
  }

  // 底部落款
  ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.font = '22px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('轻学伴 · 安静自律，陪你走过每一段备考路', W / 2, H - 30);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      canvas.width = 0;
      canvas.height = 0;
      if (blob) resolve(blob);
      else reject(new Error('海报生成失败'));
    }, 'image/png');
  });
}

export function buildSubjectBreakdown(
  sessions: FocusSession[],
  subjects: Subject[],
): Array<{ subject: Subject; seconds: number }> {
  const secMap = new Map<string, number>();
  for (const s of sessions) {
    if (s.status !== 'completed') continue;
    secMap.set(s.subjectId, (secMap.get(s.subjectId) ?? 0) + s.effectiveDurationSec);
  }
  const subMap = new Map<string, Subject>();
  for (const sub of subjects) subMap.set(sub.id, sub);

  return Array.from(secMap.entries())
    .map(([id, seconds]) => ({
      subject:
        subMap.get(id) ??
        ({
          id: 'other',
          name: '其他',
          color: '#64748B',
          icon: 'Layers',
          sortOrder: 99,
          createdAt: 0,
          updatedAt: 0,
        } satisfies Subject),
      seconds,
    }))
    .sort((a, b) => b.seconds - a.seconds);
}
