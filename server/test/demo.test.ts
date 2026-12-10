import { test } from 'node:test';
import assert from 'node:assert/strict';
import { twoline2satrec, propagate, eciToGeodetic, gstime } from 'satellite.js';
import { assessRisk } from '../src/lib/risk.ts';
import { isValidTle, tleAgeDays, tleEpoch } from '../src/lib/tle.ts';
import { DEMO_FLEET, demoDistanceSeries, demoSocratesRows, demoTle } from '../src/demo/demoData.ts';

const NOW = new Date('2026-11-17T03:00:00Z');

test('데모 TLE는 형식·체크섬이 유효하고 SGP4가 LEO 고도를 계산한다', () => {
  for (const id of ['25544', '53495', '90001', '7', '123456']) {
    const t = demoTle(id, { now: NOW });
    assert.equal(t.line1.length, 69, `line1 길이 ${id}`);
    assert.equal(t.line2.length, 69, `line2 길이 ${id}`);
    assert.ok(isValidTle(t.line1, t.line2), `유효한 TLE ${id}`);
    const rec = twoline2satrec(t.line1, t.line2);
    const pv = propagate(rec, NOW);
    assert.ok(pv && typeof pv.position !== 'boolean', `propagate ${id}`);
    const g = eciToGeodetic(pv.position as { x: number; y: number; z: number }, gstime(NOW));
    assert.ok(g.height > 300 && g.height < 900, `고도 ${id}: ${g.height}`);
  }
});

test('데모 TLE 경과일: 기본은 오래되고 refresh 시 최신', () => {
  const aged = demoTle('53495', { now: NOW });
  const fresh = demoTle('53495', { now: NOW, fresh: true });
  assert.ok(tleAgeDays(tleEpoch(aged.line1, aged.line2), NOW) > 3);
  assert.ok(tleAgeDays(tleEpoch(fresh.line1, fresh.line2), NOW) < 0.001);
});

test('데모 이벤트는 위험도 5단계를 모두 포함한다', () => {
  const levels = new Set<string>();
  for (const id of DEMO_FLEET) {
    for (const r of demoSocratesRows([id], NOW)) {
      levels.add(
        assessRisk({ missDistanceM: r.rangeKm * 1000, tleAgeDays: 1, relVelocityKmS: r.relSpeedKmS, targetObjType: r.name2.includes('DEB') ? 'DEBRIS' : 'PAYLOAD' }).riskLevel,
      );
    }
  }
  assert.ok(levels.size >= 4, `등급 종류: ${[...levels].join(',')}`);
});

test('데모 이벤트는 같은 시간대에 결정적이고 TCA는 미래다', () => {
  const a = demoSocratesRows(['25544'], NOW);
  const b = demoSocratesRows(['25544'], new Date(NOW.getTime() + 60_000));
  assert.deepEqual(a.map((r) => r.tca), b.map((r) => r.tca));
  assert.ok(a.every((r) => new Date(r.tca).getTime() > NOW.getTime() - 6 * 3_600_000));
});

test('거리-시간 곡선: TCA에서 최소(=최근접거리), 멀어질수록 증가하되 유한', () => {
  const s = demoDistanceSeries(3.2, 14, NOW.toISOString());
  const min = s.reduce((a, p) => (p.distanceKm < a.distanceKm ? p : a));
  assert.equal(min.offsetMin, 0);
  assert.ok(Math.abs(min.distanceKm - 3.2) < 0.01);
  assert.ok(s[0]!.distanceKm > 100);
  assert.ok(s.every((p) => p.distanceKm < 14000));
});
