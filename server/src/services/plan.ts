// 기동 마감 계산 (OG-F-017): "TCA 전에 지상국과 몇 번 교신할 수 있고, 마지막 기동 명령 업로드는 언제까지인가"
import { twoline2satrec } from 'satellite.js';
import { store } from '../store/index.ts';
import type { EventRow, SatelliteRow, TleRow } from '../types.ts';
import { computePasses, type Pass, type Station } from './passes.ts';
import { latestTle } from './satellites.ts';

// ── 가정(UI에 그대로 노출한다) ───────────────────────────────
export const MIN_ELEVATION_DEG = 10; // 최소 교신 앙각
export const MIN_EFFECT_ORBITS = 1; // 기동 효과가 TCA에 반영되려면 최소 1궤도 전에 실행
export const PREP_HOURS = 2; // 기동 명령 준비 시간 (결정 → 업로드)
export const URGENT_HOURS = 6; // 마감까지 이 시간 미만이면 "긴급"
const HORIZON_DAYS = 14;

export const FALLBACK_STATION: Station = { name: '동의대학교 (부산)', latitude: 35.143889, longitude: 129.034444, heightKm: 0.05 };

export async function defaultStation(): Promise<Station> {
  const [gs] = await store.find('TB_GROUND_STATION', [], { orderBy: 'GS_ID', limit: 1 });
  return gs ? { name: gs.GS_NAME, latitude: gs.LATITUDE, longitude: gs.LONGITUDE, heightKm: 0.05 } : FALLBACK_STATION;
}

// 위성별 패스는 14일치를 한 번 계산해 1시간 동안 재사용한다 (이벤트마다 다시 계산하지 않도록)
const passCache = new Map<string, { at: number; passes: Pass[] }>();

async function passesFor(sat: SatelliteRow, tle: TleRow, station: Station, now: Date): Promise<Pass[]> {
  const hour = Math.floor(now.getTime() / 3_600_000);
  const key = `${sat.SAT_ID}:${tle.TLE_ID}:${station.name}:${hour}`;
  const hit = passCache.get(key);
  if (hit) return hit.passes;
  const from = new Date(hour * 3_600_000);
  const to = new Date(from.getTime() + HORIZON_DAYS * 86_400_000);
  const passes = computePasses(tle.TLE_LINE1, tle.TLE_LINE2, station, from, to, { minElDeg: MIN_ELEVATION_DEG });
  for (const k of passCache.keys()) if (!k.includes(`:${hour}`)) passCache.delete(k);
  passCache.set(key, { at: Date.now(), passes });
  return passes;
}

export type PlanStatus = 'OK' | 'URGENT' | 'MISSED' | 'EXPIRED';

export interface PlanPass extends Pass {
  index: number;
  feasible: boolean; // 기동 명령을 올릴 수 있는 교신인가
}

export interface Plan {
  status: PlanStatus;
  station: Station;
  periodMin: number;
  meanMotionRadS: number;
  tca: string;
  burnLatest: string; // 이 시각까지 기동이 실행되어야 TCA에 효과가 반영된다
  passes: PlanPass[];
  passesLeft: number;
  deadlineAt: string | null; // 마지막으로 업로드 가능한 교신 시각
  decideBy: string | null; // 그 교신에 맞추려면 결정해야 하는 시각
  hoursToDeadline: number | null;
  assumptions: { minElevationDeg: number; minEffectOrbits: number; prepHours: number };
}

export async function buildPlan(sat: SatelliteRow, event: EventRow, now: Date = new Date()): Promise<Plan | null> {
  const tle = await latestTle(sat.SAT_ID);
  if (!tle) return null;
  const station = await defaultStation();
  const rec = twoline2satrec(tle.TLE_LINE1, tle.TLE_LINE2);
  const periodMin = (2 * Math.PI) / rec.no;
  const meanMotionRadS = rec.no / 60;
  const tca = new Date(event.TCA_DTM);
  const burnLatest = new Date(tca.getTime() - MIN_EFFECT_ORBITS * periodMin * 60_000);

  const base = {
    station, periodMin: Math.round(periodMin * 10) / 10, meanMotionRadS, tca: tca.toISOString(),
    burnLatest: burnLatest.toISOString(),
    assumptions: { minElevationDeg: MIN_ELEVATION_DEG, minEffectOrbits: MIN_EFFECT_ORBITS, prepHours: PREP_HOURS },
  };

  if (tca.getTime() <= now.getTime()) {
    return { ...base, status: 'EXPIRED', passes: [], passesLeft: 0, deadlineAt: null, decideBy: null, hoursToDeadline: null };
  }

  const all = await passesFor(sat, tle, station, now);
  const passes: PlanPass[] = all
    .filter((p) => new Date(p.los).getTime() > now.getTime() && new Date(p.aos).getTime() < tca.getTime())
    .map((p, index) => ({
      ...p,
      index,
      feasible: new Date(p.tMax).getTime() > now.getTime() && new Date(p.tMax).getTime() <= burnLatest.getTime(),
    }));
  const feasible = passes.filter((p) => p.feasible);
  const last = feasible[feasible.length - 1];

  if (!last) {
    return { ...base, status: 'MISSED', passes, passesLeft: 0, deadlineAt: null, decideBy: null, hoursToDeadline: null };
  }
  const deadline = new Date(last.tMax);
  const hoursToDeadline = (deadline.getTime() - now.getTime()) / 3_600_000;
  return {
    ...base,
    status: hoursToDeadline < URGENT_HOURS ? 'URGENT' : 'OK',
    passes,
    passesLeft: feasible.length,
    deadlineAt: deadline.toISOString(),
    decideBy: new Date(deadline.getTime() - PREP_HOURS * 3_600_000).toISOString(),
    hoursToDeadline: Math.round(hoursToDeadline * 10) / 10,
  };
}
