import React, { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line, Path, Polygon, Rect, Text as SvgText } from 'react-native-svg';
import { colors } from '@/constants/theme';
import { LAND } from '@/constants/land';
import type { TrackPoint } from '@/lib/types';

const W = 360;
const H = 200;
const M = { l: 32, r: 8, t: 8, b: 22 };
const PW = W - M.l - M.r;
const PH = H - M.t - M.b;
const X = (lon: number): number => M.l + ((lon + 180) / 360) * PW;
const Y = (lat: number): number => M.t + ((90 - lat) / 180) * PH;
const RAD = Math.PI / 180;

// 날짜변경선(경도 ±180)을 넘을 때 선을 끊어 가로지르는 줄이 생기지 않게 한다
// 대륙 윤곽 (모듈 로드 시 한 번만 SVG 경로로 변환)
const LAND_PATH = LAND.map((r) => {
  let d = '';
  for (let i = 0; i < r.length; i += 2) d += `${i === 0 ? 'M' : 'L'}${X(r[i]).toFixed(1)} ${Y(r[i + 1]).toFixed(1)}`;
  return `${d}Z`;
}).join('');


// 글자 폭 추정 (한글은 글자 크기만큼, 숫자·기호는 절반 정도)
function textWidth(text: string, fontSize: number): number {
  let w = 0;
  for (const ch of text) w += /[가-힣]/.test(ch) ? fontSize : fontSize * 0.58;
  return w;
}
interface Box { x0: number; y0: number; x1: number; y1: number }
// anchor=middle 글자 상자 (baseline y 기준)
function labelBox(x: number, y: number, text: string, fontSize: number, anchor: 'start' | 'middle' | 'end' = 'middle'): Box {
  const w = textWidth(text, fontSize);
  const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'start' ? x : x - w;
  return { x0, y0: y - fontSize, x1: x0 + w, y1: y + fontSize * 0.25 };
}
const hit = (a: Box, b: Box): boolean => a.x0 < b.x1 + 1 && a.x1 > b.x0 - 1 && a.y0 < b.y1 + 1 && a.y1 > b.y0 - 1;
const markText = (i: number): string => (i >= 60 ? `${Math.floor(i / 60)}시간${i % 60 ? ` ${i % 60}분` : ''}` : `${i}분`);
// 표식 글자를 놓을 후보 위치 (점 기준): 위, 아래, 더 위, 더 아래
// "지금" 글자: 오른쪽 가장자리에 가까우면 점 왼쪽 위에 놓는다
function startLabel(x: number, y: number): { x: number; y: number; anchor: 'middle' | 'end' } {
  return x > W - 34 ? { x: x - 7, y: y - 6, anchor: 'end' } : { x, y: y + 12, anchor: 'middle' };
}
const OFFSETS: [number, number][] = [[0, -7], [0, 15], [0, -19], [0, 27]];

export function splitAtAntimeridian(points: TrackPoint[]): TrackPoint[][] {
  const segs: TrackPoint[][] = [];
  let cur: TrackPoint[] = [];
  for (const p of points) {
    const prev = cur[cur.length - 1];
    if (prev && Math.abs(p.lon - prev.lon) > 180) {
      segs.push(cur);
      cur = [];
    }
    cur.push(p);
  }
  if (cur.length) segs.push(cur);
  return segs;
}

// 위성 고도 altKm 에서 앙각 minEl° 이상으로 보이는 지상 반경(중심각, 도)
export function footprintRadiusDeg(altKm: number, minElDeg: number): number {
  const R = 6371;
  const el = minElDeg * RAD;
  const lambda = Math.acos((R / (R + altKm)) * Math.cos(el)) - el;
  return lambda / RAD;
}

// 지상국을 중심으로 중심각 radiusDeg 인 원 위의 점들 (경도는 연속되게 펼쳐서 반환)
export function footprintRing(lat: number, lon: number, radiusDeg: number, n = 72): { lat: number; lon: number }[] {
  const out: { lat: number; lon: number }[] = [];
  const φ1 = lat * RAD;
  const λ1 = lon * RAD;
  const δ = radiusDeg * RAD;
  for (let i = 0; i <= n; i++) {
    const θ = (i / n) * 2 * Math.PI;
    const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
    const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
    out.push({ lat: φ2 / RAD, lon: ((((λ2 / RAD + 180) % 360) + 360) % 360) - 180 });
  }
  return out;
}

