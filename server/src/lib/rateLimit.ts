import type { NextFunction, Request, Response } from 'express';
import { HttpError } from '../services/satellites.ts';

// 아주 단순한 메모리 기반 호출 제한. 외부에 공개한 서버에서 AI 호출 요금이 무한정 나가지 않게 한다.
export interface LimitOptions {
  windowMs: number;
  maxPerKey: number; // IP 하나당
  maxTotal: number; // 전체
  now?: () => number;
}

export function createLimiter({ windowMs, maxPerKey, maxTotal, now = Date.now }: LimitOptions) {
  const hits = new Map<string, number[]>();
  let total: number[] = [];
  const prune = (arr: number[], t: number): number[] => arr.filter((x) => t - x < windowMs);

  // true 면 허용(기록됨), false 면 한도 초과
  function take(key: string): { ok: boolean; reason?: 'key' | 'total' } {
    const t = now();
    total = prune(total, t);
    const mine = prune(hits.get(key) ?? [], t);
    if (total.length >= maxTotal) return { ok: false, reason: 'total' };
    if (mine.length >= maxPerKey) {
      hits.set(key, mine);
      return { ok: false, reason: 'key' };
    }
    mine.push(t);
    total.push(t);
    hits.set(key, mine);
    return { ok: true };
  }

  function middleware(req: Request, _res: Response, next: NextFunction): void {
    const r = take(req.ip ?? 'unknown');
    if (r.ok) return next();
    next(
      new HttpError(
        429,
        r.reason === 'total' ? '지금 AI 질문이 너무 많아요. 잠시 후 다시 시도해주세요' : '질문을 너무 자주 보냈어요. 잠시 후 다시 시도해주세요',
        'RATE_LIMITED',
      ),
    );
  }

  return { take, middleware };
}
