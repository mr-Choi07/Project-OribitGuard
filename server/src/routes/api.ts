import { Router, type NextFunction, type Request, type Response } from 'express';
import type { AuthUser, EventRow, RiskLevel, UserRow } from '../types.ts';
import type { TrackPoint } from '../services/orbit.ts';
import { requireAdmin, requireAuth } from '../auth.ts';
import { store } from '../store/index.ts';
import { RECOMMENDATIONS, RISK_LEVELS, summaryBucket } from '../lib/risk.ts';
import { kstDateString, kstDayRange } from '../lib/time.ts';
import { OLD_TLE_DAYS, HttpError, sourceError, deleteSatellite, latestTle, ownedSatellite, refreshTle, registerSatellite, withTleInfo } from '../services/satellites.ts';
import { eventViews, reassessSatellite, sortByRisk, syncConjunctions, syncState, userEvents } from '../services/conjunctions.ts';
import { distanceSeries, groundTrack } from '../services/orbit.ts';
import { fetchTle } from '../services/celestrak.ts';
import { tleAgeDays } from '../lib/tle.ts';
import { chat, type ChatTurn } from '../services/ai.ts';
import { config } from '../config.ts';
import { spaceTrackStatus } from '../services/spacetrack.ts';
import { buildPlan, defaultStation, type Plan } from '../services/plan.ts';
import { requiredDvs, simulateManeuver } from '../lib/maneuver.ts';
import { RESPONSE_STATUSES, type ResponseStatus } from '../types.ts';
import { DEMO_FLEET, demoDistanceSeries } from '../demo/demoData.ts';
import { defaultAlarm } from '../services/notify.ts';
import { koreaLayer, partnerMarkers } from '../services/globe.ts';
import { createLimiter } from '../lib/rateLimit.ts';

export const api = Router();

type Handler = (req: Request, res: Response) => Promise<unknown>;
// 핸들러가 값을 반환하면 JSON으로 응답하고, 직접 응답을 보낸 경우(undefined)는 그대로 둔다
const wrap =
  (fn: Handler) =>
  (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res).then((v) => {
      if (v !== undefined && !res.headersSent) res.json(v);
    }, next);
  };

// :id 같은 숫자 경로 파라미터
function idParam(req: Request, name = 'id'): number {
  const n = Number(req.params[name]);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, '잘못된 ID입니다', 'ID_INVALID');
  return n;
}

api.get('/health', (_req, res) =>
  res.json({
    ok: true,
    demo: config.demoMode,
    source: config.demoMode ? 'demo' : config.dataSource,
    spaceTrack: config.dataSource === 'spacetrack' ? spaceTrackStatus() : undefined,
    sync: syncState(),
  }));
api.use(requireAuth);

// ---------- 계정 (OG-F-001, 016) ----------
api.get('/me', wrap(async (req) => req.userRow));

api.patch('/me', wrap(async (req) => {
  const { name, pushToken } = (req.body ?? {}) as { name?: unknown; pushToken?: unknown };
  const patch: Partial<UserRow> = {};
  if (name !== undefined) {
    if (typeof name !== 'string' || !name.trim() || name.length > 50) throw new HttpError(400, '이름은 1~50자여야 합니다', 'NAME_INVALID');
    patch.USER_NAME = name.trim();
  }
  if (pushToken !== undefined) patch.PUSH_TOKEN = pushToken ? String(pushToken).slice(0, 200) : null;
  return store.update('TB_USER', req.user.uid, patch, { actor: req.user.uid });
}));

api.delete('/me', wrap(async (req, res) => {
  const sats = await store.find('TB_SATELLITE', [['OWNER_USER_ID', '==', req.user.uid]]);
  for (const s of sats) await deleteSatellite(req.user, s.SAT_ID);
  for (const t of ['TB_NOTIFICATION', 'TB_NOTIFICATION_SETTING', 'TB_AI_CHAT_LOG'] as const) {
    await store.removeWhere(t, [['USER_ID', '==', req.user.uid]]);
  }
  await store.remove('TB_USER', req.user.uid);
  res.status(204).end();
}));

