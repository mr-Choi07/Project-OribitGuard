// Space-Track.org 연동 (https://www.space-track.org)
//
// 공식 이용 규칙(문서에서 확인한 값)
//   · 전체: 분당 30회, 시간당 300회 미만
//   · GP(TLE): 시간당 1회 / SATCAT: 하루 1회 / CDM: 8시간에 1회 수준
//   · 위성마다 개별 쿼리를 수백 번 보내지 말고 콤마 목록으로 묶어서 보낼 것
//   · 위반 시 계정이 정지될 수 있음
// 그래서 이 모듈은 (1) 요청 예산 (2) 쿨다운 (3) 디스크 캐시를 항상 거친다. 캐시가 살아 있으면 네트워크에 나가지 않는다.
//
// 아직 라이브 API로 확인하지 못한 것: 세션 쿠키 이름, TCA 문자열 형식, MIN_RNG 단위, OBJECT_TYPE 값 목록.
//   → 쿠키는 이름과 무관하게 전달, TCA는 여러 형식 허용, 단위는 SGP4 거리와 비교해 판별, 유형은 이름으로 보정한다.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.ts';
import { isValidTle, type ParsedTle } from '../lib/tle.ts';
import type { ObjType } from '../types.ts';
import { closeApproachAt } from './orbit.ts';
import type { SocratesRow } from './celestrak.ts';

const BASE = 'https://www.space-track.org';

// ── 예산(공식 한도보다 보수적으로) ───────────────────────────
export const LIMITS = { minGapMs: 3000, perMinute: 20, perHour: 200, cooldownMs: 10 * 60_000 };
export const TTL = { gp: 60 * 60_000, cdm: 8 * 60 * 60_000 };
const SESSION_MAX_MS = 90 * 60_000;
const CHUNK = 100; // 콤마 목록 한 번에 보낼 NORAD ID 수

export class SpaceTrackError extends Error {
  code: 'AUTH' | 'RATE_LIMIT' | 'HTTP' | 'NETWORK' | 'NOT_CONFIGURED';
  constructor(code: SpaceTrackError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

// ── 요청 예산 ──────────────────────────────────────────────
export class Budget {
  private times: number[] = [];
  cooldownUntil = 0;
  constructor(private limits = LIMITS, private now: () => number = Date.now) {}

  // 허용되면 슬롯을 소비하고 대기 시간(ms)을 돌려준다. 시간당 한도 초과나 쿨다운이면 즉시 예외.
  reserve(): number {
    const t = this.now();
    if (t < this.cooldownUntil) {
      throw new SpaceTrackError('RATE_LIMIT', `Space-Track 호출 제한 쿨다운 중입니다 (${Math.ceil((this.cooldownUntil - t) / 60000)}분 후 재시도)`);
    }
    this.times = this.times.filter((x) => t - x < 3_600_000);
    if (this.times.length >= this.limits.perHour) {
      throw new SpaceTrackError('RATE_LIMIT', 'Space-Track 시간당 호출 예산을 모두 사용했습니다');
    }
    let wait = 0;
    const last = this.times[this.times.length - 1];
    if (last !== undefined) wait = Math.max(wait, last + this.limits.minGapMs - t);
    const inMinute = this.times.filter((x) => t - x < 60_000);
    if (inMinute.length >= this.limits.perMinute) wait = Math.max(wait, inMinute[0]! + 60_000 - t);
    this.times.push(t + wait);
    return Math.max(0, wait);
  }

  trip(): void {
    this.cooldownUntil = this.now() + this.limits.cooldownMs;
  }

  usedLastHour(): number {
    const t = this.now();
    return this.times.filter((x) => t - x < 3_600_000).length;
  }
}

const budget = new Budget();

// ── 디스크 캐시 ────────────────────────────────────────────
interface CacheEntry {
  at: number;
  data: unknown;
}
let cache: Record<string, CacheEntry> | null = null;
const cacheFile = (): string => path.join(config.dataDir, 'spacetrack-cache.json');

function loadCache(): Record<string, CacheEntry> {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(cacheFile(), 'utf8')) as Record<string, CacheEntry>;
  } catch {
    cache = {};
  }
  return cache;
}
function saveCache(): void {
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.writeFileSync(cacheFile(), JSON.stringify(cache ?? {}));
  } catch {
    /* 캐시 저장 실패는 치명적이지 않다 */
  }
}

