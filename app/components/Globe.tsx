import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, View } from 'react-native';
import Svg, { Circle, Defs, G, Path, Polygon, RadialGradient, Stop, Text as SvgText } from 'react-native-svg';
import { LAND } from '@/constants/land';
import { colors, riskColors } from '@/constants/theme';
import type { GlobeKoreaSat, GlobePartner, TrackPoint } from '@/lib/types';

// 지구본(정사영). 진짜 3D 엔진 대신 SVG로 그려서 Expo Go·웹에서 추가 설치 없이 동작한다.
// 손가락(마우스)으로 끌면 지구가 돌아가고, 위성 위치는 시간 슬라이더로 움직인다.
const R = 100; // 지구 반지름 (viewBox 단위)
const VB = 130; // viewBox 한 변의 절반
const RAD = Math.PI / 180;
const EARTH_KM = 6371;

export interface GlobeSat {
  id: number;
  name: string;
  color: string;
  points: TrackPoint[]; // 1분 간격 지상궤적
}

interface View3 {
  lat0: number;
  lon0: number;
}

// 위경도 → 화면 좌표. z > 0 이면 앞면(보이는 쪽)
function project(lat: number, lon: number, v: View3, radius = 1): { x: number; y: number; z: number } {
  const φ = lat * RAD;
  const dλ = (lon - v.lon0) * RAD;
  const φ0 = v.lat0 * RAD;
  const x = radius * Math.cos(φ) * Math.sin(dλ);
  const y = radius * (Math.cos(φ0) * Math.sin(φ) - Math.sin(φ0) * Math.cos(φ) * Math.cos(dλ));
  const z = radius * (Math.sin(φ0) * Math.sin(φ) + Math.cos(φ0) * Math.cos(φ) * Math.cos(dλ));
  return { x: R * x, y: -R * y, z };
}

