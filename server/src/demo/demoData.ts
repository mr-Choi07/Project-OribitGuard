// 시연(DEMO_MODE) 전용 데이터 생성기.
// 외부 API(CelesTrak) 없이도 위성 등록 → TLE → 근접이벤트 → 위험도 → 그래프 흐름이 끝까지 동작하도록
// 결정적(deterministic)인 합성 TLE·이벤트를 만든다. 화면에는 반드시 "DEMO" 로 표시한다.
import type { ObjType } from '../types.ts';
import { seriesOffsets } from '../lib/series.ts';
import type { ParsedTle } from '../lib/tle.ts';
import type { SocratesRow } from '../services/celestrak.ts';

const DAY_MS = 86_400_000;

// 이름이 알려진 실제 NORAD ID (궤도 경사·평균운동은 대략값)
const KNOWN: Record<string, { name: string; inc: number; mm: number }> = {
  '25544': { name: 'ISS (ZARYA)', inc: 51.6314, mm: 15.4879 },
  '20580': { name: 'HST', inc: 28.4699, mm: 15.0928 },
  '27424': { name: 'AQUA', inc: 98.2, mm: 14.5712 },
  '25994': { name: 'TERRA', inc: 98.2, mm: 14.5712 },
  '39084': { name: 'LANDSAT 8', inc: 98.2, mm: 14.5712 },
  '43013': { name: 'NOAA 20', inc: 98.7, mm: 14.1952 },
  '33591': { name: 'NOAA 19', inc: 99.1, mm: 14.1264 },
  '40697': { name: 'SENTINEL-2A', inc: 98.57, mm: 14.3082 },
  '53495': { name: 'STARLINK-4429', inc: 97.2855, mm: 15.3344 },
};