// ---------- 위성 (OG-F-003, 005~007) ----------
api.get('/satellites', wrap(async (req) => {
  const sats = await store.find('TB_SATELLITE', [['OWNER_USER_ID', '==', req.user.uid]], { orderBy: 'SAT_ID' });
  return Promise.all(sats.map(withTleInfo));
}));

api.get('/satellites/status', wrap(async (req) => {
  const sats = await store.find('TB_SATELLITE', [['OWNER_USER_ID', '==', req.user.uid]], { orderBy: 'SAT_ID' });
  return Promise.all(sats.map(async (s) => {
    const i = await withTleInfo(s);
    return { SAT_ID: i.SAT_ID, SAT_NAME: i.SAT_NAME, NORAD_ID: i.NORAD_ID, STATUS_CD: i.STATUS_CD, TLE_EPOCH_DTM: i.TLE_EPOCH_DTM, TLE_AGE_DAYS: i.TLE_AGE_DAYS };
  }));
}));

api.post('/satellites', wrap(async (req, res) => {
  const sat = await registerSatellite(req.user, req.body?.noradId);
  syncConjunctions().catch((e) => console.warn('[sync] after register failed:', e.message));
  res.status(201);
  return sat;
}));

api.post('/satellites/:id/refresh', wrap(async (req) => {
  const sat = await ownedSatellite(req.user, idParam(req));
  const { changed, sat: updated } = await refreshTle(sat, req.user.uid);
  if (changed) await reassessSatellite(updated);
  return { changed, satellite: await withTleInfo(updated) };
}));

api.delete('/satellites/:id', wrap(async (req, res) => {
  await deleteSatellite(req.user, idParam(req));
  res.status(204).end();
}));

// 지상궤적. TB_ORBIT_CACHE를 우선 조회하고 미스 시 SGP4로 재계산 (OG-F-007)
api.get('/satellites/:id/orbit', wrap(async (req) => {
  const sat = await ownedSatellite(req.user, idParam(req));
  const tle = await latestTle(sat.SAT_ID);
  if (!tle) throw new HttpError(409, 'TLE가 없습니다. 먼저 TLE를 등록하세요', 'NO_TLE');
  const minutes = Math.min(Math.max(Number(req.query.minutes) || 180, 10), 1440);
  const cacheKey = `ORBIT:${tle.TLE_ID}:${minutes}`;
  const bucket = Math.floor(Date.now() / (10 * 60 * 1000)); // 10분 단위 캐시

  const [hit] = await store.find('TB_ORBIT_CACHE', [['CACHE_KEY', '==', cacheKey], ['BUCKET', '==', bucket]]);
  let points: TrackPoint[];
  if (hit) {
    points = JSON.parse(hit.POINTS) as TrackPoint[];
  } else {
    points = groundTrack(tle.TLE_LINE1, tle.TLE_LINE2, { minutes });
    await store.removeWhere('TB_ORBIT_CACHE', [['CACHE_KEY', '==', cacheKey]]);
    await store.insert('TB_ORBIT_CACHE', {
      SAT_ID: sat.SAT_ID, CACHE_KEY: cacheKey, BUCKET: bucket, CALC_DTM: new Date().toISOString(),
      POSITION_VEC: JSON.stringify([points[0]?.lat, points[0]?.lon, points[0]?.altKm]), POINTS: JSON.stringify(points),
    });
  }
  const age = tleAgeDays(tle.EPOCH_DTM);
  return {
    satellite: sat.SAT_NAME, cached: Boolean(hit), points, station: await defaultStation(),
    tleAgeDays: Math.round(age * 100) / 100,
    warning: age >= OLD_TLE_DAYS ? `TLE가 ${Math.floor(age)}일 지나 궤도 정확도가 떨어질 수 있습니다` : null,
  };
}));

