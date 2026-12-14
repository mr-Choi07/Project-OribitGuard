import React, { useMemo, useRef, useState } from 'react';
import { Text, TouchableOpacity, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { colors, radius, riskColors, riskLabels } from '@/constants/theme';
import { fmtTime } from '@/lib/format';
import type { DistancePoint, RiskLevel } from '@/lib/types';

const W = 340;
const H = 236;
const PAD = { l: 44, r: 10, t: 10, b: 30 };
const PLOT_W = W - PAD.l - PAD.r;
const PLOT_H = H - PAD.t - PAD.b;

const WINDOWS = [
  { label: '±2분', min: 2 },
  { label: '±10분', min: 10 },
  { label: '±1시간', min: 60 },
  { label: '±24시간', min: 1440 },
];

// 점수 경계(2/5/10/20)를 이 이벤트의 보정계수로 거리로 환산: 그 거리 안으로 들어오면 해당 등급
const BAND_LEVELS: { level: RiskLevel; from: number | null; to: number | null; alpha: string }[] = [
  { level: 'CRITICAL', from: null, to: 2, alpha: '26' },
  { level: 'HIGH', from: 2, to: 5, alpha: '20' },
  { level: 'MEDIUM', from: 5, to: 10, alpha: '18' },
  { level: 'LOW', from: 10, to: 20, alpha: '14' },
  { level: 'SAFE', from: 20, to: null, alpha: '10' },
];

export function fmtKm(d: number): string {
  if (d < 1) return `${Math.round(d * 1000)} m`;
  if (d < 10) return `${d.toFixed(2)} km`;
  if (d < 100) return `${d.toFixed(1)} km`;
  return `${Math.round(d).toLocaleString('ko-KR')} km`;
}

function tickLabel(km: number): string {
  if (km < 1) return String(km);
  return km.toLocaleString('ko-KR');
}

export function fmtOffset(min: number): string {
  if (Math.abs(min) < 1 / 120) return '최근접';
  const sign = min < 0 ? '−' : '+';
  const abs = Math.abs(min);
  if (abs >= 60) {
    const h = Math.floor(abs / 60);
    const m = Math.round(abs - h * 60);
    return `최근접 ${sign}${h}시간${m ? ` ${m}분` : ''}`;
  }
  const m = Math.floor(abs);
  const s = Math.round((abs - m) * 60);
  return `최근접 ${sign}${m ? `${m}분` : ''}${s ? ` ${s}초` : m ? '' : '0초'}`.trim();
}

interface Props {
  series: DistancePoint[];
  tca: string;
  missKm: number;
  uncertaintyFactor: number;
  relVelFactor: number;
}

// OG-F-010: 근접 전후 거리 변화.
//  · 로그 스케일: 수 km 의 최근접과 수천 km 의 먼 거리를 한 화면에 담는다
//  · 배경 띠: 이 이벤트에서 그 거리일 때의 위험 등급 (점수 경계 × 보정계수)
//  · 손가락으로 훑으면 그 시각의 거리를 읽을 수 있다
export function DistanceChart({ series, tca, missKm, uncertaintyFactor, relVelFactor }: Props) {
  const [win, setWin] = useState(10);
  const [cursor, setCursor] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const pinchStart = useRef(10); // 핀치를 시작할 때의 보는 범위(분)

  const view = useMemo(() => {
    const pts = series.filter((p) => Math.abs(p.offsetMin) <= win && p.distanceKm > 0);
    const dMin = Math.max(0.01, Math.min(missKm, ...pts.map((p) => p.distanceKm)));
    const dMax = Math.max(missKm * 2, ...pts.map((p) => p.distanceKm));
    let logMin = Math.floor(Math.log10(dMin * 0.8));
    let logMax = Math.ceil(Math.log10(dMax * 1.05));
    if (logMax - logMin < 2) logMax = logMin + 2;
    const x = (m: number): number => PAD.l + ((m + win) / (2 * win)) * PLOT_W;
    const y = (d: number): number => PAD.t + PLOT_H * (1 - (Math.log10(Math.max(d, 10 ** logMin)) - logMin) / (logMax - logMin));
    const path = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.offsetMin).toFixed(1)} ${y(p.distanceKm).toFixed(1)}`).join(' ');
    const decades: number[] = [];
    for (let e = logMin; e <= logMax; e++) decades.push(10 ** e);
    return { pts, logMin, logMax, x, y, path, decades };
  }, [series, win, missKm]);

  const k = uncertaintyFactor * relVelFactor;
  const bands = BAND_LEVELS.map((b) => ({
    ...b,
    lo: b.from === null ? 10 ** view.logMin : Math.max(b.from * k, 10 ** view.logMin),
    hi: b.to === null ? 10 ** view.logMax : Math.min(b.to * k, 10 ** view.logMax),
  })).filter((b) => b.hi > b.lo);

  const setFromX = (px: number): void => {
    if (!width || view.pts.length === 0) return;
    const vx = (px / width) * W;
    const frac = Math.min(1, Math.max(0, (vx - PAD.l) / PLOT_W));
    const target = -win + frac * 2 * win;
    let best = 0;
    let bestDiff = Infinity;
    view.pts.forEach((p, i) => {
      const diff = Math.abs(p.offsetMin - target);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = i;
      }
    });
    setCursor(best);
  };

  // 가로로 끌 때만 값을 읽고, 세로 스크롤은 그대로 둔다
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-6, 6])
    .failOffsetY([-14, 14])
    .onBegin((e) => setFromX(e.x))
    .onUpdate((e) => setFromX(e.x))
    .onEnd(() => setCursor(null)); // 손을 떼면 최근접 값으로 (탭한 위치는 남긴다)
  const tap = Gesture.Tap().runOnJS(true).onEnd((e) => setFromX(e.x));
  // 두 손가락으로 벌리면 확대, 오므리면 축소 (±2분 ~ ±24시간)
  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .onBegin(() => {
      pinchStart.current = win;
    })
    .onUpdate((e) => {
      if (!(e.scale > 0)) return;
      setWin(Math.min(1440, Math.max(2, pinchStart.current / e.scale)));
      setCursor(null);
    });
  const gesture = Gesture.Simultaneous(pinch, Gesture.Race(pan, tap));

  const cur = cursor !== null ? view.pts[Math.min(cursor, view.pts.length - 1)] : undefined;
  const shownDist = cur ? cur.distanceKm : missKm;
  const xTicks = [-win, -win / 2, 0, win / 2, win];
  const xLabel = (m: number): string => {
    if (m === 0) return '최근접';
    const sign = m < 0 ? '−' : '+';
    const a = Math.abs(m);
    return a >= 60 ? `${sign}${+(a / 60).toFixed(1)}시간` : `${sign}${+a.toFixed(1)}분`;
  };
  const missY = view.y(missKm);
  const flip = view.x(0) > W * 0.62;

  return (
    <View>
      {/* 읽기 값: 평소엔 최근접, 훑는 중에는 그 시각의 값 */}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 10 }}>
        <View>
          <Text style={{ color: colors.textMuted, fontSize: 13, fontWeight: '700' }}>
            {cur ? `${fmtTime(cur.t)} · ${fmtOffset(cur.offsetMin)}` : '최근접'}
          </Text>
          <Text style={{ color: colors.text, fontSize: 30, fontWeight: '900', letterSpacing: -1, marginTop: 2 }}>{fmtKm(shownDist)}</Text>
        </View>
        <Text style={{ color: colors.textSubtle, fontSize: 12 }}>{cur ? '손을 떼면 최근접으로 돌아가요' : '좌우로 훑기 · 두 손가락으로 확대'}</Text>
      </View>

      <GestureDetector gesture={gesture}>
        <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
          <Svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ aspectRatio: W / H }}>
            <Rect x={PAD.l} y={PAD.t} width={PLOT_W} height={PLOT_H} fill={colors.bg} />

            {/* 위험 등급 구간 */}
            {bands.map((b) => {
              const y1 = view.y(b.hi);
              const y2 = view.y(b.lo);
              return (
                <React.Fragment key={b.level}>
                  <Rect x={PAD.l} y={y1} width={PLOT_W} height={Math.max(0, y2 - y1)} fill={`${riskColors[b.level]}${b.alpha}`} />
                  {y2 - y1 > 11 ? (
                    <SvgText x={W - PAD.r - 4} y={(y1 + y2) / 2 + 3} fill={riskColors[b.level]} fontSize={10} fontWeight="800" textAnchor="end">
                      {riskLabels[b.level]}
                    </SvgText>
                  ) : null}
                </React.Fragment>
              );
            })}

            {/* 로그 눈금 */}
            {view.decades.map((d) => (
              <React.Fragment key={d}>
                <Line x1={PAD.l} x2={W - PAD.r} y1={view.y(d)} y2={view.y(d)} stroke={colors.borderStrong} strokeWidth={0.5} strokeDasharray="2 3" />
                <SvgText x={PAD.l - 5} y={view.y(d) + 3} fill={colors.textMuted} fontSize={10.5} textAnchor="end">
                  {tickLabel(d)}
                </SvgText>
              </React.Fragment>
            ))}
            <SvgText x={PAD.l - 5} y={H - 10} fill={colors.textSubtle} fontSize={10} textAnchor="end">km</SvgText>

            {xTicks.map((m) => (
              <SvgText key={m} x={view.x(m)} y={H - 10} fill={m === 0 ? colors.danger : colors.textMuted} fontSize={10.5} fontWeight={m === 0 ? '800' : '400'} textAnchor={m === -win ? 'start' : m === win ? 'end' : 'middle'}>
                {xLabel(m)}
              </SvgText>
            ))}

            {/* 최근접 */}
            <Line x1={view.x(0)} x2={view.x(0)} y1={PAD.t} y2={PAD.t + PLOT_H} stroke={colors.danger} strokeWidth={1} strokeDasharray="3 3" />

            {/* 거리 곡선 */}
            <Path d={view.path} stroke={colors.text} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" fill="none" />

            {/* 최근접점 */}
            <Circle cx={view.x(0)} cy={missY} r={4.5} fill={colors.bg} stroke={colors.danger} strokeWidth={2} />
            <SvgText x={view.x(0) + (flip ? -9 : 9)} y={missY - 8} fill={colors.danger} fontSize={11.5} fontWeight="800" textAnchor={flip ? 'end' : 'start'}>
              {fmtKm(missKm)}
            </SvgText>

            {/* 훑는 위치 */}
            {cur ? (
              <>
                <Line x1={view.x(cur.offsetMin)} x2={view.x(cur.offsetMin)} y1={PAD.t} y2={PAD.t + PLOT_H} stroke={colors.text} strokeWidth={1} />
                <Circle cx={view.x(cur.offsetMin)} cy={view.y(cur.distanceKm)} r={4} fill={colors.text} stroke={colors.bg} strokeWidth={1.5} />
              </>
            ) : null}
          </Svg>
        </View>
      </GestureDetector>

      {/* 보는 범위 */}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
        {WINDOWS.map((w) => {
          const on = w.min === win;
          return (
            <TouchableOpacity
              key={w.min}
              onPress={() => {
                setWin(w.min);
                setCursor(null);
              }}
              style={{ flex: 1, paddingVertical: 9, borderRadius: radius.chip, alignItems: 'center', borderWidth: 1, borderColor: on ? colors.primary : colors.borderStrong, backgroundColor: on ? colors.primary : 'transparent' }}
            >
              <Text style={{ color: on ? colors.onPrimary : colors.text, fontSize: 13, fontWeight: '700' }}>{w.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={{ color: colors.textSubtle, fontSize: 12, lineHeight: 18, marginTop: 10 }}>
        세로축은 로그 눈금이에요. 배경 띠는 이 이벤트(데이터 오래됨 ×{uncertaintyFactor.toFixed(2)} · 속도 ×{relVelFactor.toFixed(2)})에서 그 거리일 때의 위험 등급입니다. 곡선이 빨간 띠 안으로 들어오는 구간이 위급 구간이에요.
      </Text>
    </View>
  );
}
