import {
  degreesToRadians,
  ecfToLookAngles,
  eciToEcf,
  gstime,
  propagate,
  radiansToDegrees,
  twoline2satrec,
} from 'satellite.js';

export interface Station {
  name: string;
  latitude: number; // deg
  longitude: number; // deg
  heightKm: number;
}

export interface Pass {
  aos: string;
  los: string;
  tMax: string;
  maxElDeg: number;
}

// 지상국 가시 패스: 앙각이 minElDeg 이상인 구간. 시간 간격 stepSec 으로 샘플링하므로 경계는 ±stepSec 오차.
export function computePasses(
  line1: string,
  line2: string,
  station: Station,
  from: Date,
  to: Date,
  { minElDeg = 10, stepSec = 20 }: { minElDeg?: number; stepSec?: number } = {},
): Pass[] {
  const rec = twoline2satrec(line1, line2);
  const obs = {
    latitude: degreesToRadians(station.latitude),
    longitude: degreesToRadians(station.longitude),
    height: station.heightKm,
  };
  const passes: Pass[] = [];
  let cur: { aos: number; los: number; maxEl: number; tMax: number } | null = null;

  const close = (): void => {
    if (!cur) return;
    passes.push({
      aos: new Date(cur.aos).toISOString(),
      los: new Date(cur.los).toISOString(),
      tMax: new Date(cur.tMax).toISOString(),
      maxElDeg: Math.round(cur.maxEl * 10) / 10,
    });
    cur = null;
  };

  for (let t = from.getTime(); t <= to.getTime(); t += stepSec * 1000) {
    const d = new Date(t);
    const pv = propagate(rec, d);
    const pos = pv && pv.position;
    if (!pos || typeof pos === 'boolean' || !Number.isFinite(pos.x)) continue;
    const el = radiansToDegrees(ecfToLookAngles(obs, eciToEcf(pos, gstime(d))).elevation);
    if (el >= minElDeg) {
      if (!cur) cur = { aos: t, los: t, maxEl: el, tMax: t };
      cur.los = t;
      if (el > cur.maxEl) {
        cur.maxEl = el;
        cur.tMax = t;
      }
    } else {
      close();
    }
  }
  close();
  return passes;
}