// 지구본: 내 위성과 접근하는 물체의 접근 지점 + 한국 위성 위치(스냅샷)
api.get('/globe', wrap(async (req) => {
  const [partners, korea] = [await partnerMarkers(req.user), koreaLayer()];
  return { generatedAt: new Date().toISOString(), partners, korea };
}));

// ---------- 충돌분석 (OG-F-004, 008~012) ----------
api.get('/risk/summary', wrap(async (req) => {
  // date 를 주면 해당 KST 하루, 없으면 "지금부터 24시간" (자정 직전에도 요약이 비지 않도록)
  const dateQ = typeof req.query.date === 'string' ? req.query.date : null;
  const range = dateQ
    ? kstDayRange(dateQ)
    : { start: new Date().toISOString(), end: new Date(Date.now() + 24 * 3_600_000).toISOString() };
  if (!range) throw new HttpError(400, 'date는 YYYY-MM-DD 형식이어야 합니다', 'DATE_INVALID');
  const date = dateQ ?? kstDateString();
  const sats = await store.find('TB_SATELLITE', [['OWNER_USER_ID', '==', req.user.uid]]);
  const events = sats.length ? await userEvents(req.user, { from: range.start, to: range.end }) : [];
  const counts = { high: 0, caution: 0, safe: 0 };
  for (const e of events) counts[summaryBucket(e.risk?.RISK_LEVEL_CD ?? 'HIGH')]++;
  return { date, satelliteCount: sats.length, counts, total: events.length };
}));

api.get('/conjunctions/upcoming', wrap(async (req) => {
  const now = new Date().toISOString();
  const events = await userEvents(req.user, { from: now });
  const top = sortByRisk(events.filter((e) => e.risk && ['CRITICAL', 'HIGH'].includes(e.risk.RISK_LEVEL_CD)));
  return { event: top[0] ?? null };
}));

api.get('/conjunctions', wrap(async (req) => {
  const satId = req.query.satId !== undefined ? Number(req.query.satId) : undefined;
  const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 30);
  const from = new Date().toISOString();
  const to = new Date(Date.now() + days * 86_400_000).toISOString();
  const events = sortByRisk(await userEvents(req.user, { satId, from, to }));
  return { events, sync: syncState() };
}));

api.get('/conjunctions/:id', wrap(async (req) => {
  const [view] = await eventViews([await ownedEvent(req.user, idParam(req))]);
  const sat = await store.get('TB_SATELLITE', view.SAT_ID);
  const level = view.risk?.RISK_LEVEL_CD ?? 'HIGH';
  const r = view.risk;
  return {
    event: view,
    satellite: sat,
    basis: r && {
      formula: '위험 점수 = 최근접 거리(km) ÷ (데이터 오래됨 보정 × 속도 보정)',
      missDistanceKm: view.MISS_DISTANCE / 1000,
      uncertaintyFactor: r.UNCERTAINTY_FACTOR,
      relVelFactor: r.REL_VEL_FACTOR,
      correctedRiskScore: r.CORRECTED_RISK_SCORE,
      tleAgeDays: r.TLE_AGE_DAYS,
      dataError: r.DATA_ERROR_YN === 'Y',
      failSafe: r.FAIL_SAFE_YN === 'Y',
      notes: r.NOTES ? r.NOTES.split(' | ') : [],
    },
    recommendations: RECOMMENDATIONS[level],
  };
}));

