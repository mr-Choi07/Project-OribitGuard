import { config } from '../config.ts';
import { parseTleText, type ParsedTle } from '../lib/tle.ts';
import type { ObjType } from '../types.ts';
import { demoSocratesRows, demoTle } from '../demo/demoData.ts';
import { stFetchCdms, stFetchTle, stObjType } from './spacetrack.ts';

async function getText(url: string, timeoutMs = 60000, { notFoundOk = false } = {}): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (res.status === 404 && notFoundOk) return '';
  if (!res.ok) throw new Error(`CelesTrak ${res.status}: ${url}`);
  return res.text();
}

// 존재하지 않는 NORAD ID → null, 네트워크 오류 → throw
// refresh: 시연 모드에서 "지금 갱신"한 최신 TLE를 돌려준다
export async function fetchTle(noradId: string | number, { refresh = false } = {}): Promise<ParsedTle | null> {
  if (config.demoMode) return demoTle(String(noradId), { fresh: refresh });
  if (config.dataSource === 'spacetrack') return stFetchTle(noradId);
  const text = await getText(`${config.celestrakBase}/NORAD/elements/gp.php?CATNR=${encodeURIComponent(noradId)}&FORMAT=TLE`, 20000, { notFoundOk: true });
  return parseTleText(text);
}

export function guessObjType(name = ''): ObjType {
  if (/\b(DEB|DEBRIS)\b/i.test(name)) return 'DEBRIS';
  if (/\bR\/B\b|ROCKET BODY/i.test(name)) return 'ROCKET_BODY';
  return 'PAYLOAD';
}

const TYPE_MAP: Record<string, ObjType> = { PAY: 'PAYLOAD', DEB: 'DEBRIS', 'R/B': 'ROCKET_BODY' };
const typeCache = new Map<string, ObjType>();

export async function fetchObjType(noradId: string | number, nameHint?: string): Promise<ObjType> {
  if (config.demoMode) return guessObjType(nameHint);
  if (config.dataSource === 'spacetrack') return stObjType(noradId, nameHint);
  const key = String(noradId);
  const cached = typeCache.get(key);
  if (cached) return cached;
  let type: ObjType | null = null;
  try {
    const text = await getText(`${config.celestrakBase}/satcat/records.php?CATNR=${key}&FORMAT=JSON`, 15000);
    const rec = (JSON.parse(text) as { OBJECT_TYPE?: string }[])[0];
    type = TYPE_MAP[rec?.OBJECT_TYPE ?? ''] ?? null;
  } catch {
    /* 이름 기반 추정으로 폴백 */
  }
  type ??= guessObjType(nameHint);
  typeCache.set(key, type);
  return type;
}

function splitCsv(line: string): string[] {
  return line.split(',');
}

// SOCRATES 전체 CSV(약 20MB)에서 관심 NORAD ID가 포함된 행만 추린다.
// miss distance 정렬본(sort-minRange)을 사용한다. TCA_RANGE 단위는 km.
export interface SocratesRow {
  id1: string;
  name1: string;
  dse1: number;
  id2: string;
  name2: string;
  dse2: number;
  tca: string;
  rangeKm: number;
  relSpeedKmS: number;
  maxProb: number;
}

export async function fetchSocrates(noradIds: string[]): Promise<SocratesRow[]> {
  if (config.demoMode) return demoSocratesRows(noradIds);
  if (config.dataSource === 'spacetrack') {
    const r = await stFetchCdms(noradIds);
    console.log(`[spacetrack] CDM ${r.total}건 (단위 ${r.unit}, 상대속도 계산 ${r.withRelSpeed}건${r.stale ? ', 캐시 사용' : ''})`);
    return r.rows;
  }
  const wanted = new Set(noradIds.map(String));
  const text = await getText(`${config.celestrakBase}/SOCRATES/sort-minRange.csv`, 120000);
  const lines = text.split(/\r?\n/);
  const header = splitCsv(lines[0]!);
  const idx = Object.fromEntries(header.map((h, i) => [h, i])) as Record<string, number>;
  const col = (c: string[], name: string): string => c[idx[name]!]!;
  const out: SocratesRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const c = splitCsv(lines[i]!);
    if (c.length < header.length) continue;
    const a = col(c, 'NORAD_CAT_ID_1');
    const b = col(c, 'NORAD_CAT_ID_2');
    if (!wanted.has(a) && !wanted.has(b)) continue;
    out.push({
      id1: a,
      name1: col(c, 'OBJECT_NAME_1'),
      dse1: Number(col(c, 'DSE_1')),
      id2: b,
      name2: col(c, 'OBJECT_NAME_2'),
      dse2: Number(col(c, 'DSE_2')),
      tca: new Date(`${col(c, 'TCA').replace(' ', 'T')}Z`).toISOString(),
      rangeKm: Number(col(c, 'TCA_RANGE')),
      relSpeedKmS: Number(col(c, 'TCA_RELATIVE_SPEED')),
      maxProb: Number(col(c, 'MAX_PROB')),
    });
  }
  return out;
}

export function cleanName(name: string): string {
  return name.replace(/\s*\[[+\-?x]\]\s*$/, '').trim();
}
