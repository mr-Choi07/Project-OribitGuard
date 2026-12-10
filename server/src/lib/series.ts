// 거리-시간 그래프용 샘플 시각(TCA 기준 분 단위 오프셋).
// 근접은 수 초 안에 끝나므로 TCA 가까이에서는 촘촘하게, 멀수록 성기게 잡는다.
//   ±2분 이내: 2초 / ±10분 이내: 15초 / 그 밖: stepMin 분
export function seriesOffsets(windowHours = 24, stepMin = 10): number[] {
  const out = new Set<number>();
  const limit = windowHours * 60;
  for (let m = -limit; m <= limit; m += stepMin) if (Math.abs(m) > 10) out.add(round(m));
  for (let m = -10; m <= 10; m += 0.25) if (Math.abs(m) > 2) out.add(round(m));
  for (let m = -2; m <= 2; m += 1 / 30) out.add(round(m));
  out.add(0);
  return [...out].sort((a, b) => a - b);
}

const round = (v: number): number => Math.round(v * 1000) / 1000;