// 캐시가 신선하면 그대로, 아니면 loader 로 가져온다. 한도/쿨다운으로 못 가져오면 오래된 캐시라도 돌려준다.
export async function cached<T>(key: string, ttlMs: number, loader: () => Promise<T>, now: () => number = Date.now): Promise<{ data: T; stale: boolean }> {
  const c = loadCache();
  const hit = c[key];
  if (hit && now() - hit.at < ttlMs) return { data: hit.data as T, stale: false };
  try {
    const data = await loader();
    c[key] = { at: now(), data };
    saveCache();
    return { data, stale: false };
  } catch (err) {
    if (hit && err instanceof SpaceTrackError && err.code === 'RATE_LIMIT') return { data: hit.data as T, stale: true };
    throw err;
  }
}

export function clearCacheForTests(): void {
  cache = {};
}

// ── 세션 / HTTP ────────────────────────────────────────────
let cookie = '';
let loggedInAt = 0;
let lastOk: number | null = null;
let lastError: string | null = null;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function configured(): void {
  if (!config.spaceTrackUser || !config.spaceTrackPass) {
    throw new SpaceTrackError('NOT_CONFIGURED', 'Space-Track 계정이 설정되지 않았습니다 (SPACETRACK_USER / SPACETRACK_PASS)');
  }
}

function collectCookies(res: Response): string {
  const raw = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
  return raw.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
}