// TCA ±24h 거리-시간 그래프 (OG-F-010)
api.get('/conjunctions/:id/series', wrap(async (req) => {
  const event = await ownedEvent(req.user, idParam(req));
  const ownTle = await latestTle(event.SAT_ID);
  if (!ownTle) throw new HttpError(409, 'TLE가 없습니다', 'NO_TLE');
  const bucket = Math.floor(Date.now() / (30 * 60 * 1000));
  const cacheKey = `SERIES:v2:${event.EVENT_ID}:${ownTle.TLE_ID}`;
  const [hit] = await store.find('TB_ORBIT_CACHE', [['CACHE_KEY', '==', cacheKey], ['BUCKET', '==', bucket]]);
  if (hit) return { cached: true, tca: event.TCA_DTM, series: JSON.parse(hit.POINTS), socratesMissKm: event.MISS_DISTANCE / 1000 };

  if (config.demoMode) {
    return {
      cached: false, demo: true, tca: event.TCA_DTM, socratesMissKm: event.MISS_DISTANCE / 1000,
      series: demoDistanceSeries(event.MISS_DISTANCE / 1000, event.REL_VELOCITY, event.TCA_DTM),
    };
  }
  let target;
  try { target = await fetchTle(event.TARGET_NORAD_ID); } catch { throw new HttpError(503, '대상 물체 TLE 조회에 실패했습니다', 'CELESTRAK_DOWN'); }
  if (!target) throw new HttpError(404, '대상 물체 TLE를 찾을 수 없습니다', 'TARGET_TLE_NOT_FOUND');
  const series = distanceSeries([ownTle.TLE_LINE1, ownTle.TLE_LINE2], [target.line1, target.line2], event.TCA_DTM);
  await store.removeWhere('TB_ORBIT_CACHE', [['CACHE_KEY', '==', cacheKey]]);
  await store.insert('TB_ORBIT_CACHE', {
    SAT_ID: event.SAT_ID, CACHE_KEY: cacheKey, BUCKET: bucket, CALC_DTM: new Date().toISOString(),
    POSITION_VEC: '', POINTS: JSON.stringify(series),
  });
  return { cached: false, tca: event.TCA_DTM, series, socratesMissKm: event.MISS_DISTANCE / 1000 };
}));

async function ownedEvent(user: AuthUser, id: number): Promise<EventRow> {
  const event = await store.get('TB_CONJUNCTION_EVENT', id);
  if (!event) throw new HttpError(404, '이벤트를 찾을 수 없습니다', 'EVENT_NOT_FOUND');
  await ownedSatellite(user, event.SAT_ID);
  return event;
}

// ---------- 알림 (OG-F-012, 013) ----------
api.get('/notifications/timeline', wrap(async (req) => {
  const events = await userEvents(req.user, { from: new Date().toISOString() });
  return { events: events.sort((a, b) => a.TCA_DTM.localeCompare(b.TCA_DTM)) };
}));

api.get('/notifications/history', wrap(async (req) =>
  store.find('TB_NOTIFICATION', [['USER_ID', '==', req.user.uid]], { orderBy: 'SENT_DTM', desc: true, limit: 50 })));

api.get('/notification-settings', wrap(async (req) => {
  const rows = await store.find('TB_NOTIFICATION_SETTING', [['USER_ID', '==', req.user.uid]]);
  return RISK_LEVELS.map((level) => {
    const row = rows.find((r) => r.RISK_LEVEL_CD === level);
    return { RISK_LEVEL_CD: level, ALARM_YN: row ? row.ALARM_YN : defaultAlarm(level) ? 'Y' : 'N' };
  });
}));

api.put('/notification-settings/:level', wrap(async (req) => {
  const level = req.params.level as RiskLevel;
  if (!RISK_LEVELS.includes(level)) throw new HttpError(400, '알 수 없는 위험도 등급입니다', 'LEVEL_INVALID');
  const body = (req.body ?? {}) as { alarm?: unknown };
  const yn = body.alarm === true || body.alarm === 'Y' ? 'Y' : 'N';
  const [row] = await store.find('TB_NOTIFICATION_SETTING', [['USER_ID', '==', req.user.uid], ['RISK_LEVEL_CD', '==', level]]);
  if (row) return store.update('TB_NOTIFICATION_SETTING', row.SETTING_ID, { ALARM_YN: yn }, { actor: req.user.uid });
  return store.insert('TB_NOTIFICATION_SETTING', { USER_ID: req.user.uid, RISK_LEVEL_CD: level, ALARM_YN: yn }, { actor: req.user.uid });
}));

