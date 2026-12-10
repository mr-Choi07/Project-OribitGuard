import { store } from '../store/index.ts';
import { assessRisk, levelRank } from '../lib/risk.ts';
import { tleAgeDays } from '../lib/tle.ts';
import { cleanName, fetchObjType, fetchSocrates } from './celestrak.ts';
import { latestTle, refreshStatus } from './satellites.ts';
import { notifyForRisk } from './notify.ts';
import { config } from '../config.ts';
import type { AuthUser, EventResponseRow, EventRow, NewRow, RiskLevel, RiskRow, SatelliteRow, Where } from '../types.ts';

export interface SyncState {
  running: boolean;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastRunAt: string | null;
}
const state: SyncState = { running: false, lastSuccessAt: null, lastError: null, lastRunAt: null };
export const syncState = (): SyncState => ({ ...state });

// TCA가 지난 이벤트는 1일간 보관 후 정리
const KEEP_PAST_MS = 24 * 3600 * 1000;

async function computeAndSaveRisk(
  event: EventRow,
  sat: SatelliteRow,
): Promise<{ saved: RiskRow; previousLevel: RiskLevel | null }> {
  const tle = await latestTle(sat.SAT_ID);
  const age = tle ? tleAgeDays(tle.EPOCH_DTM) : undefined;
  const result = assessRisk({
    missDistanceM: event.MISS_DISTANCE,
    tleAgeDays: age,
    relVelocityKmS: event.REL_VELOCITY,
    targetObjType: event.TARGET_OBJ_TYPE,
  });
  const fields: NewRow<'TB_RISK_ASSESSMENT'> = {
    EVENT_ID: event.EVENT_ID,
    UNCERTAINTY_FACTOR: result.uncertaintyFactor,
    REL_VEL_FACTOR: result.relVelFactor,
    CORRECTED_RISK_SCORE: result.correctedRiskScore,
    RISK_LEVEL_CD: result.riskLevel,
    DATA_ERROR_YN: result.dataError ? 'Y' : 'N',
    FAIL_SAFE_YN: result.failSafe ? 'Y' : 'N',
    NOTES: result.notes.join(' | '),
    TLE_AGE_DAYS: age === undefined ? null : Math.round(age * 100) / 100,
  };
  const [existing] = await store.find('TB_RISK_ASSESSMENT', [['EVENT_ID', '==', event.EVENT_ID]]);
  const saved =
    (existing ? await store.update('TB_RISK_ASSESSMENT', existing.RISK_ID, fields) : null) ??
    (await store.insert('TB_RISK_ASSESSMENT', fields));
  return { saved, previousLevel: existing?.RISK_LEVEL_CD ?? null };
}

// 한 위성의 모든 이벤트 위험도 재계산 (TLE 갱신 후 호출)
export async function reassessSatellite(sat: SatelliteRow): Promise<void> {
  const events = await store.find('TB_CONJUNCTION_EVENT', [['SAT_ID', '==', sat.SAT_ID]]);
  for (const e of events) {
    const { saved, previousLevel } = await computeAndSaveRisk(e, sat);
    await notifyForRisk(sat, e, saved, previousLevel);
  }
}

const TCA_MATCH_MS = 30 * 60_000;

