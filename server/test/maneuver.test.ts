import { test } from 'node:test';
import assert from 'node:assert/strict';
import { twoline2satrec } from 'satellite.js';
import { cwDisplacement, requiredDvs, simulateManeuver, LEVEL_THRESHOLD } from '../src/lib/maneuver.ts';
import { computePasses } from '../src/services/passes.ts';
import { demoTle } from '../src/demo/demoData.ts';

const N = (2 * Math.PI) / (93 * 60); // 93분 궤도의 평균운동(rad/s)

test('CW: 1궤도 뒤 along-track 이동 = 3·Δv·2π/n, radial = 0', () => {
  const d = cwDisplacement(0.01, 93 * 60, N);
  const expected = (0.01 / N) * 3 * 2 * Math.PI; // ≈ 167m
  assert.ok(Math.abs(d.alongM - expected) < 0.5, `${d.alongM} vs ${expected}`);
  assert.ok(d.radialM < 1e-6);
});

test('CW: 짧은 시간에는 Δv·t 에 가깝다', () => {
  const d = cwDisplacement(0.05, 60, N);
  assert.ok(Math.abs(d.alongM - 0.05 * 60) < 0.1);
});

test('이동량은 Δv 와 리드타임에 대해 단조 증가한다 (1~6궤도 구간)', () => {
  let prev = 0;
  for (let h = 1.5; h <= 9; h += 1.5) {
    const d = cwDisplacement(0.02, h * 3600, N).totalM;
    assert.ok(d > prev, `h=${h}`);
    prev = d;
  }
  assert.ok(cwDisplacement(0.04, 6 * 3600, N).totalM > cwDisplacement(0.02, 6 * 3600, N).totalM);
});

const base = {
  missDistanceM: 3696,
  relVelocityKmS: 9.5,
  tleAgeDays: 3.2,
  targetObjType: 'ROCKET_BODY',
  leadSec: 6 * 3600,
  meanMotionRadS: N,
};

test('시뮬레이션: worst ≤ typical ≤ best, Δv 를 키우면 점수가 오른다', () => {
  const small = simulateManeuver({ ...base, dvMs: 0.005 });
  const large = simulateManeuver({ ...base, dvMs: 0.2 });
  assert.ok(small.missM.worst <= small.missM.typical && small.missM.typical <= small.missM.best);
  assert.ok(large.after.correctedRiskScore > small.after.correctedRiskScore);
  assert.equal(small.before.riskLevel, 'CRITICAL');
  // 6시간 전에 20cm/s 를 쓰면 이동량이 약 13km → 위급을 벗어난다
  assert.notEqual(large.after.riskLevel, 'CRITICAL');
});

test('필요 Δv 로 시뮬레이션하면 목표 등급 경계에 도달한다 (왕복 검증)', () => {
  const reqs = requiredDvs(base);
  assert.ok(reqs.length > 0);
  for (const r of reqs) {
    const out = simulateManeuver({ ...base, dvMs: r.dvMs });
    const threshold = LEVEL_THRESHOLD[r.level]!;
    assert.ok(Math.abs(out.after.correctedRiskScore - threshold) / threshold < 0.02, `${r.level}: ${out.after.correctedRiskScore} vs ${threshold}`);
  }
  // 더 안전한 등급일수록 더 큰 Δv
  for (let i = 1; i < reqs.length; i++) assert.ok(reqs[i]!.dvMs > reqs[i - 1]!.dvMs);
});

test('이미 안전한 이벤트는 필요 Δv 가 없다', () => {
  assert.deepEqual(requiredDvs({ ...base, missDistanceM: 45000, relVelocityKmS: 1 }), []);
});

test('정의역을 벗어난 miss 는 필요 Δv 를 계산하지 않는다', () => {
  assert.deepEqual(requiredDvs({ ...base, missDistanceM: 0 }), []);
});

test('지상국 패스: 하루 약 3~8회, 패스당 15분 이내, 최대 앙각 ≥ 10°', () => {
  const t = demoTle('25544', { now: new Date('2026-11-17T00:00:00Z'), fresh: true });
  const station = { name: 't', latitude: 35.143889, longitude: 129.034444, heightKm: 0.05 };
  const from = new Date('2026-11-17T00:00:00Z');
  const passes = computePasses(t.line1, t.line2, station, from, new Date(from.getTime() + 86_400_000));
  assert.ok(passes.length >= 3 && passes.length <= 9, `패스 ${passes.length}회`);
  for (const p of passes) {
    const mins = (new Date(p.los).getTime() - new Date(p.aos).getTime()) / 60000;
    assert.ok(mins >= 0 && mins < 15, `패스 길이 ${mins}분`);
    assert.ok(p.maxElDeg >= 10);
  }
  // 평균운동이 합리적인지(주기 90~100분)
  const rec = twoline2satrec(t.line1, t.line2);
  const period = (2 * Math.PI) / rec.no;
  assert.ok(period > 90 && period < 100, `주기 ${period}`);
});