// ---------- AI (OG-F-014, 015) ----------
// AI 호출 제한: IP당 시간당 30회, 전체 시간당 300회 (AI_RATE_PER_HOUR / AI_RATE_TOTAL_PER_HOUR 로 조정)
const aiLimiter = createLimiter({
  windowMs: 3_600_000,
  maxPerKey: Number(process.env.AI_RATE_PER_HOUR) || 30,
  maxTotal: Number(process.env.AI_RATE_TOTAL_PER_HOUR) || 300,
});
api.post('/ai/chat', aiLimiter.middleware, wrap(async (req) => {
  const q = String((req.body as { question?: unknown } | undefined)?.question ?? '').trim();
  if (!q) throw new HttpError(400, '질문을 입력하세요', 'QUESTION_EMPTY');
  if (q.length > 500) throw new HttpError(400, '질문은 500자 이내여야 합니다', 'QUESTION_TOO_LONG');
  // 이어지는 질문을 위한 최근 대화(최대 8개, 각 1500자). 형식이 맞지 않는 항목은 버린다
  const rawHist = (req.body as { history?: unknown } | undefined)?.history;
  const history: ChatTurn[] = Array.isArray(rawHist)
    ? rawHist
        .filter((h): h is ChatTurn => !!h && typeof h === 'object' && ((h as ChatTurn).role === 'user' || (h as ChatTurn).role === 'assistant') && typeof (h as ChatTurn).content === 'string' && (h as ChatTurn).content.trim().length > 0)
        .slice(-8)
        .map((h) => ({ role: h.role, content: h.content.slice(0, 1500) }))
    : [];
  return chat(req.user, q, history);
}));

api.get('/ai/status', wrap(async (req) => {
  const n = (await store.find('TB_SATELLITE', [['OWNER_USER_ID', '==', req.user.uid]])).length;
  return { satelliteCount: n };
}));

api.get('/ai/history', wrap(async (req) =>
  (await store.find('TB_AI_CHAT_LOG', [['USER_ID', '==', req.user.uid]], { orderBy: 'CHAT_ID', desc: true, limit: 30 })).reverse()));

api.post('/admin/sync', requireAdmin, wrap(async () => {
  try {
    return await syncConjunctions();
  } catch (e) {
    throw sourceError(e);
  }
}));

// ---------- 기동 마감 · 회피기동 시뮬레이터 · 대응 상태 (OG-F-017~019) ----------
api.get('/conjunctions/:id/plan', wrap(async (req) => {
  const event = await ownedEvent(req.user, idParam(req));
  const sat = await ownedSatellite(req.user, event.SAT_ID);
  const plan = await buildPlan(sat, event);
  if (!plan) throw new HttpError(409, 'TLE가 없어 교신 계획을 계산할 수 없습니다', 'NO_TLE');
  return { plan };
}));

