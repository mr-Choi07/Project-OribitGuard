// 지구본 화면용 데이터: (1) 내 위성과 가까워지는 물체가 접근하는 지점 (2) 한국 위성 위치(스냅샷)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { twoline2satrec } from 'satellite.js';
import type { AuthUser, ObjType, RiskLevel } from '../types.ts';
import { latestTle } from './satellites.ts';
import { sortByRisk, userEvents } from './conjunctions.ts';
import { geodeticAt } from './orbit.ts';

const KOREA_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'korea-sats.json');
export const KOREA_STEP_MIN = 2; // 한국 위성 경로는 2분 간격 (클라이언트에서 슬라이더 분 → 인덱스)
const KOREA_MINUTES = 180;
const KOREA_MAX_AGE_DAYS = 30; // 스냅샷 시점 기준 30일보다 오래된 TLE(예: 달 궤도선)는 제외

export interface PartnerMarker {
  eventId: number;
  satId: number;
  satName: string | null;
  name: string;
  noradId: string;
  type: ObjType;
  level: RiskLevel;
  tca: string;
  minutesFromNow: number;
  missKm: number;
  relVelKmS: number;
  source: string;
  lat: number;
  lon: number;
  altKm: number;
}

// 내 위성이 최근접 시각(TCA)에 있을 위치 = 상대 물체와 만나는 지점.
// 상대 물체의 궤도 정보는 쓰지 않으므로 시연(합성) 데이터에서도 같은 방식으로 계산된다.
export async function partnerMarkers(user: AuthUser, limit = 20): Promise<PartnerMarker[]> {
  const now = Date.now();
  const events = sortByRisk(
    await userEvents(user, { from: new Date(now).toISOString(), to: new Date(now + 48 * 3_600_000).toISOString() }),
  ).slice(0, limit);
  const recCache = new Map<number, ReturnType<typeof twoline2satrec> | null>();
  const out: PartnerMarker[] = [];
  for (const e of events) {
    if (!recCache.has(e.SAT_ID)) {
      const tle = await latestTle(e.SAT_ID);
      recCache.set(e.SAT_ID, tle ? twoline2satrec(tle.TLE_LINE1, tle.TLE_LINE2) : null);
    }
    const rec = recCache.get(e.SAT_ID);
    if (!rec) continue;
    const g = geodeticAt(rec, new Date(e.TCA_DTM));
    if (!g) continue;
    out.push({
      eventId: e.EVENT_ID,
      satId: e.SAT_ID,
      satName: e.SAT_NAME,
      name: e.TARGET_OBJ_NAME,
      noradId: e.TARGET_NORAD_ID,
      type: e.TARGET_OBJ_TYPE,
      level: e.risk?.RISK_LEVEL_CD ?? 'HIGH',
      tca: e.TCA_DTM,
      minutesFromNow: Math.round((new Date(e.TCA_DTM).getTime() - now) / 60_000),
      missKm: Math.round((e.MISS_DISTANCE / 1000) * 1000) / 1000,
      relVelKmS: e.REL_VELOCITY,
      source: e.SOURCE_CD,
      lat: Math.round(g.lat * 100) / 100,
      lon: Math.round(g.lon * 100) / 100,
      altKm: Math.round(g.altKm),
    });
  }
  return out;
}

interface KoreaFile {
  source: string;
  fetchedAt: string;
  count: number;
  items: { noradId: string; name: string; objType: ObjType; line1: string; line2: string; epoch: string }[];
}

export interface KoreaSat {
  id: string;
  name: string;
  type: ObjType;
  epoch: string;
  points: [number, number, number][]; // [lat, lon, altKm], KOREA_STEP_MIN 간격
}
export interface KoreaLayer {
  source: string;
  fetchedAt: string;
  stepMin: number;
  excluded: string[];
  items: KoreaSat[];
}

let file: KoreaFile | null | undefined;
function readFile(): KoreaFile | null {
  if (file !== undefined) return file;
  try {
    file = JSON.parse(fs.readFileSync(KOREA_FILE, 'utf-8')) as KoreaFile;
  } catch {
    file = null; // 스냅샷이 없으면 레이어만 비운다
  }
  return file;
}

let layerCache: { at: number; layer: KoreaLayer } | null = null;

export function koreaLayer(now: Date = new Date()): KoreaLayer | null {
  if (layerCache && now.getTime() - layerCache.at < 5 * 60_000) return layerCache.layer;
  const f = readFile();
  if (!f) return null;
  const fetched = new Date(f.fetchedAt).getTime();
  const excluded: string[] = [];
  const items: KoreaSat[] = [];
  for (const it of f.items) {
    const ageDays = (fetched - new Date(it.epoch).getTime()) / 86_400_000;
    if (ageDays > KOREA_MAX_AGE_DAYS) {
      excluded.push(it.name);
      continue;
    }
    const rec = twoline2satrec(it.line1, it.line2);
    const points: [number, number, number][] = [];
    for (let m = 0; m <= KOREA_MINUTES; m += KOREA_STEP_MIN) {
      const g = geodeticAt(rec, new Date(now.getTime() + m * 60_000));
      points.push(g ? [Math.round(g.lat * 100) / 100, Math.round(g.lon * 100) / 100, Math.round(g.altKm)] : [NaN, NaN, NaN]);
    }
    if (points[0] && Number.isFinite(points[0][0])) items.push({ id: it.noradId, name: it.name, type: it.objType, epoch: it.epoch, points });
    else excluded.push(it.name);
  }
  const layer: KoreaLayer = { source: f.source, fetchedAt: f.fetchedAt, stepMin: KOREA_STEP_MIN, excluded, items };
  layerCache = { at: now.getTime(), layer };
  return layer;
}
