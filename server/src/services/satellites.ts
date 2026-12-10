import { store } from '../store/index.ts';
import { fetchTle } from './celestrak.ts';
import { SpaceTrackError } from './spacetrack.ts';

// 외부 데이터 오류를 사용자에게 보여줄 메시지로 바꾼다
export function sourceError(e: unknown): HttpError {
  if (e instanceof SpaceTrackError) {
    const status = e.code === 'AUTH' || e.code === 'NOT_CONFIGURED' ? 503 : e.code === 'RATE_LIMIT' ? 429 : 503;
    return new HttpError(status, e.message, `SPACETRACK_${e.code}`);
  }
  return new HttpError(503, '데이터 서버(CelesTrak) 조회에 실패했습니다. 다시 시도해주세요', 'CELESTRAK_DOWN');
}
import type { SatelliteRow, TleRow, AuthUser } from '../types.ts';
import type { ParsedTle } from '../lib/tle.ts';
import { isValidTle, tleAgeDays, tleEpoch } from '../lib/tle.ts';

export const STALE_HOURS = 24; // OG-F-003: TLE EPOCH 24시간 경과 시 갱신 필요
export const OLD_TLE_DAYS = 7; // OG-F-007: 7일 이상이면 정확도 경고

export class HttpError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function latestTle(satId: number): Promise<TleRow | null> {
  const rows = await store.find('TB_TLE_HISTORY', [['SAT_ID', '==', satId]], {
    orderBy: 'EPOCH_DTM',
    desc: true,
    limit: 1,
  });
  return rows[0] ?? null;
}

export function statusFromEpoch(epochIso: string | null | undefined, now: Date = new Date()): SatelliteRow['STATUS_CD'] {
  if (!epochIso) return 'STALE';
  return tleAgeDays(epochIso, now) * 24 >= STALE_HOURS ? 'STALE' : 'NORMAL';
}

export interface SatelliteView extends SatelliteRow {
  TLE_EPOCH_DTM: string | null;
  TLE_AGE_DAYS: number | null;
  TLE_OLD_WARNING: boolean;
}

export async function withTleInfo(sat: SatelliteRow): Promise<SatelliteView> {
  const tle = await latestTle(sat.SAT_ID);
  const ageDays = tle ? tleAgeDays(tle.EPOCH_DTM) : null;
  return {
    ...sat,
    STATUS_CD: statusFromEpoch(tle?.EPOCH_DTM),
    TLE_EPOCH_DTM: tle?.EPOCH_DTM ?? null,
    TLE_AGE_DAYS: ageDays === null ? null : Math.round(ageDays * 100) / 100,
    TLE_OLD_WARNING: ageDays !== null && ageDays >= OLD_TLE_DAYS,
  };
}

// 새 TLE를 이력에 저장 (같은 EPOCH면 중복 저장하지 않음)
export async function saveTle(
  sat: SatelliteRow,
  { line1, line2 }: Pick<ParsedTle, 'line1' | 'line2'>,
  actor: string,
): Promise<{ tle: TleRow; changed: boolean }> {
  if (!isValidTle(line1, line2)) {
    throw new HttpError(502, '수신한 TLE 형식이 올바르지 않습니다', 'TLE_INVALID');
  }
  const epoch = tleEpoch(line1, line2).toISOString();
  const last = await latestTle(sat.SAT_ID);
  if (last && last.EPOCH_DTM === epoch) return { tle: last, changed: false };
  const tle = await store.insert(
    'TB_TLE_HISTORY',
    { SAT_ID: sat.SAT_ID, TLE_LINE1: line1, TLE_LINE2: line2, EPOCH_DTM: epoch },
    { actor },
  );
  return { tle, changed: true };
}

export async function refreshStatus(sat: SatelliteRow): Promise<SatelliteRow> {
  const tle = await latestTle(sat.SAT_ID);
  const status = statusFromEpoch(tle?.EPOCH_DTM);
  if (status === sat.STATUS_CD) return sat;
  return (await store.update('TB_SATELLITE', sat.SAT_ID, { STATUS_CD: status })) ?? sat;
}

export async function registerSatellite(user: AuthUser, noradId: unknown): Promise<SatelliteView> {
  if (!/^\d{1,9}$/.test(String(noradId ?? ''))) {
    throw new HttpError(400, 'NORAD ID는 숫자여야 합니다', 'NORAD_INVALID');
  }
  const norad = String(Number(noradId));
  const mine = await store.find('TB_SATELLITE', [['OWNER_USER_ID', '==', user.uid]]);
  if (mine.some((s) => s.NORAD_ID === norad)) {
    throw new HttpError(409, '이미 등록된 위성입니다', 'SAT_DUPLICATE');
  }

  let fetched: ParsedTle | null;
  try {
    fetched = await fetchTle(norad);
  } catch (e) {
    throw sourceError(e);
  }
  if (!fetched) throw new HttpError(404, '존재하지 않는 NORAD ID입니다', 'NORAD_NOT_FOUND');

  const sat = await store.insert(
    'TB_SATELLITE',
    { SAT_NAME: fetched.name || `NORAD ${norad}`, NORAD_ID: norad, OWNER_USER_ID: user.uid, STATUS_CD: 'NORMAL' },
    { actor: user.uid },
  );
  await saveTle(sat, fetched, user.uid);
  return withTleInfo(await refreshStatus(sat));
}

// OG-F-006: 수동/자동 갱신
export async function refreshTle(
  sat: SatelliteRow,
  actor = 'SYSTEM',
): Promise<{ tle: TleRow; changed: boolean; sat: SatelliteRow }> {
  let fetched: ParsedTle | null;
  try {
    fetched = await fetchTle(sat.NORAD_ID, { refresh: true });
  } catch (e) {
    throw sourceError(e);
  }
  if (!fetched) throw new HttpError(404, '데이터 서버에서 해당 위성을 찾을 수 없습니다', 'NORAD_NOT_FOUND');
  const res = await saveTle(sat, fetched, actor);
  return { ...res, sat: await refreshStatus(sat) };
}

export async function ownedSatellite(user: AuthUser, satId: number): Promise<SatelliteRow> {
  const sat = await store.get('TB_SATELLITE', satId);
  if (!sat || sat.OWNER_USER_ID !== user.uid) {
    throw new HttpError(404, '위성을 찾을 수 없습니다', 'SAT_NOT_FOUND');
  }
  return sat;
}

export async function deleteSatellite(user: AuthUser, satId: number): Promise<void> {
  const sat = await ownedSatellite(user, satId);
  const events = await store.find('TB_CONJUNCTION_EVENT', [['SAT_ID', '==', sat.SAT_ID]]);
  for (const e of events) {
    await store.removeWhere('TB_RISK_ASSESSMENT', [['EVENT_ID', '==', e.EVENT_ID]]);
    await store.removeWhere('TB_EVENT_RESPONSE', [['EVENT_ID', '==', e.EVENT_ID]]);
    await store.remove('TB_CONJUNCTION_EVENT', e.EVENT_ID);
  }
  await store.removeWhere('TB_TLE_HISTORY', [['SAT_ID', '==', sat.SAT_ID]]);
  await store.removeWhere('TB_ORBIT_CACHE', [['SAT_ID', '==', sat.SAT_ID]]);
  await store.remove('TB_SATELLITE', sat.SAT_ID);
}
