import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Polygon, Rect, Text as SvgText } from 'react-native-svg';
import { colors, planColors } from '@/constants/theme';
import { fmtDateTime, fmtHours, fmtTime } from '@/lib/format';
import type { Plan } from '@/lib/types';

const W = 340;
const H = 78;
const PAD = 8;

// OG-F-017: "최근접 전에 교신이 몇 번 남았고, 마지막 기동 명령 전송은 언제까지인가"
export function PlanBanner({ plan }: { plan: Plan }) {
  const c = planColors[plan.status];
  let headline: string;
  let detail: string;

  if (plan.status === 'EXPIRED') {
    headline = '이미 지나간 이벤트';
    detail = '가장 가까워지는 시각이 지났어요.';
  } else if (plan.status === 'MISSED') {
    headline = '기동 마감 경과';
    detail = `최근접 전에 기동 명령을 보낼 수 있는 교신이 없어요. 기동으로 회피하기는 어렵고, 상대 운영자 연락·추적 강화가 현실적인 대응이에요.`;
  } else {
    headline = `기동 마감 ${fmtHours(plan.hoursToDeadline ?? 0)} 후`;
    detail = `결정 시한 ${fmtDateTime(plan.decideBy!)} · 명령을 보낼 수 있는 교신 ${plan.passesLeft}회 남음`;
  }

  return (
    <View style={[s.banner, { backgroundColor: `${c}12`, borderColor: `${c}55` }]}>
      <View style={s.bannerTop}>
        <View style={[s.dot, { backgroundColor: c }]} />
        <Text style={[s.bannerLabel, { color: c }]}>
          {plan.status === 'URGENT' ? '긴급' : plan.status === 'MISSED' ? '마감 경과' : plan.status === 'OK' ? '여유 있음' : '종료'}
        </Text>
      </View>
      <Text style={s.headline}>{headline}</Text>
      <Text style={s.detail}>{detail}</Text>
    </View>
  );
}

export function PlanTimeline({ plan }: { plan: Plan }) {
  const now = Date.now();
  const tca = new Date(plan.tca).getTime();
  const span = Math.max(1, tca - now);
  const burnLatest = Math.max(now, Math.min(tca, new Date(plan.burnLatest).getTime()));
  const x = (t: number): number => PAD + ((Math.min(Math.max(t, now), tca) - now) / span) * (W - PAD * 2);
  const deadline = plan.deadlineAt ? new Date(plan.deadlineAt).getTime() : null;
  const c = planColors[plan.status];
  const barY = 34;

  return (
    <View>
      <Svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ aspectRatio: W / H }}>
        <Rect x={PAD} y={barY} width={W - PAD * 2} height={22} rx={6} fill={colors.bgSurface} />
        {/* 기동 효과가 최근접에 반영되지 못하는 구간 (최근접 직전 1궤도) */}
        <Rect x={x(burnLatest)} y={barY} width={Math.max(0, W - PAD - x(burnLatest))} height={22} rx={6} fill="#E4E4E7" />
        {plan.passes.map((p) => {
          const x1 = x(new Date(p.aos).getTime());
          const x2 = x(new Date(p.los).getTime());
          return (
            <Rect
              key={p.index}
              x={x1}
              y={barY + 3}
              width={Math.max(3, x2 - x1)}
              height={16}
              rx={3}
              fill={p.feasible ? colors.text : 'transparent'}
              stroke={p.feasible ? colors.text : colors.textSubtle}
              strokeWidth={1}
            />
          );
        })}
        {deadline ? (
          <>
            <Line x1={x(deadline)} x2={x(deadline)} y1={18} y2={barY + 28} stroke={c} strokeWidth={2} />
            <Polygon points={`${x(deadline) - 4},14 ${x(deadline) + 4},14 ${x(deadline)},21`} fill={c} />
            <SvgText x={Math.min(W - 40, Math.max(40, x(deadline)))} y={10} fill={c} fontSize={10.5} fontWeight="700" textAnchor="middle">
              마감
            </SvgText>
          </>
        ) : null}
        <Line x1={W - PAD} x2={W - PAD} y1={barY - 8} y2={barY + 30} stroke={colors.danger} strokeWidth={2} />
        <SvgText x={W - PAD} y={barY + 42} fill={colors.danger} fontSize={10.5} fontWeight="700" textAnchor="end">최근접</SvgText>
        <SvgText x={PAD} y={barY + 42} fill={colors.textMuted} fontSize={10.5} textAnchor="start">지금</SvgText>
      </Svg>

      <View style={s.legend}>
        <Legend filled label="명령 전송 가능 교신" />
        <Legend label="그 외 교신" />
        <Legend gray label="기동 효과 불가 구간" />
      </View>

      {plan.passes.length === 0 ? (
        <Text style={s.empty}>최근접 전에 {plan.station.name}과 교신할 수 있는 시간대가 없어요.</Text>
      ) : (
        plan.passes.map((p) => (
          <View key={p.index} style={s.passRow}>
            <Text style={[s.passIdx, p.feasible && { color: colors.text }]}>#{p.index + 1}</Text>
            <Text style={s.passTime}>
              {fmtDateTime(p.aos).slice(0, 5)} {fmtTime(p.aos)}–{fmtTime(p.los)}
            </Text>
            <Text style={s.passEl}>최대 {Math.round(p.maxElDeg)}°</Text>
            <Text style={[s.passTag, { color: p.feasible ? colors.success : colors.textSubtle }]}>
              {p.feasible ? '전송 가능' : '기동 불가'}
            </Text>
          </View>
        ))
      )}
      <Text style={s.assume}>
        가정 · 지상국 {plan.station.name} · 지상국에서 하늘 {plan.assumptions.minElevationDeg}° 이상 높이일 때만 교신 · 기동 효과는 최근접 {plan.assumptions.minEffectOrbits}궤도({plan.periodMin}분) 전까지 필요 · 명령 준비 {plan.assumptions.prepHours}시간
      </Text>
    </View>
  );
}

function Legend({ label, filled, gray }: { label: string; filled?: boolean; gray?: boolean }) {
  return (
    <View style={s.legendItem}>
      <View
        style={[
          s.legendBox,
          filled && { backgroundColor: colors.text, borderColor: colors.text },
          gray && { backgroundColor: '#E4E4E7', borderColor: '#E4E4E7' },
        ]}
      />
      <Text style={s.legendText}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  banner: { borderRadius: 20, borderWidth: 1, padding: 18 },
  bannerTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  bannerLabel: { fontSize: 13, fontWeight: '800', letterSpacing: 0.5 },
  headline: { color: colors.text, fontSize: 26, fontWeight: '900', letterSpacing: -0.8, marginTop: 8 },
  detail: { color: colors.textMuted, fontSize: 14, lineHeight: 21, marginTop: 6 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 4, marginBottom: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendBox: { width: 12, height: 12, borderRadius: 3, borderWidth: 1, borderColor: colors.textSubtle },
  legendText: { color: colors.textMuted, fontSize: 12 },
  empty: { color: colors.textMuted, fontSize: 14, lineHeight: 21 },
  passRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7, borderTopWidth: 1, borderTopColor: colors.border, gap: 8 },
  passIdx: { color: colors.textSubtle, fontSize: 13, fontWeight: '800', width: 26 },
  passTime: { color: colors.text, fontSize: 14, fontWeight: '600', flex: 1 },
  passEl: { color: colors.textMuted, fontSize: 13 },
  passTag: { fontSize: 12, fontWeight: '700', width: 62, textAlign: 'right' },
  assume: { color: colors.textSubtle, fontSize: 12, lineHeight: 18, marginTop: 10 },
});
