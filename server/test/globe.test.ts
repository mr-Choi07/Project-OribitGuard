import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KOREA_STEP_MIN, koreaLayer } from '../src/services/globe.ts';

// 한국 위성 스냅샷(src/data/korea-sats.json)이 있으면 계산 결과의 형태를 검사한다
test('koreaLayer: 스냅샷으로 계산한 위치가 올바른 형태다', () => {
  const layer = koreaLayer(new Date('2026-12-10T03:00:00Z'));
  if (!layer) return; // 스냅샷이 없는 환경에서는 건너뜀
  assert.equal(layer.stepMin, KOREA_STEP_MIN);
  assert.ok(layer.items.length > 50, '한국 위성이 50개 이상');
  for (const it of layer.items) {
    assert.equal(it.points.length, Math.floor(180 / KOREA_STEP_MIN) + 1);
    for (const [lat, lon, alt] of it.points) {
      if (Number.isNaN(lat)) continue; // 전파 실패 지점
      assert.ok(Math.abs(lat) <= 90 && Math.abs(lon) <= 180, `${it.name} 좌표 범위`);
      assert.ok(alt > 100, `${it.name} 고도가 지표 위`);
    }
    assert.ok(Number.isFinite(it.points[0]![0]), `${it.name} 현재 위치가 계산됨`);
  }
});

test('koreaLayer: 지구 궤도가 아닌 오래된 궤도 정보(달 궤도선)는 제외한다', () => {
  const layer = koreaLayer(new Date('2026-12-10T03:00:00Z'));
  if (!layer) return;
  assert.ok(!layer.items.some((x) => x.name === 'KPLO'));
  assert.ok(layer.excluded.includes('KPLO'));
});