// Δv(cm/s)와 기동 시점(교신 번호)을 주면 새 최근접거리와 위험도를 다시 계산한다
api.post('/conjunctions/:id/maneuver', wrap(async (req) => {
  const body = (req.body ?? {}) as { dvCms?: unknown; passIndex?: unknown; leadHours?: unknown };
  const dvCms = Number(body.dvCms);
  if (!Number.isFinite(dvCms) || dvCms <= 0 || dvCms > 200) {
    throw new HttpError(400, 'Δv는 0 초과 200 cm/s 이하여야 합니다', 'DV_INVALID');
  }
  const event = await ownedEvent(req.user, idParam(req));
  const sat = await ownedSatellite(req.user, event.SAT_ID);
  const plan = await buildPlan(sat, event);
  if (!plan) throw new HttpError(409, 'TLE가 없어 계산할 수 없습니다', 'NO_TLE');
  if (plan.status === 'EXPIRED') throw new HttpError(409, '이미 지나간 이벤트입니다', 'EVENT_EXPIRED');

  const tcaMs = new Date(event.TCA_DTM).getTime();
  let burnAt: number;
  if (body.passIndex !== undefined) {
    const p = plan.passes.find((x) => x.index === Number(body.passIndex));
    if (!p) throw new HttpError(400, '존재하지 않는 교신 번호입니다', 'PASS_INVALID');
    burnAt = new Date(p.tMax).getTime();
  } else if (body.leadHours !== undefined) {
    const h = Number(body.leadHours);
    if (!Number.isFinite(h) || h <= 0 || h > 14 * 24) throw new HttpError(400, '기동 시점(leadHours)이 올바르지 않습니다', 'LEAD_INVALID');
    burnAt = tcaMs - h * 3_600_000; // "N시간 전에 기동했다면" 가정 시나리오
  } else if (plan.deadlineAt) {
    burnAt = new Date(plan.deadlineAt).getTime(); // 기본: 마지막 가능 교신에서 기동
  } else {
    burnAt = tcaMs - 12 * 3_600_000; // 가능한 교신이 없으면 12시간 전 가정
  }
  const leadSec = (tcaMs - burnAt) / 1000;
  if (leadSec <= 0) throw new HttpError(400, '기동 시점이 TCA 이후입니다', 'LEAD_INVALID');
  // 이미 지난 시각이면 현실에서는 실행할 수 없는 가정 시나리오다
  const hypothetical = burnAt <= Date.now();

  const [risk] = await store.find('TB_RISK_ASSESSMENT', [['EVENT_ID', '==', event.EVENT_ID]]);
  const common = {
    missDistanceM: event.MISS_DISTANCE,
    relVelocityKmS: event.REL_VELOCITY,
    tleAgeDays: risk?.TLE_AGE_DAYS ?? null,
    targetObjType: event.TARGET_OBJ_TYPE,
    leadSec,
    meanMotionRadS: plan.meanMotionRadS,
  };
  const dvMs = dvCms / 100;
  const out = simulateManeuver({ ...common, dvMs });
  const brief = (r: typeof out.after): { level: RiskLevel; score: number } => ({ level: r.riskLevel, score: r.correctedRiskScore });
  return {
    dvCms,
    burnAt: new Date(burnAt).toISOString(),
    hypothetical,
    leadHours: Math.round((leadSec / 3600) * 10) / 10,
    displacementM: Math.round(out.displacement.totalM),
    missM: {
      before: Math.round(out.missM.before),
      typical: Math.round(out.missM.typical),
      best: Math.round(out.missM.best),
      worst: Math.round(out.missM.worst),
    },
    before: brief(out.before),
    after: brief(out.after),
    afterWorst: brief(out.afterWorst),
    required: requiredDvs(common).map((r) => ({ level: r.level, dvCms: Math.round(r.dvMs * 1000) / 10 })),
    model: 'CW 선형화(원형궤도 근사) · 이동량이 기존 miss 벡터와 직교한다고 가정한 대표값',
  };
}));

api.get('/conjunctions/:id/response', wrap(async (req) => {
  const event = await ownedEvent(req.user, idParam(req));
  const [row] = await store.find('TB_EVENT_RESPONSE', [['EVENT_ID', '==', event.EVENT_ID]]);
  return { status: row?.STATUS_CD ?? 'NEW', memo: row?.MEMO ?? '', updatedAt: row?.MDTM ?? null };
}));

api.put('/conjunctions/:id/response', wrap(async (req) => {
  const body = (req.body ?? {}) as { status?: unknown; memo?: unknown };
  const event = await ownedEvent(req.user, idParam(req));
  const [row] = await store.find('TB_EVENT_RESPONSE', [['EVENT_ID', '==', event.EVENT_ID]]);
  const status = (body.status ?? row?.STATUS_CD ?? 'NEW') as ResponseStatus;
  if (!RESPONSE_STATUSES.includes(status)) throw new HttpError(400, '알 수 없는 대응 상태입니다', 'STATUS_INVALID');
  const memo = body.memo === undefined ? row?.MEMO ?? '' : String(body.memo).slice(0, 300);
  const saved = row
    ? await store.update('TB_EVENT_RESPONSE', row.RESP_ID, { STATUS_CD: status, MEMO: memo }, { actor: req.user.uid })
    : await store.insert('TB_EVENT_RESPONSE', { EVENT_ID: event.EVENT_ID, USER_ID: req.user.uid, STATUS_CD: status, MEMO: memo }, { actor: req.user.uid });
  return { status: saved?.STATUS_CD ?? status, memo: saved?.MEMO ?? memo, updatedAt: saved?.MDTM ?? null };
}));

