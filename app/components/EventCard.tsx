import { useRouter } from 'expo-router';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors, planColors, responseLabels, riskColors } from '@/constants/theme';
import { OBJ_LABEL, fmtCountdown, fmtDateTime, fmtDistance, fmtHours, fmtSpeed } from '@/lib/format';
import type { ActionItem, ConjunctionEvent } from '@/lib/types';
import { Pill, RiskBadge } from './ui';

export function EventCard({ event, compact = false }: { event: ConjunctionEvent; compact?: boolean }) {
  const router = useRouter();
  const level = event.risk?.RISK_LEVEL_CD ?? 'HIGH';
  const bar = riskColors[level];

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={() => router.push(`/event/${event.EVENT_ID}`)}
      style={s.card}
    >
      <View style={s.top}>
        <RiskBadge level={level} size="sm" />
        {event.risk?.DATA_ERROR_YN === 'Y' ? <Pill label="데이터 오류" color={colors.warning} /> : null}
        {event.response && event.response.STATUS_CD !== 'NEW' ? <Pill label={responseLabels[event.response.STATUS_CD]} color={colors.text} /> : null}
        <Text style={s.when}>{fmtCountdown(event.TCA_DTM)}</Text>
      </View>
      <Text style={s.title} numberOfLines={1}>
        {event.SAT_NAME} ↔ {event.TARGET_OBJ_NAME}
      </Text>
      <Text style={s.sub}>
        {OBJ_LABEL[event.TARGET_OBJ_TYPE] ?? event.TARGET_OBJ_TYPE} · 최근접 {fmtDateTime(event.TCA_DTM)}
      </Text>
      {compact ? null : (
        <View style={s.metrics}>
          <Metric label="최근접 거리" value={fmtDistance(event.MISS_DISTANCE)} />
          <Metric label="상대속도" value={fmtSpeed(event.REL_VELOCITY)} />
          <Metric
            label="위험 점수"
            value={event.risk ? event.risk.CORRECTED_RISK_SCORE.toFixed(2) : '-'}
            color={bar}
          />
        </View>
      )}
    </TouchableOpacity>
  );
}

// 홈 "지금 조치 필요": 위험도 + 기동 마감을 한눈에
export function ActionCard({ item }: { item: ActionItem }) {
  const router = useRouter();
  const e = item.event;
  const level = e.risk?.RISK_LEVEL_CD ?? 'HIGH';
  const p = item.plan;
  const c = p ? planColors[p.status] : colors.textMuted;
  let line = '교신 계획 계산 중';
  if (p?.status === 'MISSED') line = '기동 마감 경과 · 교신 불가';
  else if (p?.status === 'EXPIRED') line = '종료';
  else if (p && p.hoursToDeadline !== null) line = `기동 마감 ${fmtHours(p.hoursToDeadline)} 후 · 교신 ${p.passesLeft}회 남음`;

  return (
    <TouchableOpacity activeOpacity={0.85} onPress={() => router.push(`/event/${e.EVENT_ID}`)} style={s.card}>
      <View style={s.top}>
        <RiskBadge level={level} size="sm" />
        {e.response && e.response.STATUS_CD !== 'NEW' ? <Pill label={responseLabels[e.response.STATUS_CD]} color={colors.text} /> : null}
        <Text style={s.when}>최근접 {fmtCountdown(e.TCA_DTM)}</Text>
      </View>
      <Text style={s.title} numberOfLines={1}>{e.SAT_NAME} ↔ {e.TARGET_OBJ_NAME}</Text>
      <View style={s.deadline}>
        <View style={[s.deadlineDot, { backgroundColor: c }]} />
        <Text style={[s.deadlineText, { color: c }]}>{line}</Text>
      </View>
    </TouchableOpacity>
  );
}

function Metric({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={s.mLabel}>{label}</Text>
      <Text style={[s.mValue, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: colors.bgCard,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  when: { marginLeft: 'auto', color: colors.textMuted, fontSize: 13, fontWeight: '600' },
  title: { color: colors.text, fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },
  sub: { color: colors.textMuted, fontSize: 14, marginTop: 4 },
  deadline: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border },
  deadlineDot: { width: 8, height: 8, borderRadius: 4 },
  deadlineText: { fontSize: 14, fontWeight: '800' },
  metrics: { flexDirection: 'row', marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border, gap: 8 },
  mLabel: { color: colors.textSubtle, fontSize: 12 },
  mValue: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: 3 },
});
