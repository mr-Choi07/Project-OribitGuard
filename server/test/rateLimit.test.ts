import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLimiter } from '../src/lib/rateLimit.ts';

test('createLimiter: IP당 한도를 넘으면 막고, 시간이 지나면 풀린다', () => {
  let t = 0;
  const l = createLimiter({ windowMs: 1000, maxPerKey: 2, maxTotal: 100, now: () => t });
  assert.equal(l.take('a').ok, true);
  assert.equal(l.take('a').ok, true);
  assert.deepEqual(l.take('a'), { ok: false, reason: 'key' });
  assert.equal(l.take('b').ok, true); // 다른 IP는 영향 없음
  t = 1500;
  assert.equal(l.take('a').ok, true);
});

test('createLimiter: 전체 한도를 넘으면 모든 IP를 막는다', () => {
  let t = 0;
  const l = createLimiter({ windowMs: 1000, maxPerKey: 10, maxTotal: 3, now: () => t });
  l.take('a'); l.take('b'); l.take('c');
  assert.deepEqual(l.take('d'), { ok: false, reason: 'total' });
});
