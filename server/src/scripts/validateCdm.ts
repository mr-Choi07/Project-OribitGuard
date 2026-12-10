// 검증: Space-Track 공개 CDM 의 최근접 거리(MIN_RNG) vs 우리가 같은 TLE 를 SGP4 로 전파해 구한 최근접 거리.
// 사용: cd server; npx tsx src/scripts/validateCdm.ts   (data-real/spacetrack-cache.json 필요: 실모드로 한 번 동기화한 뒤)
import fs from 'node:fs';
import { twoline2satrec, propagate } from 'satellite.js';
import { dedupeCdms, parseUtc } from '../services/spacetrack.ts';

const cache = JSON.parse(fs.readFileSync(process.env.CACHE_FILE ?? 'data-real/spacetrack-cache.json', 'utf8'));
const gp = new Map<string, { l1: string; l2: string; name: string; epoch: string }>();
for (const [k, v] of Object.entries<any>(cache)) {
  if (!k.startsWith('gp:')) continue;
  for (const r of v.data) gp.set(String(Number(r.NORAD_CAT_ID)), { l1: r.TLE_LINE1, l2: r.TLE_LINE2, name: r.OBJECT_NAME, epoch: r.EPOCH });
}
const raw: any[] = [];
for (const [k, v] of Object.entries<any>(cache)) if (k.startsWith('cdm:')) raw.push(...v.data);
const rows = dedupeCdms(raw);
console.log('gp objects', gp.size, '| cdm rows raw', raw.length, '| dedup', rows.length);

function pos(l1: string, l2: string, t: Date) {
  const s = twoline2satrec(l1, l2);
  const p = propagate(s, t);
  return p && typeof p.position !== 'boolean' && p.position ? p.position : null;
}
const out: string[] = [];
for (const r of rows) {
  const a = gp.get(String(Number(r.SAT_1_ID)));
  const b = gp.get(String(Number(r.SAT_2_ID)));
  const tca = parseUtc(r.TCA);
  if (!a || !b || !tca) continue;
  const t0 = Date.parse(tca);
  let best = { d: Infinity, dt: 0 };
  for (let dt = -300000; dt <= 300000; dt += 100) {
    const pa = pos(a.l1, a.l2, new Date(t0 + dt));
    const pb = pos(b.l1, b.l2, new Date(t0 + dt));
    if (!pa || !pb) continue;
    const d = Math.hypot(pa.x - pb.x, pa.y - pb.y, pa.z - pb.z);
    if (d < best.d) best = { d, dt };
  }
  const cdmM = Number(r.MIN_RNG);
  const ageDays = (t0 - Date.parse(parseUtc(a.epoch) ?? tca)) / 86400000;
  const ageB = (t0 - Date.parse(parseUtc(b.epoch) ?? tca)) / 86400000;
  out.push([
    `${r.SAT_1_NAME} <> ${r.SAT_2_NAME}`,
    `TCA ${tca.slice(0, 16)}Z`,
    `CDM거리 ${cdmM}m`,
    `SGP4거리 ${(best.d * 1000).toFixed(0)}m`,
    `차이 ${Math.abs(best.d * 1000 - cdmM).toFixed(0)}m`,
    `최근접시각차 ${(best.dt / 1000).toFixed(1)}s`,
    `TLE경과 ${ageDays.toFixed(1)}/${ageB.toFixed(1)}일`,
    `Pc ${r.PC}`,
  ].join(' | '));
}
console.log(out.join('\n'));