export function hash(input: string): number {
  let h = 2166136261;
  for (const ch of input) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pick<T>(arr: T[], seed: number): T {
  return arr[seed % arr.length]!;
}

export function tleChecksum(line: string): number {
  let sum = 0;
  for (const ch of line.slice(0, 68)) {
    if (ch >= '0' && ch <= '9') sum += Number(ch);
    else if (ch === '-') sum += 1;
  }
  return sum % 10;
}

export function demoSatName(norad: string): string {
  return KNOWN[norad]?.name ?? `CUBESAT-${norad}`;
}

// 시연용 TLE 경과일: 3기 중 하나는 "갱신 필요" 배지가 보이도록 일부러 오래된 값을 준다
// 시연 3기: 정상(ISS 7시간) / 갱신 필요(STARLINK 3.2일) / 정상(큐브샛 14시간)
const FLEET_AGE_DAYS: Record<string, number> = { '25544': 0.3, '53495': 3.2, '90001': 0.6 };

export function demoTleAgeDays(norad: string): number {
  return FLEET_AGE_DAYS[norad] ?? [0.4, 1.6, 3.2][Number(norad) % 3]!;
}

function epochParts(date: Date): { yy: string; ddd: string } {
  const y = date.getUTCFullYear();
  const start = Date.UTC(y, 0, 1);
  const day = (date.getTime() - start) / DAY_MS + 1;
  const whole = Math.floor(day);
  const frac = (day - whole).toFixed(8).slice(1); // ".12345678"
  return { yy: String(y % 100).padStart(2, '0'), ddd: `${String(whole).padStart(3, '0')}${frac}` };
}

export function demoTle(noradId: string, { fresh = false, now = new Date() } = {}): ParsedTle {
  const norad = String(Number(noradId));
  const seed = hash(norad);
  const known = KNOWN[norad];
  const inc = known?.inc ?? pick([51.6, 53.0, 82.5, 97.4, 98.0, 97.8], seed);
  const mm = known?.mm ?? 15.1 + ((seed >>> 4) % 40) / 100; // 15.10 ~ 15.49 rev/day (고도 약 400~550km)
  const raan = (seed % 36000) / 100;
  const argp = ((seed >>> 8) % 36000) / 100;
  const ma = ((seed >>> 12) % 36000) / 100;
  const ecc = String(((seed >>> 3) % 20000) + 1).padStart(7, '0'); // 0.0000001~0.0020001
  const rev = String((seed % 90000) + 1000).padStart(5, '0');

  const epoch = new Date(now.getTime() - (fresh ? 0 : demoTleAgeDays(norad) * DAY_MS));
  const { yy, ddd } = epochParts(epoch);
  const n5 = norad.padStart(5, '0').slice(-5);

  const l1 = `1 ${n5}U 24001A   ${yy}${ddd}  .00001000  00000-0  10000-3 0  999`;
  const l2 =
    `2 ${n5} ${inc.toFixed(4).padStart(8)} ${raan.toFixed(4).padStart(8)} ${ecc} ` +
    `${argp.toFixed(4).padStart(8)} ${ma.toFixed(4).padStart(8)} ${mm.toFixed(8).padStart(11)}${rev}`;
  return {
    name: demoSatName(norad),
    line1: `${l1}${tleChecksum(l1)}`,
    line2: `${l2}${tleChecksum(l2)}`,
  };
}

interface Template {
  name: string;
  type: ObjType;
  missM: number;
  relV: number;
  hoursAhead: number;
}

// 위험도 5단계가 모두 보이도록 거리·속도를 섞은 시나리오 (TLE 경과 약 0.3~3일 기준)
// 기준시각은 6시간 단위로 고정되므로 "지금부터 TCA까지"는 (hoursAhead-6, hoursAhead] 범위에서 흔들린다.
// 시연 핵심 이벤트(SL-16 R/B, 위급)는 TCA까지 17~23시간이 되도록 23시간에 두어, 기동 마감 타임라인이
// 항상 "교신 여러 번 남음"으로 보이게 했다. 앞쪽 이벤트는 마감이 임박하거나 지난 사례(긴급/경과)로 보인다.
const TEMPLATES: Template[] = [
  { name: 'COSMOS 1408 DEB', type: 'DEBRIS', missM: 480, relV: 14.2, hoursAhead: 9 },
  { name: 'STARLINK-30211', type: 'PAYLOAD', missM: 7800, relV: 7.4, hoursAhead: 12 },
  { name: 'IRIDIUM 33 DEB', type: 'DEBRIS', missM: 12500, relV: 9.6, hoursAhead: 15 },
  { name: 'CZ-4C R/B', type: 'ROCKET_BODY', missM: 23000, relV: 3.1, hoursAhead: 18 },
  { name: 'PLANET SKYSAT-C12', type: 'PAYLOAD', missM: 45000, relV: 5.0, hoursAhead: 21 },
  { name: 'SL-16 R/B', type: 'ROCKET_BODY', missM: 4200, relV: 10.8, hoursAhead: 23 },
  { name: 'FENGYUN 1C DEB', type: 'DEBRIS', missM: 1350, relV: 13.1, hoursAhead: 30 },
  { name: 'ONEWEB-0412', type: 'PAYLOAD', missM: 16000, relV: 6.2, hoursAhead: 41 },
  { name: 'COSMOS 2251 DEB', type: 'DEBRIS', missM: 38000, relV: 12.0, hoursAhead: 55 },
];

// 6시간 단위로 기준시각을 고정해 같은 구간에서는 이벤트가 바뀌지 않게 한다 (중복 알림·깜빡임 방지)
function anchor(now: Date): number {
  const slot = 6 * 3_600_000;
  return Math.floor(now.getTime() / slot) * slot;
}

export function demoSocratesRows(noradIds: string[], now = new Date()): SocratesRow[] {
  const base = anchor(now);
  const rows: SocratesRow[] = [];
  for (const id of noradIds) {
    const seed = hash(id);
    const count = 7 + (seed % 3); // 위성당 7~9건
    for (let i = 0; i < count; i++) {
      const t = TEMPLATES[i % TEMPLATES.length]!; // 위성마다 같은 시나리오 세트, 거리·시각만 소폭 변주
      const jitter = 0.85 + (((seed >>> (i + 1)) % 30) / 100); // 0.85~1.14
      const tca = new Date(base + (t.hoursAhead + (hash(`${id}:${i}`) % 5) * 0.2) * 3_600_000);
      const targetId = String(60000 + (hash(`${id}:${t.name}`) % 9000));
      rows.push({
        id1: id,
        name1: demoSatName(id),
        dse1: 1,
        id2: targetId,
        name2: t.name,
        dse2: 1,
        tca: tca.toISOString(),
        rangeKm: (t.missM * jitter) / 1000,
        relSpeedKmS: Math.round(t.relV * jitter * 100) / 100,
        maxProb: 1e-4 / (1 + (t.missM * jitter) / 200),
      });
    }
  }
  return rows;
}

// 거리-시간 곡선: TCA에서 최소(= 원시 최근접거리)이고, 멀어질수록 상대속도로 가파르게 벌어지다 포화한다.
//   s(t) = R·(1 − e^(−v·|t|/R)),  d = √(miss² + s²)   (작은 t 에서 s ≈ v·t, R≈6000km 에서 포화)
// 로그 스케일 차트에서 읽기 좋도록 일부러 매끈한 곡선으로 만들었다 (실제 모드는 SGP4 로 계산).
export function demoDistanceSeries(
  missKm: number,
  relVelKmS: number,
  tca: string,
  { windowHours = 24, stepMin = 10 }: { windowHours?: number; stepMin?: number } = {},
): { t: string; offsetMin: number; distanceKm: number }[] {
  const R = 6000;
  const center = new Date(tca).getTime();
  const v = relVelKmS > 0 ? relVelKmS : 8; // 상대속도 미상이면 대표값
  return seriesOffsets(windowHours, stepMin).map((m) => {
    const s = R * (1 - Math.exp((-v * Math.abs(m) * 60) / R));
    const d = Math.hypot(missKm, s);
    return { t: new Date(center + m * 60000).toISOString(), offsetMin: m, distanceKm: Math.round(d * 1000) / 1000 };
  });
}

export const DEMO_FLEET = ['25544', '53495', '90001'];