// 뒷면 점은 지구 가장자리로 붙여서 대륙이 가장자리에서 잘린 것처럼 보이게 한다
function landPath(v: View3): string {
  let out = '';
  for (const ring of LAND) {
    let any = false;
    let d = '';
    for (let i = 0; i < ring.length; i += 2) {
      const p = project(ring[i + 1]!, ring[i]!, v);
      let { x, y } = p;
      if (p.z > 0) any = true;
      else {
        const len = Math.hypot(x, y) || 1;
        x = (x / len) * R;
        y = (y / len) * R;
      }
      d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    if (any) out += `${d}Z`;
  }
  return out;
}

// 앞면 구간만 이어 그리는 선 (뒷면에서 끊는다)
function visibleLine(pts: { lat: number; lon: number; alt?: number }[], v: View3, withAlt = false): string {
  let d = '';
  let pen = false;
  for (const q of pts) {
    const p = project(q.lat, q.lon, v, withAlt ? 1 + (q.alt ?? 0) / EARTH_KM : 1);
    // 고도가 있어도 가장자리 판정은 지표면 기준으로 한다 (살짝 보수적)
    const visible = project(q.lat, q.lon, v).z > 0.02;
    if (visible) {
      d += `${pen ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
      pen = true;
    } else pen = false;
  }
  return d;
}

function graticule(v: View3): string {
  let d = '';
  for (let lat = -60; lat <= 60; lat += 30) {
    const pts = [];
    for (let lon = -180; lon <= 180; lon += 6) pts.push({ lat, lon });
    d += visibleLine(pts, v);
  }
  for (let lon = -180; lon < 180; lon += 30) {
    const pts = [];
    for (let lat = -90; lat <= 90; lat += 6) pts.push({ lat, lon });
    d += visibleLine(pts, v);
  }
  return d;
}

export interface GlobeFocus {
  lat: number;
  lon: number;
  nonce: number; // 같은 곳을 다시 눌러도 다시 돌아가도록
}

interface GlobeProps {
  sats: GlobeSat[];
  minute: number;
  partners?: GlobePartner[];
  korea?: { stepMin: number; items: GlobeKoreaSat[] } | null;
  focus?: GlobeFocus | null;
  highlightPartner?: number | null; // eventId
  highlightKorea?: string | null; // noradId
}

export function Globe({ sats, minute, partners = [], korea = null, focus = null, highlightPartner = null, highlightKorea = null }: GlobeProps) {
  const first = sats[0]?.points[0];
  const [view, setView] = useState<View3>({ lat0: first ? Math.max(-60, Math.min(60, first.lat)) : 20, lon0: first?.lon ?? 100 });
  const start = useRef<View3>(view);
  const viewRef = useRef(view);
  viewRef.current = view;

  // 목록에서 항목을 누르면 그 위치가 가운데로 오게 돌린다
  useEffect(() => {
    if (focus) setView({ lat0: Math.max(-70, Math.min(70, focus.lat)), lon0: focus.lon });
  }, [focus?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        start.current = viewRef.current;
      },
      onPanResponderMove: (_e, g) => {
        const k = 0.35;
        setView({
          lon0: ((((start.current.lon0 - g.dx * k + 180) % 360) + 360) % 360) - 180,
          lat0: Math.max(-85, Math.min(85, start.current.lat0 + g.dy * k)),
        });
      },
    }),
  ).current;

  // 드래그 중 매 프레임 계산하지 않도록 1° 단위로 묶는다
  const qlat = Math.round(view.lat0);
  const qlon = Math.round(view.lon0);
  const qv = useMemo<View3>(() => ({ lat0: qlat, lon0: qlon }), [qlat, qlon]);
  const land = useMemo(() => landPath(qv), [qv]);
  const grid = useMemo(() => graticule(qv), [qv]);
  const tracks = useMemo(() => sats.map((sat) => visibleLine(sat.points.map((p) => ({ lat: p.lat, lon: p.lon, alt: p.altKm })), qv, true)), [sats, qv]);

  return (
    <View {...pan.panHandlers} style={{ aspectRatio: 1, width: '100%', cursor: 'grab' } as never}>
      <Svg width="100%" height="100%" viewBox={`${-VB} ${-VB} ${VB * 2} ${VB * 2}`}>
        <Defs>
          <RadialGradient id="ocean" cx="38%" cy="32%" r="80%">
            <Stop offset="0%" stopColor="#E6EEF8" />
            <Stop offset="100%" stopColor="#B9C9DD" />
          </RadialGradient>
        </Defs>
        <Circle r={R + 6} fill="#1D4ED8" fillOpacity={0.08} />
        <Circle r={R} fill="url(#ocean)" />
        <Path d={land} fill="#7C8CA0" fillOpacity={0.85} stroke="#5B6B80" strokeWidth={0.4} strokeLinejoin="round" />
        <Path d={grid} stroke="#FFFFFF" strokeOpacity={0.55} strokeWidth={0.4} fill="none" />
        <Circle r={R} fill="none" stroke="#5B6B80" strokeWidth={0.8} />

        {sats.map((sat, i) => (
          <Path key={`t${sat.id}`} d={tracks[i]} stroke={sat.color} strokeWidth={1.4} strokeDasharray="3 2" fill="none" strokeLinecap="round" />
        ))}
        {/* 한국 위성 (스냅샷 궤도 정보로 계산한 위치) */}
        {korea
          ? korea.items.map((k) => {
              const pt = k.points[Math.min(Math.round(minute / korea.stepMin), k.points.length - 1)];
              if (!pt || !Number.isFinite(pt[0])) return null;
              if (project(pt[0], pt[1], qv).z <= 0.02) return null;
              const p = project(pt[0], pt[1], qv, 1 + pt[2] / EARTH_KM);
              const hot = k.id === highlightKorea;
              return (
                <G key={`k${k.id}`}>
                  <Circle cx={p.x} cy={p.y} r={hot ? 4 : 1.9} fill={hot ? '#0E7490' : '#0891B2'} fillOpacity={hot ? 1 : 0.85} stroke="#fff" strokeWidth={hot ? 1.2 : 0.5} />
                  {hot ? (
                    <>
                      <SvgText x={p.x} y={p.y - 7} fill="none" stroke="#fff" strokeWidth={3} strokeLinejoin="round" fontSize={8} fontWeight="800" textAnchor="middle">
                        {k.name}
                      </SvgText>
                      <SvgText x={p.x} y={p.y - 7} fill="#0E7490" fontSize={8} fontWeight="800" textAnchor="middle">
                        {k.name}
                      </SvgText>
                    </>
                  ) : null}
                </G>
              );
            })
          : null}

        {sats.map((sat) => {
          const pt = sat.points[Math.min(minute, sat.points.length - 1)];
          if (!pt) return null;
          const p = project(pt.lat, pt.lon, qv, 1 + pt.altKm / EARTH_KM);
          const hidden = project(pt.lat, pt.lon, qv).z <= 0.02;
          if (hidden) return null;
          return (
            <G key={`s${sat.id}`}>
              <Circle cx={p.x} cy={p.y} r={5.5} fill="#fff" fillOpacity={0.9} />
              <Circle cx={p.x} cy={p.y} r={3.6} fill={sat.color} />
              <SvgText x={p.x} y={p.y - 8} fill="none" stroke="#fff" strokeWidth={3} strokeLinejoin="round" fontSize={8} fontWeight="800" textAnchor="middle">
                {sat.name}
              </SvgText>
              <SvgText x={p.x} y={p.y - 8} fill={colors.text} fontSize={8} fontWeight="800" textAnchor="middle">
                {sat.name}
              </SvgText>
            </G>
          );
        })}
        {/* 내 위성과 가까워지는 물체: 접근이 일어나는 지점(내 위성의 그 시각 위치) */}
        {partners.map((pr) => {
          if (project(pr.lat, pr.lon, qv).z <= 0.02) return null;
          const p = project(pr.lat, pr.lon, qv, 1 + pr.altKm / EARTH_KM);
          const c = riskColors[pr.level];
          const near = Math.abs(pr.minutesFromNow - minute) <= 15;
          const hot = pr.eventId === highlightPartner;
          const sz = hot ? 6.5 : near ? 5.5 : 4;
          const label = hot || near;
          return (
            <G key={`p${pr.eventId}`}>
              {near || hot ? <Circle cx={p.x} cy={p.y} r={sz + 5} fill={c} fillOpacity={0.18} /> : null}
              <Polygon points={`${p.x},${p.y - sz} ${p.x + sz},${p.y} ${p.x},${p.y + sz} ${p.x - sz},${p.y}`} fill={c} stroke="#fff" strokeWidth={1} />
              {label ? (
                <>
                  <SvgText x={p.x} y={p.y + sz + 9} fill="none" stroke="#fff" strokeWidth={3} strokeLinejoin="round" fontSize={7.5} fontWeight="800" textAnchor="middle">
                    {pr.name}
                  </SvgText>
                  <SvgText x={p.x} y={p.y + sz + 9} fill={c} fontSize={7.5} fontWeight="800" textAnchor="middle">
                    {pr.name}
                  </SvgText>
                </>
              ) : null}
            </G>
          );
        })}
      </Svg>
    </View>
  );
}
