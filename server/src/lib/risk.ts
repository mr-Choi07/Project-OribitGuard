// OG-F-009 위험도 보정 계산 (핵심 로직)
//
// CORRECTED_RISK_SCORE = MISS_DISTANCE(km) ÷ (UNCERTAINTY_FACTOR × REL_VEL_FACTOR)
//   - 점수가 낮을수록 위험하다.
//   - MISS_DISTANCE 정의역은 0 < d ≤ 50,000m. 벗어나면 데이터 오류로 처리한다.
//   - 점수 단위는 km 이다 (TB_RISK_ASSESSMENT.CORRECTED_RISK_SCORE decimal(6,3) 기준).

export const MISS_DISTANCE_MAX_M = 50000;

import type { ObjType, RiskLevel } from '../types.ts';

export const RISK_LEVELS: RiskLevel[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'SAFE'];

// 등급 경계 (상한 미포함). 20 이상은 SAFE.
export const RISK_BOUNDARIES: { level: RiskLevel; max: number }[] = [
  { level: 'CRITICAL', max: 2 },
  { level: 'HIGH', max: 5 },
  { level: 'MEDIUM', max: 10 },
  { level: 'LOW', max: 20 },
];

// 객체유형별 불확실성 계수: 1 + (TLE 경과일수 ÷ divisor), 최대 max
// 비활동체(DEBRIS·ROCKET_BODY)는 능동 제어가 없어 불확실성이 더 빠르게 커진다.
interface UncertaintyRule {
  divisor: number;
  max: number;
}
export const UNCERTAINTY_RULES: Record<ObjType, UncertaintyRule> = {
  PAYLOAD: { divisor: 7, max: 2.0 },
  DEBRIS: { divisor: 4, max: 3.0 },
  ROCKET_BODY: { divisor: 4, max: 3.0 },
};

export const REL_VEL_RULE = { divisor: 10, max: 2.0 };

const MIN_FACTOR = 1.0;

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

// 알 수 없는 객체유형은 보수적으로 비활동체 규칙을 적용한다.
export function uncertaintyRule(objType: string | undefined | null): UncertaintyRule {
  return UNCERTAINTY_RULES[objType as ObjType] ?? UNCERTAINTY_RULES.DEBRIS;
}

export function uncertaintyFactor(tleAgeDays: number | undefined | null, objType: string | undefined | null): number | null {
  const rule = uncertaintyRule(objType);
  if (!isFiniteNumber(tleAgeDays) || tleAgeDays < 0) return null;
  return clamp(1 + tleAgeDays / rule.divisor, MIN_FACTOR, rule.max);
}

export function relVelFactor(relVelKmS: number | undefined | null): number | null {
  if (!isFiniteNumber(relVelKmS) || relVelKmS < 0) return null;
  return clamp(1 + relVelKmS / REL_VEL_RULE.divisor, MIN_FACTOR, REL_VEL_RULE.max);
}

export function levelForScore(score: number): RiskLevel {
  for (const b of RISK_BOUNDARIES) {
    if (score < b.max) return b.level;
  }
  return 'SAFE';
}

// 한 단계 위험한 등급 (CRITICAL은 그대로)
export function escalate(level: RiskLevel): RiskLevel {
  const i = RISK_LEVELS.indexOf(level);
  return RISK_LEVELS[Math.max(0, i - 1)];
}

/**
 * @param {object} input
 * @param {number} input.missDistanceM  원시 최근접거리(m)
 * @param {number} input.tleAgeDays     TLE 경과일수
 * @param {number} input.relVelocityKmS 상대속도(km/s)
 * @param {string} input.targetObjType  PAYLOAD | DEBRIS | ROCKET_BODY
 */
export interface RiskInput {
  missDistanceM: number;
  tleAgeDays?: number | null;
  relVelocityKmS?: number | null;
  targetObjType?: string | null;
}

export interface RiskResult {
  uncertaintyFactor: number;
  relVelFactor: number;
  correctedRiskScore: number;
  riskLevel: RiskLevel;
  dataError: boolean;
  failSafe: boolean;
  notes: string[];
}

