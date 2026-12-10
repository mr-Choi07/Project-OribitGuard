import { seriesOffsets } from '../lib/series.ts';
import {
  type SatRec,
  degreesLat, degreesLong, eciToGeodetic, gstime, propagate, twoline2satrec,
} from 'satellite.js';

const EARTH_RADIUS_KM = 6371;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}
export interface TrackPoint {
  t: string;
  lat: number;
  lon: number;
  altKm: number;
}
export interface DistancePoint {
  t: string;
  offsetMin: number;
  distanceKm: number;
}

export function positionAt(satrec: SatRec, date: Date): Vec3 | null {
  const pv = propagate(satrec, date);
  const p = pv && pv.position;
  if (!p || typeof p === 'boolean' || !Number.isFinite(p.x)) return null;
  return p;
}

export function geodeticAt(satrec: SatRec, date: Date): { lat: number; lon: number; altKm: number } | null {
  const p = positionAt(satrec, date);
  if (!p) return null;
  const g = eciToGeodetic(p, gstime(date));
  return { lat: degreesLat(g.latitude), lon: degreesLong(g.longitude), altKm: g.height };
}

// 지상궤적 (OG-F-007)
export function groundTrack(
  line1: string,
  line2: string,
  { from = new Date(), minutes = 180, stepSec = 60 }: { from?: Date; minutes?: number; stepSec?: number } = {},
): TrackPoint[] {
  const rec = twoline2satrec(line1, line2);
  const points: TrackPoint[] = [];
  for (let s = 0; s <= minutes * 60; s += stepSec) {
    const t = new Date(from.getTime() + s * 1000);
    const g = geodeticAt(rec, t);
    if (g) points.push({ t: t.toISOString(), lat: round(g.lat, 3), lon: round(g.lon, 3), altKm: round(g.altKm, 1) });
  }
  return points;
}

// 두 물체 간 거리-시간 (OG-F-010): TCA 전후 windowHours
export function distanceSeries(
  tle1: [string, string],
  tle2: [string, string],
  tca: string | Date,
  { windowHours = 24, stepMin = 10 }: { windowHours?: number; stepMin?: number } = {},
): DistancePoint[] {
  const a = twoline2satrec(tle1[0], tle1[1]);
  const b = twoline2satrec(tle2[0], tle2[1]);
  const center = new Date(tca).getTime();
  const offsets = seriesOffsets(windowHours, stepMin);

  const out: DistancePoint[] = [];
  for (const m of offsets) {
    const t = new Date(center + m * 60000);
    const pa = positionAt(a, t);
    const pb = positionAt(b, t);
    if (!pa || !pb) continue;
    const d = Math.hypot(pa.x - pb.x, pa.y - pb.y, pa.z - pb.z);
    out.push({ t: t.toISOString(), offsetMin: m, distanceKm: round(d, 3) });
  }
  return out;
}

export { EARTH_RADIUS_KM };
function round(v: number, d: number): number { const p = 10 ** d; return Math.round(v * p) / p; }

export interface CloseApproach {
  distKm: number;
  relSpeedKmS: number;
}

// 두 TLE 를 주어진 시각에 SGP4 로 전파해 거리와 상대속도를 구한다. 전파 실패 시 null.
export function closeApproachAt(tle1: [string, string], tle2: [string, string], when: Date): CloseApproach | null {
  const a = twoline2satrec(tle1[0], tle1[1]);
  const b = twoline2satrec(tle2[0], tle2[1]);
  const pa = propagate(a, when);
  const pb = propagate(b, when);
  const ap = pa && pa.position;
  const bp = pb && pb.position;
  const av = pa && pa.velocity;
  const bv = pb && pb.velocity;
  if (!ap || !bp || !av || !bv || typeof ap === 'boolean' || typeof bp === 'boolean' || typeof av === 'boolean' || typeof bv === 'boolean') return null;
  const vals = [ap.x, bp.x, av.x, bv.x];
  if (vals.some((v) => !Number.isFinite(v))) return null;
  return {
    distKm: Math.hypot(ap.x - bp.x, ap.y - bp.y, ap.z - bp.z),
    relSpeedKmS: Math.hypot(av.x - bv.x, av.y - bv.y, av.z - bv.z),
  };
}