// 홈 "지금 조치 필요": 아직 처리 안 한 위급/고위험 이벤트를 기동 마감이 임박한 순으로
api.get('/actions', wrap(async (req) => {
  const events = (await userEvents(req.user, { from: new Date().toISOString() })).filter(
    (e) => e.risk && ['CRITICAL', 'HIGH'].includes(e.risk.RISK_LEVEL_CD) && !['DONE', 'IGNORED'].includes(e.response?.STATUS_CD ?? 'NEW'),
  );
  const sats = new Map<number, Awaited<ReturnType<typeof ownedSatellite>>>();
  const items: { event: (typeof events)[number]; plan: Pick<Plan, 'status' | 'deadlineAt' | 'decideBy' | 'hoursToDeadline' | 'passesLeft'> | null }[] = [];
  for (const e of events) {
    if (!sats.has(e.SAT_ID)) sats.set(e.SAT_ID, await ownedSatellite(req.user, e.SAT_ID));
    const p = await buildPlan(sats.get(e.SAT_ID)!, e);
    items.push({ event: e, plan: p && { status: p.status, deadlineAt: p.deadlineAt, decideBy: p.decideBy, hoursToDeadline: p.hoursToDeadline, passesLeft: p.passesLeft } });
  }
  // 아직 손쓸 수 있는 건을 마감 임박순으로 먼저, 이미 기동이 불가능한(MISSED) 건은 TCA 빠른 순으로 뒤에 둔다
  const rank = (x: (typeof items)[number]): number =>
    x.plan?.status === 'MISSED' ? 1e6 + new Date(x.event.TCA_DTM).getTime() / 1e9 : x.plan?.hoursToDeadline ?? 1e5;
  items.sort((a, b) => rank(a) - rank(b));
  return { items: items.slice(0, 10), total: items.length };
}));

// ---------- 시연 (DEMO_MODE 에서만) ----------
function requireDemo(_req: Request, _res: Response, next: NextFunction): void {
  if (!config.demoMode) next(new HttpError(404, '시연 모드가 꺼져 있습니다', 'DEMO_OFF'));
  else next();
}

// 데모 위성 3기를 한 번에 등록하고 근접이벤트까지 생성한다
api.post('/demo/seed', requireDemo, wrap(async (req) => {
  const have = new Set((await store.find('TB_SATELLITE', [['OWNER_USER_ID', '==', req.user.uid]])).map((s) => s.NORAD_ID));
  for (const id of DEMO_FLEET) {
    if (!have.has(id)) await registerSatellite(req.user, id);
  }
  await syncConjunctions();
  return { satellites: (await store.find('TB_SATELLITE', [['OWNER_USER_ID', '==', req.user.uid]])).length };
}));

// 리허설 반복용: 내 위성·이벤트·알림을 모두 지우고 처음 상태로 되돌린다
api.post('/demo/reset', requireDemo, wrap(async (req) => {
  const sats = await store.find('TB_SATELLITE', [['OWNER_USER_ID', '==', req.user.uid]]);
  for (const s of sats) await deleteSatellite(req.user, s.SAT_ID);
  for (const t of ['TB_NOTIFICATION', 'TB_NOTIFICATION_SETTING', 'TB_AI_CHAT_LOG'] as const) {
    await store.removeWhere(t, [['USER_ID', '==', req.user.uid]]);
  }
  return { ok: true };
}));