// OG-F-008: 6시간 주기 배치. 등록된 모든 위성의 NORAD ID로 SOCRATES를 스크리닝한다.
export async function syncConjunctions(): Promise<{ skipped?: boolean; events?: number }> {
  if (state.running) return { skipped: true };
  state.running = true;
  state.lastRunAt = new Date().toISOString();
  try {
    const sats = await store.find('TB_SATELLITE');
    if (sats.length === 0) {
      state.lastSuccessAt = state.lastRunAt;
      state.lastError = null;
      return { events: 0 };
    }

    const byNorad = new Map<string, SatelliteRow[]>();
    for (const s of sats) {
      const list = byNorad.get(s.NORAD_ID) ?? [];
      list.push(s);
      byNorad.set(s.NORAD_ID, list);
    }
    const rows = await fetchSocrates([...byNorad.keys()]);
    const existing = await store.find('TB_CONJUNCTION_EVENT');
    // 같은 (위성, 상대) 쌍의 이벤트는 TCA 가 갱신 때마다 조금씩 움직이므로, 30분 이내면 같은 이벤트로 본다
    // (키를 TCA 분 단위로 비교하면 이벤트가 매번 새로 생겨 대응 상태·메모가 사라진다)
    const candidates = new Map<string, typeof existing>();
    for (const e of existing) {
      const k = `${e.SAT_ID}|${e.TARGET_NORAD_ID}`;
      const list = candidates.get(k) ?? [];
      list.push(e);
      candidates.set(k, list);
    }
    const matched = new Set<number>();
    const findExisting = (satId: number, targetId: string, tca: string): (typeof existing)[number] | undefined => {
      let best: (typeof existing)[number] | undefined;
      let bestDiff = TCA_MATCH_MS + 1;
      for (const e of candidates.get(`${satId}|${targetId}`) ?? []) {
        if (matched.has(e.EVENT_ID)) continue;
        const diff = Math.abs(new Date(e.TCA_DTM).getTime() - new Date(tca).getTime());
        if (diff < bestDiff) {
          best = e;
          bestDiff = diff;
        }
      }
      return bestDiff <= TCA_MATCH_MS ? best : undefined;
    };
    const sourceCd = config.demoMode ? 'DEMO' : config.dataSource === 'spacetrack' ? 'SPACETRACK' : 'SOCRATES';

    let count = 0;
    const seen = new Set<number>();
    for (const r of rows) {
      for (const side of [1, 2]) {
        const own = byNorad.get(side === 1 ? r.id1 : r.id2);
        if (!own) continue;
        const targetId = side === 1 ? r.id2 : r.id1;
        const targetName = cleanName(side === 1 ? r.name2 : r.name1);
        const targetType = await fetchObjType(targetId, targetName);
        for (const sat of own) {
          const data: NewRow<'TB_CONJUNCTION_EVENT'> = {
            SAT_ID: sat.SAT_ID,
            TARGET_OBJ_NAME: targetName,
            TARGET_NORAD_ID: targetId,
            TARGET_OBJ_TYPE: targetType,
            TCA_DTM: r.tca,
            MISS_DISTANCE: Math.round(r.rangeKm * 1000 * 100) / 100, // km → m
            REL_VELOCITY: r.relSpeedKmS,
            MAX_PROB: r.maxProb,
            SOURCE_CD: sourceCd,
          };
          const prev = findExisting(sat.SAT_ID, targetId, r.tca);
          if (prev) matched.add(prev.EVENT_ID);
          const event =
            (prev ? await store.update('TB_CONJUNCTION_EVENT', prev.EVENT_ID, data) : null) ??
            (await store.insert('TB_CONJUNCTION_EVENT', data));
          seen.add(event.EVENT_ID);
          const { saved, previousLevel } = await computeAndSaveRisk(event, sat);
          await notifyForRisk(sat, event, saved, previousLevel);
          count++;
        }
      }
    }

    // TCA가 지난 이벤트, 그리고 SOCRATES에서 사라진 미래 이벤트 정리
    const cutoff = Date.now() - KEEP_PAST_MS;
    for (const e of existing) {
      const t = new Date(e.TCA_DTM).getTime();
      const gone = !seen.has(e.EVENT_ID) && t > Date.now();
      if (t < cutoff || gone) {
        await store.removeWhere('TB_RISK_ASSESSMENT', [['EVENT_ID', '==', e.EVENT_ID]]);
        await store.removeWhere('TB_EVENT_RESPONSE', [['EVENT_ID', '==', e.EVENT_ID]]);
        await store.remove('TB_CONJUNCTION_EVENT', e.EVENT_ID);
      }
    }
    for (const s of sats) await refreshStatus(s);

    state.lastSuccessAt = new Date().toISOString();
    state.lastError = null;
    return { events: count };
  } catch (err) {
    state.lastError = (err as Error).message;
    throw err;
  } finally {
    state.running = false;
  }
}

// 이벤트 + 위험도 평가 + 위성명 병합 뷰
export interface EventView extends EventRow {
  SAT_NAME: string | null;
  risk: RiskRow | null;
  response: EventResponseRow | null;
}

export async function eventViews(events: EventRow[]): Promise<EventView[]> {
  if (events.length === 0) return [];
  const risks = await store.find('TB_RISK_ASSESSMENT', [['EVENT_ID', 'in', events.map((e) => e.EVENT_ID)]]);
  const riskByEvent = new Map(risks.map((r) => [r.EVENT_ID, r]));
  const responses = await store.find('TB_EVENT_RESPONSE', [['EVENT_ID', 'in', events.map((e) => e.EVENT_ID)]]);
  const responseByEvent = new Map(responses.map((r) => [r.EVENT_ID, r]));
  const sats = await store.find('TB_SATELLITE', [['SAT_ID', 'in', [...new Set(events.map((e) => e.SAT_ID))]]]);
  const satById = new Map(sats.map((s) => [s.SAT_ID, s]));
  return events.map((e) => ({
    ...e,
    SAT_NAME: satById.get(e.SAT_ID)?.SAT_NAME ?? null,
    risk: riskByEvent.get(e.EVENT_ID) ?? null,
    response: responseByEvent.get(e.EVENT_ID) ?? null,
  }));
}

export async function userEvents(
  user: AuthUser,
  { satId, from, to }: { satId?: number; from?: string; to?: string } = {},
): Promise<EventView[]> {
  const sats = await store.find('TB_SATELLITE', [['OWNER_USER_ID', '==', user.uid]]);
  const ids = sats.map((s) => s.SAT_ID).filter((id) => satId === undefined || id === satId);
  if (ids.length === 0) return [];
  const where: Where = [['SAT_ID', 'in', ids]];
  if (from) where.push(['TCA_DTM', '>=', from]);
  if (to) where.push(['TCA_DTM', '<', to]);
  return eventViews(await store.find('TB_CONJUNCTION_EVENT', where));
}

// 위험도 높은 순, 같으면 TCA 빠른 순
export function sortByRisk(views: EventView[]): EventView[] {
  return [...views].sort((a, b) => {
    const r = levelRank(a.risk?.RISK_LEVEL_CD) - levelRank(b.risk?.RISK_LEVEL_CD);
    return r !== 0 ? r : a.TCA_DTM.localeCompare(b.TCA_DTM);
  });
}