interface Props {
  points: TrackPoint[];
  station?: { name: string; latitude: number; longitude: number };
}

// 지도 타일 없이 위경도 격자 위에 지상궤적을 그린다 (equirectangular).
// 30분 단위 시간 표식과 지상국 교신 가능 영역(앙각 10°)을 함께 보여준다.
export function TrackMap({ points, station }: Props) {
  const segs = useMemo(() => splitAtAntimeridian(points), [points]);
  const paths = useMemo(
    () => segs.map((seg) => seg.map((p, i) => `${i === 0 ? 'M' : 'L'}${X(p.lon).toFixed(1)} ${Y(p.lat).toFixed(1)}`).join(' ')),
    [segs],
  );
  const start = points[0];
  const end = points[points.length - 1];

  // 30분마다 표식 (점은 1분 간격)
  const marks = useMemo(() => points.map((p, i) => ({ p, i })).filter(({ i }) => i > 0 && i < points.length - 1 && i % 30 === 0), [points]);

  const ring = useMemo(() => {
    if (!station || points.length === 0) return [];
    const alt = points.reduce((a, p) => a + p.altKm, 0) / points.length;
    const r = footprintRadiusDeg(alt, 10);
    const pts = footprintRing(station.latitude, station.longitude, r);
    // 날짜변경선을 넘는 구간에서 끊는다
    const parts: { lat: number; lon: number }[][] = [];
    let cur: { lat: number; lon: number }[] = [];
    for (const q of pts) {
      const prev = cur[cur.length - 1];
      if (prev && Math.abs(q.lon - prev.lon) > 180) {
        parts.push(cur);
        cur = [];
      }
      cur.push(q);
    }
    if (cur.length) parts.push(cur);
    return parts.map((part) => part.map((q, i) => `${i === 0 ? 'M' : 'L'}${X(q.lon).toFixed(1)} ${Y(q.lat).toFixed(1)}`).join(' '));
  }, [station, points]);

  const stationLabelRight = station ? station.longitude < 100 : true;

  // 글자끼리·지상국·"지금" 글자와 겹치지 않게 표식 글자 위치를 고른다
  const markLabels = useMemo(() => {
    const taken: Box[] = [];
    if (start) {
      const sl = startLabel(X(start.lon), Y(start.lat));
      taken.push(labelBox(sl.x, sl.y, '지금', 11.5, sl.anchor));
    }
    if (station) {
      const sx = X(station.longitude) + (stationLabelRight ? 7 : -7);
      taken.push(labelBox(sx, Y(station.latitude) + 11, '지상국', 10.5, stationLabelRight ? 'start' : 'end'));
    }
    return marks.map(({ p, i }) => {
      const text = markText(i);
      const cx = X(p.lon);
      const cy = Y(p.lat);
      let pick = OFFSETS[0]!;
      for (const o of OFFSETS) {
        const b = labelBox(cx + o[0], cy + o[1], text, 10);
        // 지도 밖으로 나가지 않게
        if (b.x0 < M.l - 2 || b.x1 > W - 2 || b.y0 < 2 || b.y1 > H - M.b + 4) continue;
        if (!taken.some((t) => hit(t, b))) {
          pick = o;
          break;
        }
      }
      taken.push(labelBox(cx + pick[0], cy + pick[1], text, 10));
      return { i, text, x: cx + pick[0], y: cy + pick[1] };
    });
  }, [marks, start, station, stationLabelRight]);

  return (
    <View style={{ aspectRatio: W / H, width: '100%' }}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`}>
        <Rect x={M.l} y={M.t} width={PW} height={PH} rx={6} fill={colors.bgSurface} />

        <Path d={LAND_PATH} fill={colors.borderStrong} fillOpacity={0.55} stroke={colors.textSubtle} strokeWidth={0.4} strokeLinejoin="round" />

        {[-60, -30, 0, 30, 60].map((lat) => (
          <React.Fragment key={`lat${lat}`}>
            <Line x1={M.l} x2={W - M.r} y1={Y(lat)} y2={Y(lat)} stroke={lat === 0 ? colors.borderStrong : colors.border} strokeWidth={lat === 0 ? 0.8 : 0.5} strokeDasharray={lat === 0 ? undefined : '2 3'} />
            <SvgText x={M.l - 4} y={Y(lat) + 3} fill={colors.textSubtle} fontSize={10} textAnchor="end">
              {lat === 0 ? '0°' : `${Math.abs(lat)}°${lat > 0 ? 'N' : 'S'}`}
            </SvgText>
          </React.Fragment>
        ))}
        {[-120, -60, 0, 60, 120].map((lon) => (
          <React.Fragment key={`lon${lon}`}>
            <Line x1={X(lon)} x2={X(lon)} y1={M.t} y2={H - M.b} stroke={lon === 0 ? colors.borderStrong : colors.border} strokeWidth={lon === 0 ? 0.8 : 0.5} strokeDasharray={lon === 0 ? undefined : '2 3'} />
            <SvgText x={X(lon)} y={H - 7} fill={colors.textSubtle} fontSize={10} textAnchor="middle">
              {lon === 0 ? '0°' : `${Math.abs(lon)}°${lon > 0 ? 'E' : 'W'}`}
            </SvgText>
          </React.Fragment>
        ))}

        {/* 지상국 교신 가능 영역 */}
        {ring.map((d, i) => (
          <Path key={`ring${i}`} d={d} stroke={colors.success} strokeWidth={1} strokeDasharray="3 2" fill="none" />
        ))}
        {station ? (
          <>
            <Polygon
              points={`${X(station.longitude)},${Y(station.latitude) - 4.5} ${X(station.longitude) - 4},${Y(station.latitude) + 3} ${X(station.longitude) + 4},${Y(station.latitude) + 3}`}
              fill={colors.success}
            />
            <SvgText x={X(station.longitude) + (stationLabelRight ? 7 : -7)} y={Y(station.latitude) + 11} fill={colors.success} fontSize={10.5} fontWeight="800" textAnchor={stationLabelRight ? 'start' : 'end'}>
              지상국
            </SvgText>
          </>
        ) : null}

        {/* 궤적 */}
        {paths.map((d, i) => (
          <Path key={i} d={d} stroke={colors.text} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" fill="none" />
        ))}

        {/* 30분 표식 */}
        {marks.map(({ p, i }) => (
          <Circle key={`c${i}`} cx={X(p.lon)} cy={Y(p.lat)} r={2.2} fill={colors.bg} stroke={colors.text} strokeWidth={1.2} />
        ))}
        {markLabels.map((l) => (
          <React.Fragment key={`l${l.i}`}>
            <SvgText x={l.x} y={l.y} fill="none" stroke={colors.bg} strokeWidth={3.5} strokeLinejoin="round" fontSize={10} fontWeight="700" textAnchor="middle">
              {l.text}
            </SvgText>
            <SvgText x={l.x} y={l.y} fill={colors.text} fontSize={10} fontWeight="700" textAnchor="middle">
              {l.text}
            </SvgText>
          </React.Fragment>
        ))}

        {start ? (
          <>
            <Circle cx={X(start.lon)} cy={Y(start.lat)} r={4} fill={colors.text} />
            {(() => {
              const sl = startLabel(X(start.lon), Y(start.lat));
              return (
                <>
                  <SvgText x={sl.x} y={sl.y} fill="none" stroke={colors.bg} strokeWidth={3.5} strokeLinejoin="round" fontSize={11.5} fontWeight="900" textAnchor={sl.anchor}>
                    지금
                  </SvgText>
                  <SvgText x={sl.x} y={sl.y} fill={colors.text} fontSize={11.5} fontWeight="900" textAnchor={sl.anchor}>
                    지금
                  </SvgText>
                </>
              );
            })()}
          </>
        ) : null}
        {end ? <Circle cx={X(end.lon)} cy={Y(end.lat)} r={3.2} fill={colors.bg} stroke={colors.text} strokeWidth={1.5} /> : null}
      </Svg>
    </View>
  );
}
