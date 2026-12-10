const pad = (n: number): string => String(n).padStart(2, '0');

// 표시는 사용자 로컬 시간(기기 기준)
export function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtDistance(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(2)} km` : `${Math.round(meters)} m`;
}

export function fmtCountdown(iso: string, now: number = Date.now()): string {
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return '진행/경과';
  const h = Math.floor(ms / 3_600_000);
  if (h < 1) return `${Math.max(1, Math.floor(ms / 60_000))}분 후`;
  if (h < 48) return `${h}시간 후`;
  return `${Math.floor(h / 24)}일 후`;
}

export function fmtAge(days: number | null): string {
  if (days === null) return '-';
  return days < 1 ? `${Math.round(days * 24)}시간` : `${days.toFixed(1)}일`;
}

export const OBJ_LABEL: Record<string, string> = {
  PAYLOAD: '활동위성',
  DEBRIS: '우주쓰레기',
  ROCKET_BODY: '로켓 잔해',
};

export function fmtHours(h: number): string {
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}분`;
  if (h < 48) {
    const whole = Math.floor(h);
    const min = Math.round((h - whole) * 60);
    return min >= 5 ? `${whole}시간 ${min}분` : `${whole}시간`;
  }
  return `${Math.floor(h / 24)}일 ${Math.round(h % 24)}시간`;
}

export function fmtTime(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// 상대속도를 계산하지 못한 이벤트는 -1 로 내려온다 (위험도 엔진은 Fail-safe 로 처리)
export function fmtSpeed(kmPerS: number, digits = 1): string {
  return kmPerS < 0 ? '미상' : `${kmPerS.toFixed(digits)} km/s`;
}

// 충돌확률(Pc) 표시. 출처마다 의미가 달라 라벨을 구분한다.
export const PC_REFERENCE = 1e-4; // NASA CARA 등이 기동 검토의 기준으로 쓰는 수준 (참고값)

export function pcLabel(source?: string): string {
  if (source === 'SPACETRACK') return '충돌확률 (공식 경보 값)';
  if (source === 'DEMO') return '충돌확률 (데모 값)';
  return '충돌확률 (공개 분석 값)';
}

export function fmtPc(pc: number): string {
  if (!Number.isFinite(pc) || pc <= 0) return '미제공';
  const [m, e] = pc.toExponential(1).split('e');
  return `${m} × 10^${Number(e)} (약 ${Math.round(1 / pc).toLocaleString('ko-KR')}분의 1)`;
}

export function pcNote(pc: number): string | null {
  if (!Number.isFinite(pc) || pc <= 0) return null;
  const ratio = pc / PC_REFERENCE;
  return ratio >= 1
    ? `참고 기준인 1만 분의 1 이상 — 피하는 것을 검토할 수준이에요 (기준의 ${ratio.toFixed(1)}배)`
    : `참고 기준인 1만 분의 1 미만 (기준의 ${ratio.toFixed(2)}배)`;
}

// 궤도 정보 위치 오차 가정: 에폭에서 약 1km, 이후 하루에 약 1km 씩 커진다 (일반적으로 알려진 대략값이며 이 앱의 가정).
export function tleErrorKm(ageDays: number): number {
  return 1 + Math.max(0, ageDays);
}

export interface Uncertainty {
  errKm: number;
  inside: boolean; // 최근접 거리가 오차 범위 안이면 true → 위험 여부를 확정할 수 없다
}

export function uncertaintyOf(missKm: number, ageDays: number | null | undefined): Uncertainty | null {
  if (ageDays === null || ageDays === undefined || !Number.isFinite(ageDays)) return null;
  const errKm = tleErrorKm(ageDays);
  return { errKm, inside: missKm <= errKm };
}
