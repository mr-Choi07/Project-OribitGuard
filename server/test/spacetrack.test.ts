import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Budget, SpaceTrackError, cached, clearCacheForTests, dedupeCdms, inferRangeUnit, mapObjType, parseUtc } from '../src/services/spacetrack.ts';
import { closeApproachAt } from '../src/services/orbit.ts';
import { demoTle } from '../src/demo/demoData.ts';
import { assessRisk } from '../src/lib/risk.ts';

test('TCA 파싱: 공백 구분 / ISO / 타임존 없음은 모두 UTC', () => {
  assert.equal(parseUtc('2026-11-24 12:34:56.789000'), '2026-11-24T12:34:56.789Z');
  assert.equal(parseUtc('2026-11-24T12:34:56Z'), '2026-11-24T12:34:56.000Z');
  assert.equal(parseUtc('2026-11-24T21:34:56+09:00'), '2026-11-24T12:34:56.000Z');
  assert.equal(parseUtc(''), null);
  assert.equal(parseUtc('garbage'), null);
  assert.equal(parseUtc(undefined), null);
});

test('객체 유형 매핑: 값 목록이 불확실해도 이름으로 보정한다', () => {
  assert.equal(mapObjType('PAYLOAD'), 'PAYLOAD');
  assert.equal(mapObjType('DEBRIS'), 'DEBRIS');
  assert.equal(mapObjType('ROCKET BODY'), 'ROCKET_BODY');
  assert.equal(mapObjType('UNKNOWN', 'COSMOS 2251 DEB'), 'DEBRIS');
  assert.equal(mapObjType('TBA', 'SL-16 R/B'), 'ROCKET_BODY');
  assert.equal(mapObjType('UNKNOWN', 'SOMETHING'), 'DEBRIS'); // 모르면 보수적으로 비활동체 규칙
  assert.equal(mapObjType('', ''), 'DEBRIS');
});

test('CDM 중복 제거: 쌍(순서 무관)·TCA ±1시간 묶음에서 최신 CDM_ID 만 남긴다', () => {
  const rows = [
    { CDM_ID: 1, TCA: '2026-11-25 10:00:00', SAT_1_ID: 25544, SAT_2_ID: 99 },
    { CDM_ID: 5, TCA: '2026-11-25 10:20:00', SAT_1_ID: 99, SAT_2_ID: 25544 }, // 같은 이벤트의 갱신본(순서 반대, TCA 이동)
    { CDM_ID: 3, TCA: '2026-11-27 04:00:00', SAT_1_ID: 25544, SAT_2_ID: 99 }, // 같은 쌍의 다른 이벤트
    { CDM_ID: 4, TCA: '2026-11-25 10:00:00', SAT_1_ID: 25544, SAT_2_ID: 77 }, // 다른 쌍
  ];
  const out = dedupeCdms(rows).map((r) => r.CDM_ID).sort();
  assert.deepEqual(out, [3, 4, 5]);
});

test('MIN_RNG 단위 판별: SGP4 거리와 비교해 km / m 를 가려낸다', () => {
  const km = [0.5, 2.1, 3.3, 8, 12].map((d) => ({ min: d * 1.1, sgp4Km: d }));
  assert.equal(inferRangeUnit(km), 'km');
  const m = [0.5, 2.1, 3.3, 8, 12].map((d) => ({ min: d * 1000 * 0.9, sgp4Km: d }));
  assert.equal(inferRangeUnit(m), 'm');
  assert.equal(inferRangeUnit([{ min: 5, sgp4Km: 5 }]), 'km'); // 표본 부족 → 기본 km
});

test('예산: 최소 간격, 시간당 한도, 쿨다운', () => {
  let t = 1_000_000;
  const b = new Budget({ minGapMs: 3000, perMinute: 3, perHour: 5, cooldownMs: 600_000 }, () => t);
  assert.equal(b.reserve(), 0);
  assert.equal(b.reserve(), 3000); // 직전 호출 직후면 3초 대기
  t += 10_000;
  b.reserve();
  // 분당 3회 도달 → 다음 슬롯은 첫 호출 후 60초
  assert.ok(b.reserve() >= 40_000);
  t += 120_000;
  b.reserve();
  assert.throws(() => b.reserve(), (e: unknown) => e instanceof SpaceTrackError && e.code === 'RATE_LIMIT'); // 시간당 5회 초과
  const c = new Budget({ minGapMs: 0, perMinute: 10, perHour: 100, cooldownMs: 600_000 }, () => t);
  c.trip();
  assert.throws(() => c.reserve(), /쿨다운/);
  t += 601_000;
  assert.equal(c.reserve(), 0); // 쿨다운 끝
});

test('캐시: TTL 안에서는 네트워크를 쓰지 않고, 한도 초과 시 오래된 캐시를 돌려준다', async () => {
  clearCacheForTests();
  let now = 0;
  let calls = 0;
  const loader = async (): Promise<string> => {
    calls++;
    return `v${calls}`;
  };
  assert.deepEqual(await cached('k', 1000, loader, () => now), { data: 'v1', stale: false });
  now = 500;
  assert.deepEqual(await cached('k', 1000, loader, () => now), { data: 'v1', stale: false });
  assert.equal(calls, 1);
  now = 2000; // 만료 → 새로 가져옴
  assert.deepEqual(await cached('k', 1000, loader, () => now), { data: 'v2', stale: false });
  now = 4000; // 만료 + 한도 초과 → 오래된 캐시 사용
  const limited = async (): Promise<string> => {
    throw new SpaceTrackError('RATE_LIMIT', 'x');
  };
  assert.deepEqual(await cached('k', 1000, limited, () => now), { data: 'v2', stale: true });
  // 캐시가 없는데 인증 오류면 그대로 전달
  await assert.rejects(
    cached('new', 1000, async () => {
      throw new SpaceTrackError('AUTH', 'no');
    }, () => now),
    /no/,
  );
});

test('SGP4 근접 지표: 상대속도는 LEO 범위(0~16km/s), 같은 물체면 0', () => {
  const t = new Date('2026-11-24T00:00:00Z');
  const a = demoTle('25544', { now: t, fresh: true });
  const b = demoTle('53495', { now: t, fresh: true });
  const m = closeApproachAt([a.line1, a.line2], [b.line1, b.line2], t);
  assert.ok(m && m.relSpeedKmS >= 0 && m.relSpeedKmS < 16, JSON.stringify(m));
  assert.ok(m!.distKm > 0 && m!.distKm < 14000);
  const same = closeApproachAt([a.line1, a.line2], [a.line1, a.line2], t)!;
  assert.ok(same.distKm < 1e-6 && same.relSpeedKmS < 1e-9);
});

test('상대속도 미상(-1)은 위험도 엔진이 Fail-safe 로 처리한다', () => {
  const known = assessRisk({ missDistanceM: 30000, tleAgeDays: 0, relVelocityKmS: 0, targetObjType: 'PAYLOAD' });
  const unknown = assessRisk({ missDistanceM: 30000, tleAgeDays: 0, relVelocityKmS: -1, targetObjType: 'PAYLOAD' });
  assert.equal(known.riskLevel, 'SAFE');
  assert.equal(unknown.failSafe, true);
  assert.ok(unknown.correctedRiskScore < known.correctedRiskScore); // 속도 계수 최댓값 적용
  assert.notEqual(unknown.riskLevel, 'SAFE');
});