export function assessRisk({ missDistanceM, tleAgeDays, relVelocityKmS, targetObjType }: RiskInput): RiskResult {
  const notes: string[] = [];

  // 정의역 검사: 0 이하 또는 50,000m 초과 → 데이터 오류.
  // 판정 근거가 없으므로 Fail-safe로 HIGH를 부여하고 경고 배지를 띄운다.
  if (!isFiniteNumber(missDistanceM) || missDistanceM <= 0 || missDistanceM > MISS_DISTANCE_MAX_M) {
    return {
      uncertaintyFactor: uncertaintyRule(targetObjType).max,
      relVelFactor: REL_VEL_RULE.max,
      correctedRiskScore: 0,
      riskLevel: 'HIGH',
      dataError: true,
      failSafe: true,
      notes: [`MISS_DISTANCE(${missDistanceM})가 정의역(0~${MISS_DISTANCE_MAX_M}m)을 벗어남`],
    };
  }

  let uf = uncertaintyFactor(tleAgeDays, targetObjType);
  let rvf = relVelFactor(relVelocityKmS);
  let failSafe = false;

  // 계수 계산 실패 시 해당 계수의 최댓값을 쓰고, 등급도 한 단계 올린다.
  if (uf === null) {
    uf = uncertaintyRule(targetObjType).max;
    failSafe = true;
    notes.push('TLE 경과일수 누락 → 불확실성 계수 최댓값 적용');
  }
  if (rvf === null) {
    rvf = REL_VEL_RULE.max;
    failSafe = true;
    notes.push('상대속도 누락 → 속도 계수 최댓값 적용');
  }
  if (!UNCERTAINTY_RULES[targetObjType as ObjType]) {
    notes.push(`객체유형(${targetObjType ?? '없음'}) 미확인 → 비활동체 규칙 적용`);
  }

  const missKm = missDistanceM / 1000;
  const score = missKm / (uf * rvf);
  let level = levelForScore(score);
  if (failSafe) level = escalate(level);

  return {
    uncertaintyFactor: round(uf, 3),
    relVelFactor: round(rvf, 3),
    correctedRiskScore: round(score, 3),
    riskLevel: level,
    dataError: false,
    failSafe,
    notes,
  };
}

function round(v: number, digits: number): number {
  const p = 10 ** digits;
  return Math.round(v * p) / p;
}

// 홈 요약 카드용 3분류
export function summaryBucket(level: RiskLevel): 'high' | 'caution' | 'safe' {
  if (level === 'CRITICAL' || level === 'HIGH') return 'high';
  if (level === 'MEDIUM') return 'caution';
  return 'safe';
}

export function levelRank(level: RiskLevel | undefined | null): number {
  if (!level) return RISK_LEVELS.length;
  const i = RISK_LEVELS.indexOf(level);
  return i === -1 ? RISK_LEVELS.length : i;
}

export const RECOMMENDATIONS: Record<RiskLevel, string[]> = {
  CRITICAL: [
    '운영팀 비상 연락망 가동, 24시간 안에 위성을 움직여 피할지(회피기동) 결정',
    '미 우주군의 공식 충돌 경보(CDM)를 확인해 더 정밀한 충돌확률로 다시 판단',
    '최신 궤도 정보로 바로 다시 평가하고, 상대가 활동 중인 위성이면 상대 운영자와 기동을 조율',
  ],
  HIGH: [
    '최근접 12시간 전까지 궤도 정보를 갱신해 다시 평가',
    '피하는 계획안을 미리 준비하고 지상국과 교신할 수 있는 시간대를 확보',
  ],
  MEDIUM: [
    '6시간마다 갱신되는 결과를 계속 지켜보기',
    '궤도 정보가 3일 넘게 지났다면 갱신 권장',
  ],
  LOW: ['정기 모니터링 유지'],
  SAFE: ['별도 조치 불필요'],
};
