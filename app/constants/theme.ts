import type { RiskLevel } from '@/lib/types';

// Revolt 레퍼런스처럼 UI는 흑·백·회색만 쓰고, 색은 "위험도"라는 기능적 정보에만 사용한다.
export const colors = {
  bg: '#FFFFFF',
  bgCard: '#FFFFFF',
  bgSurface: '#F4F4F5',
  bgInk: '#202020', // 스플래시 / 반전 영역
  border: '#DADADF',
  borderStrong: '#B8B8BF',
  primary: '#111111', // 주요 버튼·활성 요소 = 잉크 블랙
  onPrimary: '#FFFFFF',
  accent: '#111111',
  text: '#111111',
  textMuted: '#52525B',
  textSubtle: '#71717A',
  success: '#15803D',
  warning: '#B45309',
  danger: '#C81E1E',
} as const;

export const riskColors: Record<RiskLevel, string> = {
  CRITICAL: '#C81E1E',
  HIGH: '#C2410C',
  MEDIUM: '#A16207',
  LOW: '#1D4ED8',
  SAFE: '#15803D',
};

export const riskLabels: Record<RiskLevel, string> = {
  CRITICAL: '위급',
  HIGH: '고위험',
  MEDIUM: '주의',
  LOW: '낮음',
  SAFE: '안전',
};

export const RISK_ORDER: RiskLevel[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'SAFE'];

import type { PlanStatus, ResponseStatus } from '@/lib/types';

export const responseLabels: Record<ResponseStatus, string> = {
  NEW: '미확인',
  REVIEWING: '검토 중',
  PLANNED: '기동 예정',
  DONE: '처리 완료',
  IGNORED: '무시',
};
export const RESPONSE_ORDER: ResponseStatus[] = ['NEW', 'REVIEWING', 'PLANNED', 'DONE', 'IGNORED'];

export const planColors: Record<PlanStatus, string> = {
  OK: '#15803D',
  URGENT: '#C2410C',
  MISSED: '#C81E1E',
  EXPIRED: '#71717A',
};

export const radius = { card: 20, button: 14, chip: 999 } as const;
