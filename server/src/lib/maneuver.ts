// 회피기동 시뮬레이션 (OG-F-018)
//
// 근사 모델: Clohessy–Wiltshire(CW) 선형화.
//   원형궤도 위의 위성이 접선(along-track) 방향으로 Δv 를 가한 뒤 t 초 후, 기동하지 않은 경우 대비 위치 변화는
//     radial(t) = (2Δv/n)·(1 − cos nt)
//     along(t)  = (Δv/n)·(4·sin nt − 3·nt)
//   (n = 평균운동 rad/s). 시간이 지날수록 along-track 이동이 −3Δv·t 로 선형 증가한다.
//
// 한계(발표 때 그대로 말할 것): SOCRATES는 최근접 "거리"만 주고 상대 위치 방향은 주지 않는다.
//   그래서 이동량 δ 가 기존 miss 벡터와 직교한다고 보는 것을 대표값("typical")으로 쓰고,
//   같은 방향이면 최선(best), 반대 방향이면 최악(worst)으로 범위를 같이 보여준다.
import { assessRisk, type RiskResult } from './risk.ts';
import type { RiskLevel } from '../types.ts';

export interface Displacement {
  radialM: number;
  alongM: number;
  totalM: number;
}

// dvMs: 접선 방향 속도 변화(m/s), leadSec: 기동 후 TCA까지 시간(s), n: 평균운동(rad/s)
export function cwDisplacement(dvMs: number, leadSec: number, n: number): Displacement {
  const nt = n * leadSec;
  const radial = Math.abs(((2 * dvMs) / n) * (1 - Math.cos(nt)));
  const along = Math.abs((dvMs / n) * (4 * Math.sin(nt) - 3 * nt));
  return { radialM: radial, alongM: along, totalM: Math.hypot(radial, along) };
}

export interface ManeuverInput {
  missDistanceM: number;
  relVelocityKmS: number;
  tleAgeDays: number | null;
  targetObjType: string;
  dvMs: number;
  leadSec: number;
  meanMotionRadS: number;
}

export interface ManeuverOutcome {
  displacement: Displacement;
  missM: { before: number; best: number; typical: number; worst: number };
  before: RiskResult;
  after: RiskResult; // typical 기준
  afterWorst: RiskResult;
}

export function simulateManeuver(i: ManeuverInput): ManeuverOutcome {
  const d = cwDisplacement(i.dvMs, i.leadSec, i.meanMotionRadS);
  const m = i.missDistanceM;
  const missM = {
    before: m,
    best: m + d.totalM,
    typical: Math.hypot(m, d.totalM),
    worst: Math.abs(m - d.totalM),
  };
  const common = { tleAgeDays: i.tleAgeDays, relVelocityKmS: i.relVelocityKmS, targetObjType: i.targetObjType };
  return {
    displacement: d,
    missM,
    before: assessRisk({ missDistanceM: m, ...common }),
    // 최악 케이스가 0 이하가 되면 정의역 오류로 처리되므로 최소 1m 로 보정
    after: assessRisk({ missDistanceM: Math.min(missM.typical, 50000), ...common }),
    afterWorst: assessRisk({ missDistanceM: Math.max(1, Math.min(missM.worst, 50000)), ...common }),
  };
}

// 등급 하한 점수 (km 단위 보정점수 기준): 해당 등급이 되려면 score ≥ threshold
export const LEVEL_THRESHOLD: Partial<Record<RiskLevel, number>> = { HIGH: 2, MEDIUM: 5, LOW: 10, SAFE: 20 };

export interface RequiredDv {
  level: RiskLevel;
  dvMs: number;
}

// 현재 등급보다 안전한 각 등급에 도달하기 위한 최소 Δv (대표값 기준). 선형이라 닫힌 형태로 구한다.
export function requiredDvs(i: Omit<ManeuverInput, 'dvMs'>): RequiredDv[] {
  const base = assessRisk({
    missDistanceM: i.missDistanceM,
    tleAgeDays: i.tleAgeDays,
    relVelocityKmS: i.relVelocityKmS,
    targetObjType: i.targetObjType,
  });
  if (base.dataError) return [];
  const perDv = cwDisplacement(1, i.leadSec, i.meanMotionRadS).totalM; // Δv=1m/s 일 때 이동량
  if (perDv <= 0) return [];
  const out: RequiredDv[] = [];
  for (const level of ['HIGH', 'MEDIUM', 'LOW', 'SAFE'] as const) {
    const threshold = LEVEL_THRESHOLD[level]!;
    if (base.correctedRiskScore >= threshold) continue; // 이미 그 등급 이상으로 안전
    const neededM = threshold * base.uncertaintyFactor * base.relVelFactor * 1000;
    if (neededM > 50000) continue; // 정의역(50km) 밖은 계산 대상 아님
    const dispNeeded = Math.sqrt(Math.max(0, neededM ** 2 - i.missDistanceM ** 2));
    out.push({ level, dvMs: dispNeeded / perDv });
  }
  return out;
}
