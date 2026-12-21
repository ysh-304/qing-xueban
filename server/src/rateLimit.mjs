import { ApiError } from './protocol.mjs';

const DEFAULT_RULES = {
  register: { limit: 20, windowMs: 10 * 60_000 },
  roomWrite: { limit: 30, windowMs: 60_000 },
  general: { limit: 180, windowMs: 60_000 },
};

/** 轻量内存滑动窗口 IP 限流器（零外部依赖） */
export class IpRateLimiter {
  constructor(options = {}) {
    this.enabled = options.enabled !== false;
    this.trustProxy = Boolean(options.trustProxy);
    this.maxBuckets = Number.isFinite(options.maxBuckets) && options.maxBuckets > 0 ? options.maxBuckets : 20_000;
    this.rules = { ...DEFAULT_RULES, ...(options.rules || {}) };
    this.buckets = new Map();

    this.cleanupTimer = setInterval(() => this.prune(), 60_000);
    this.cleanupTimer.unref?.();
  }

  getClientIp(req) {
    if (this.trustProxy) {
      const fwd = req.headers?.['x-forwarded-for'];
      if (typeof fwd === 'string' && fwd.trim()) {
        return fwd.split(',')[0].trim();
      }
    }
    return req.socket?.remoteAddress || 'unknown';
  }

  consume(req, bucketName = 'general') {
    if (!this.enabled) return;
    const rule = this.rules[bucketName] || this.rules.general;
    const ip = this.getClientIp(req);
    const key = `${bucketName}:${ip}`;
    const now = Date.now();
    const cutoff = now - rule.windowMs;

    let list = this.buckets.get(key);
    if (!list) {
      if (this.buckets.size >= this.maxBuckets) {
        this.prune(now);
        if (this.buckets.size >= this.maxBuckets) {
          const oldestKey = this.buckets.keys().next().value;
          if (oldestKey !== undefined) this.buckets.delete(oldestKey);
        }
      }
      list = [];
      this.buckets.set(key, list);
    }
    while (list.length > 0 && list[0] <= cutoff) {
      list.shift();
    }
    if (list.length >= rule.limit) {
      const retryAfterSec = Math.max(1, Math.ceil((list[0] + rule.windowMs - now) / 1000));
      throw new ApiError(429, `请求过于频繁，请 ${retryAfterSec} 秒后再试`, { retryAfterSec });
    }
    list.push(now);
  }

  prune(now = Date.now()) {
    const maxWindowMs = Math.max(...Object.values(this.rules).map((r) => r.windowMs));
    const cutoff = now - maxWindowMs;
    for (const [key, list] of this.buckets.entries()) {
      while (list.length > 0 && list[0] <= cutoff) {
        list.shift();
      }
      if (list.length === 0) this.buckets.delete(key);
    }
  }

  close() {
    clearInterval(this.cleanupTimer);
    this.buckets.clear();
  }
}
