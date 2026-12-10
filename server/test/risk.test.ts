import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assessRisk,
  levelForScore,
  relVelFactor,
  uncertaintyFactor,
} from '../src/lib/risk.ts';

test('불확실성 계수: 객체유형별 차등과 상한', () => {
  assert.equal(uncertaintyFactor(0, 'PAYLOAD'), 1);
  assert.equal(uncertaintyFactor(3.5, 'PAYLOAD'), 1.5);
  assert.equal(uncertaintyFactor(14, 'PAYLOAD'), 2.0);
  assert.equal(uncertaintyFactor(30, 'PAYLOAD'), 2.0);
  assert.equal(uncertaintyFactor(2, 'DEBRIS'), 1.5);
  assert.equal(uncertaintyFactor(8, 'ROCKET_BODY'), 3.0);
  assert.equal(uncertaintyFactor(30, 'DEBRIS'), 3.0);
  // 같은 경과일수면 비활동체가 더 크다
  assert.ok(uncertaintyFactor(4, 'DEBRIS')! > uncertaintyFactor(4, 'PAYLOAD')!);
});

test('상대속도 계수: 1 + v/10, 최대 2.0', () => {
  assert.equal(relVelFactor(0), 1);
  assert.equal(relVelFactor(5), 1.5);
  assert.equal(relVelFactor(10), 2);
  assert.equal(relVelFactor(15), 2);
  assert.equal(relVelFactor(-1), null);
});

test('등급 경계: 하한 포함, 상한 미포함', () => {
  assert.equal(levelForScore(0), 'CRITICAL');
  assert.equal(levelForScore(1.999), 'CRITICAL');
  assert.equal(levelForScore(2), 'HIGH');
  assert.equal(levelForScore(5), 'MEDIUM');
  assert.equal(levelForScore(10), 'LOW');
  assert.equal(levelForScore(20), 'SAFE');
  assert.equal(levelForScore(49), 'SAFE');
});

test('보정 계산: 거리 ÷ (UF × RVF)', () => {
  // 30km, PAYLOAD 0일, 0km/s → 30 → SAFE
  let r = assessRisk({ missDistanceM: 30000, tleAgeDays: 0, relVelocityKmS: 0, targetObjType: 'PAYLOAD' });
  assert.equal(r.correctedRiskScore, 30);
  assert.equal(r.riskLevel, 'SAFE');

  // 같은 30km라도 오래된 잔해 + 고속 → 30 / (3 × 2) = 5 → MEDIUM
  r = assessRisk({ missDistanceM: 30000, tleAgeDays: 10, relVelocityKmS: 14, targetObjType: 'DEBRIS' });
  assert.equal(r.uncertaintyFactor, 3);
  assert.equal(r.relVelFactor, 2);
  assert.equal(r.correctedRiskScore, 5);
  assert.equal(r.riskLevel, 'MEDIUM');

  // 1.2km, PAYLOAD 3.5일, 5km/s → 1.2 / (1.5 × 1.5) = 0.533 → CRITICAL
  r = assessRisk({ missDistanceM: 1200, tleAgeDays: 3.5, relVelocityKmS: 5, targetObjType: 'PAYLOAD' });
  assert.equal(r.correctedRiskScore, 0.533);
  assert.equal(r.riskLevel, 'CRITICAL');
  assert.equal(r.dataError, false);
});

test('정의역 이탈은 데이터 오류 + Fail-safe', () => {
  for (const d of [0, -5, 50001, NaN]) {
    const r = assessRisk({ missDistanceM: d, tleAgeDays: 1, relVelocityKmS: 7, targetObjType: 'PAYLOAD' });
    assert.equal(r.dataError, true, `d=${d}`);
    assert.equal(r.riskLevel, 'HIGH');
  }
  const edge = assessRisk({ missDistanceM: 50000, tleAgeDays: 0, relVelocityKmS: 0, targetObjType: 'PAYLOAD' });
  assert.equal(edge.dataError, false);
});

test('계수 계산 실패 시 최댓값 적용 후 한 단계 상향', () => {
  // 40km, 경과일수 없음 → PAYLOAD max 2.0, 속도 0 → 20 → SAFE → 상향 LOW
  const r = assessRisk({ missDistanceM: 40000, tleAgeDays: undefined, relVelocityKmS: 0, targetObjType: 'PAYLOAD' });
  assert.equal(r.failSafe, true);
  assert.equal(r.uncertaintyFactor, 2);
  assert.equal(r.riskLevel, 'LOW');
});

test('미확인 객체유형은 비활동체 규칙', () => {
  const r = assessRisk({ missDistanceM: 10000, tleAgeDays: 4, relVelocityKmS: 0, targetObjType: 'UNKNOWN' });
  assert.equal(r.uncertaintyFactor, 2);
});