async function login(): Promise<void> {
  configured();
  await sleep(budget.reserve());
  let res: Response;
  try {
    res = await fetch(`${BASE}/ajaxauth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ identity: config.spaceTrackUser, password: config.spaceTrackPass }),
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new SpaceTrackError('NETWORK', 'Space-Track에 연결할 수 없습니다');
  }
  const body = await res.text();
  if (/"Login"\s*:\s*"Failed"/i.test(body) || res.status === 401) {
    throw new SpaceTrackError('AUTH', 'Space-Track 로그인에 실패했습니다. 아이디/비밀번호를 확인하세요');
  }
  if (!res.ok) throw new SpaceTrackError('HTTP', `Space-Track 로그인 오류 (HTTP ${res.status})`);
  cookie = collectCookies(res);
  if (!cookie) throw new SpaceTrackError('AUTH', 'Space-Track 로그인 응답에 세션 쿠키가 없습니다');
  loggedInAt = Date.now();
}

async function queryJson<T>(urlPath: string, retried = false): Promise<T[]> {
  if (!cookie || Date.now() - loggedInAt > SESSION_MAX_MS) await login();
  await sleep(budget.reserve());
  let res: Response;
  try {
    res = await fetch(`${BASE}${urlPath}`, { headers: { Cookie: cookie }, signal: AbortSignal.timeout(60000) });
  } catch {
    throw new SpaceTrackError('NETWORK', 'Space-Track에 연결할 수 없습니다');
  }
  const text = await res.text();
  if (res.status === 401 && !retried) {
    cookie = '';
    return queryJson<T>(urlPath, true);
  }
  if (/violated your query rate limit/i.test(text)) {
    budget.trip();
    throw new SpaceTrackError('RATE_LIMIT', 'Space-Track 호출 제한에 걸렸습니다. 잠시 후 다시 시도합니다');
  }
  if (!res.ok) throw new SpaceTrackError('HTTP', `Space-Track 오류 (HTTP ${res.status})`);
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) throw new Error('not array');
    lastOk = Date.now();
    lastError = null;
    return parsed as T[];
  } catch {
    // 로그인 만료 시 HTML 이 오는 경우가 있어 한 번만 재로그인한다
    if (!retried && /login/i.test(text)) {
      cookie = '';
      return queryJson<T>(urlPath, true);
    }
    throw new SpaceTrackError('HTTP', 'Space-Track 응답을 해석할 수 없습니다');
  }
}

async function guarded<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    lastError = (e as Error).message;
    throw e;
  }
}

export function spaceTrackStatus(): { configured: boolean; lastOkAt: string | null; lastError: string | null; usedLastHour: number; cooldownUntil: string | null } {
  return {
    configured: Boolean(config.spaceTrackUser && config.spaceTrackPass),
    lastOkAt: lastOk ? new Date(lastOk).toISOString() : null,
    lastError,
    usedLastHour: budget.usedLastHour(),
    cooldownUntil: budget.cooldownUntil > Date.now() ? new Date(budget.cooldownUntil).toISOString() : null,
  };
}

// ── 파서 ───────────────────────────────────────────────────
// 형식: "2026-11-24 12:34:56.789000" / ISO / 타임존 없음 → 모두 UTC 로 해석 (Space-Track 은 항상 UTC)
export function parseUtc(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  let s = raw.trim().replace(' ', 'T');
  if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) s += 'Z';
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

export function mapObjType(raw: unknown, name: string | null = ''): ObjType {
  const t = String(raw ?? '').toUpperCase();
  if (t.includes('DEB')) return 'DEBRIS';
  if (t.includes('ROCKET') || t.includes('R/B')) return 'ROCKET_BODY';
  if (t.includes('PAY')) return 'PAYLOAD';
  // UNKNOWN / TBA 등은 이름으로 보정, 그래도 모르면 비활동체 규칙(보수적)
  const n = String(name ?? '').toUpperCase();
  if (/\bDEB\b|DEBRIS/.test(n)) return 'DEBRIS';
  if (/\bR\/B\b|ROCKET BODY/.test(n)) return 'ROCKET_BODY';
  return t === 'UNKNOWN' || t === 'TBA' || t === '' ? 'DEBRIS' : 'PAYLOAD';
}

const num = (v: unknown): number => (v === null || v === undefined || v === '' ? NaN : Number(v));

// ── GP (TLE) ───────────────────────────────────────────────
interface GpRow {
  NORAD_CAT_ID: string | number;
  OBJECT_NAME?: string;
  OBJECT_TYPE?: string;
  EPOCH?: string;
  TLE_LINE1?: string;
  TLE_LINE2?: string;
}

export interface GpInfo extends ParsedTle {
  noradId: string;
  objType: ObjType;
}

const typeById = new Map<string, ObjType>();

function toGpInfo(r: GpRow): GpInfo | null {
  const line1 = r.TLE_LINE1?.trimEnd();
  const line2 = r.TLE_LINE2?.trimEnd();
  if (!line1 || !line2 || !isValidTle(line1, line2)) return null;
  const id = String(Number(r.NORAD_CAT_ID));
  const objType = mapObjType(r.OBJECT_TYPE, r.OBJECT_NAME ?? null);
  typeById.set(id, objType);
  return { noradId: id, name: r.OBJECT_NAME?.trim() || null, line1, line2, objType };
}

// 여러 NORAD ID 의 최신 TLE 를 한 번의 쿼리(100개씩)로 가져온다. 대기권 재진입/오래된 TLE 는 제외된다.
// maxAgeDays: 이 일수보다 오래된 TLE 는 제외 (기본 10일). null 이면 오래된 TLE 도 받는다(스냅샷용).
export async function stFetchGp(ids: string[], { maxAgeDays = 10 }: { maxAgeDays?: number | null } = {}): Promise<Map<string, GpInfo>> {
  const out = new Map<string, GpInfo>();
  const uniq = [...new Set(ids.map((i) => String(Number(i))))].sort();
  for (let i = 0; i < uniq.length; i += CHUNK) {
    const chunk = uniq.slice(i, i + CHUNK);
    // 기본값(10일)일 때는 기존 캐시 키를 그대로 쓴다
    const key = maxAgeDays === 10 ? `gp:${chunk.join(',')}` : `gp:${chunk.join(',')}:age${maxAgeDays ?? 'any'}`;
    const epochFilter = maxAgeDays === null ? '' : `/epoch/%3Enow-${maxAgeDays}`;
    const { data } = await cached(key, TTL.gp, () =>
      guarded(() =>
        queryJson<GpRow>(
          `/basicspacedata/query/class/gp/NORAD_CAT_ID/${chunk.join(',')}/decay_date/null-val${epochFilter}/orderby/NORAD_CAT_ID/format/json`,
        ),
      ),
    );
    for (const r of data) {
      const info = toGpInfo(r);
      if (info) out.set(info.noradId, info);
    }
  }
  return out;
}

// 국가 코드(예: SKOR)의 궤도에 남아 있는 물체 목록 (SATCAT). 하루 한 번만 받도록 24시간 캐시한다.
export interface SatcatItem {
  noradId: string;
  name: string;
  objType: ObjType;
}
export async function stFetchSatcatByCountry(country: string): Promise<SatcatItem[]> {
  if (!/^[A-Z]{2,6}$/.test(country)) throw new SpaceTrackError('HTTP', '국가 코드 형식이 올바르지 않습니다');
  const { data } = await cached(`satcat:${country}`, 24 * 60 * 60_000, () =>
    guarded(() => queryJson<GpRow & { SATNAME?: string; OBJECT_TYPE?: string }>(`/basicspacedata/query/class/satcat/COUNTRY/${country}/DECAY/null-val/CURRENT/Y/orderby/NORAD_CAT_ID/format/json`)),
  );
  return data.map((r) => {
    const name = (r as { SATNAME?: string }).SATNAME?.trim() || r.OBJECT_NAME?.trim() || `NORAD ${r.NORAD_CAT_ID}`;
    return { noradId: String(Number(r.NORAD_CAT_ID)), name, objType: mapObjType(r.OBJECT_TYPE, name) };
  });
}

export async function stFetchTle(noradId: string | number): Promise<ParsedTle | null> {
  const id = String(Number(noradId));
  const info = (await stFetchGp([id])).get(id);
  return info ? { name: info.name, line1: info.line1, line2: info.line2 } : null;
}

export function stObjType(noradId: string | number, nameHint?: string): ObjType {
  return typeById.get(String(Number(noradId))) ?? mapObjType('', nameHint ?? '');
}

// ── 공개 CDM → SocratesRow ─────────────────────────────────
interface CdmRow {
  CDM_ID: string | number;
  CREATED?: string;
  TCA?: string;
  MIN_RNG?: string | number;
  PC?: string | number;
  SAT_1_ID: string | number;
  SAT_1_NAME?: string;
  SAT1_OBJECT_TYPE?: string;
  SAT_2_ID: string | number;
  SAT_2_NAME?: string;
  SAT2_OBJECT_TYPE?: string;
}

// 같은 두 물체의 CDM 은 갱신될 때마다 새 행이 쌓인다. 쌍(순서 무관)별로 TCA 가 가까운(±1시간) 것끼리 묶어 최신 CDM_ID 만 남긴다.
export function dedupeCdms(rows: CdmRow[]): CdmRow[] {
  const groups = new Map<string, CdmRow[]>();
  for (const r of rows) {
    const a = Number(r.SAT_1_ID);
    const b = Number(r.SAT_2_ID);
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    const list = groups.get(key) ?? [];
    list.push(r);
    groups.set(key, list);
  }
  const out: CdmRow[] = [];
  for (const list of groups.values()) {
    const clusters: CdmRow[][] = [];
    for (const r of list.sort((x, y) => (parseUtc(x.TCA) ?? '').localeCompare(parseUtc(y.TCA) ?? ''))) {
      const t = Date.parse(parseUtc(r.TCA) ?? '');
      const last = clusters[clusters.length - 1];
      const lastT = last ? Date.parse(parseUtc(last[last.length - 1]!.TCA) ?? '') : NaN;
      if (last && Math.abs(t - lastT) <= 3_600_000) last.push(r);
      else clusters.push([r]);
    }
    for (const c of clusters) out.push(c.reduce((best, r) => (Number(r.CDM_ID) > Number(best.CDM_ID) ? r : best)));
  }
  return out;
}

// MIN_RNG 단위 판별: SGP4 로 구한 TCA 거리(km)와 비교해, km 로 읽을 때와 m 로 읽을 때 중 로그 거리가 더 가까운 쪽을 다수결로 고른다.
export function inferRangeUnit(samples: { min: number; sgp4Km: number }[]): 'km' | 'm' {
  const usable = samples.filter((s) => s.min > 0 && Number.isFinite(s.sgp4Km));
  if (usable.length < 3) return 'km';
  let km = 0;
  let m = 0;
  for (const s of usable) {
    const d = Math.max(s.sgp4Km, 0.05);
    const asKm = Math.abs(Math.log(s.min / d));
    const asM = Math.abs(Math.log(s.min / 1000 / d));
    if (asM < asKm) m++;
    else km++;
  }
  return m > km ? 'm' : 'km';
}

export interface CdmResult {
  rows: SocratesRow[];
  unit: 'km' | 'm';
  withRelSpeed: number;
  total: number;
  stale: boolean;
}

export async function stFetchCdms(noradIds: string[], now: Date = new Date()): Promise<CdmResult> {
  const ids = [...new Set(noradIds.map((i) => String(Number(i))))].sort();
  const raw: CdmRow[] = [];
  let stale = false;
  // OR 조건이 없으므로 SAT_1_ID / SAT_2_ID 를 각각 한 번씩 (ID 는 콤마 목록)
  for (const field of ['SAT_1_ID', 'SAT_2_ID'] as const) {
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK);
      const r = await cached(`cdm:${field}:${chunk.join(',')}`, TTL.cdm, () =>
        guarded(() => queryJson<CdmRow>(`/basicspacedata/query/class/cdm_public/${field}/${chunk.join(',')}/TCA/%3Enow/format/json`)),
      );
      stale ||= r.stale;
      raw.push(...r.data);
    }
  }
  const horizon = now.getTime() + 14 * 86_400_000;
  const rows = dedupeCdms(raw).filter((r) => {
    const t = Date.parse(parseUtc(r.TCA) ?? '');
    return Number.isFinite(t) && t > now.getTime() - 3_600_000 && t < horizon;
  });
  if (rows.length === 0) return { rows: [], unit: 'km', withRelSpeed: 0, total: 0, stale };

  // 두 물체 TLE 를 한 번에 가져와(캐시 우선) 상대속도·거리를 SGP4 로 구한다
  const involved = rows.flatMap((r) => [String(Number(r.SAT_1_ID)), String(Number(r.SAT_2_ID))]);
  let tles = new Map<string, GpInfo>();
  try {
    tles = await stFetchGp(involved);
  } catch {
    /* TLE 를 못 받아도 CDM 자체는 쓴다 (상대속도는 미상 처리) */
  }

  const metrics = rows.map((r) => {
    const a = tles.get(String(Number(r.SAT_1_ID)));
    const b = tles.get(String(Number(r.SAT_2_ID)));
    const tca = parseUtc(r.TCA);
    return a && b && tca ? closeApproachAt([a.line1, a.line2], [b.line1, b.line2], new Date(tca)) : null;
  });
  // 실측 확인(2026-11-24): 공개 CDM 의 MIN_RNG 는 미터 단위 (예: MIN_RNG 319 + PC 1.5e-4). TLE 오차 때문에 SGP4 거리와 비교하는 추정은 쓰지 않는다.
  const unit: 'km' | 'm' = 'm';

  const out: SocratesRow[] = [];
  rows.forEach((r, i) => {
    const min = num(r.MIN_RNG);
    const tca = parseUtc(r.TCA);
    if (!tca || !Number.isFinite(min) || min < 0) return;
    typeById.set(String(Number(r.SAT_1_ID)), mapObjType(r.SAT1_OBJECT_TYPE, r.SAT_1_NAME ?? null));
    typeById.set(String(Number(r.SAT_2_ID)), mapObjType(r.SAT2_OBJECT_TYPE, r.SAT_2_NAME ?? null));
    out.push({
      id1: String(Number(r.SAT_1_ID)),
      name1: r.SAT_1_NAME?.trim() ?? '',
      dse1: 0,
      id2: String(Number(r.SAT_2_ID)),
      name2: r.SAT_2_NAME?.trim() ?? '',
      dse2: 0,
      tca,
      rangeKm: unit === 'm' ? min / 1000 : min,
      relSpeedKmS: metrics[i] ? Math.round(metrics[i]!.relSpeedKmS * 1000) / 1000 : -1, // -1 = 미상 (위험도 엔진이 Fail-safe 처리)
      maxProb: num(r.PC),
    });
  });
  return { rows: out, unit, withRelSpeed: metrics.filter(Boolean).length, total: rows.length, stale };
}
