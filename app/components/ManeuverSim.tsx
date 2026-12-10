import Slider from '@react-native-community/slider';
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors, radius, riskColors, riskLabels } from '@/constants/theme';
import { api } from '@/lib/api';
import { fmtDateTime, fmtDistance } from '@/lib/format';
import type { ManeuverResult, Plan, RiskLevel } from '@/lib/types';
import { ErrorBox, Pill } from './ui';

const MAX_CMS = 100;

// OG-F-018: Δv 를 조절하면 새 최근접거리와 위험도가 다시 계산된다
export function ManeuverSim({ eventId, plan }: { eventId: number; plan: Plan }) {
  const feasible = plan.passes.filter((p) => p.feasible);
  const [dv, setDv] = useState(10);
  const [passIndex, setPassIndex] = useState<number | null>(feasible.length ? feasible[feasible.length - 1]!.index : null);
  const [res, setRes] = useState<ManeuverResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  // 슬라이더를 움직이는 동안은 호출을 모았다가 멈추면 계산한다
  useEffect(() => {
    const mine = ++seq.current;
    setBusy(true);
    const t = setTimeout(() => {
      api
        .post<ManeuverResult>(`/conjunctions/${eventId}/maneuver`, passIndex === null ? { dvCms: dv } : { dvCms: dv, passIndex })
        .then((r) => {
          if (mine !== seq.current) return;
          setRes(r);
          setError(null);
        })
        .catch((e: Error) => mine === seq.current && setError(e.message))
        .finally(() => mine === seq.current && setBusy(false));
    }, 350);
    return () => clearTimeout(t);
  }, [dv, passIndex, eventId]);

  return (
    <View style={{ gap: 14 }}>
      <View>
        <View style={s.labelRow}>
          <Text style={s.label}>기동량 (위성 속도를 바꾸는 양)</Text>
          <Text style={s.dvValue}>{dv} cm/s</Text>
        </View>
        <Slider
          minimumValue={1}
          maximumValue={MAX_CMS}
          step={1}
          value={dv}
          onValueChange={(v) => setDv(Math.round(v))}
          minimumTrackTintColor={colors.text}
          maximumTrackTintColor={colors.borderStrong}
          thumbTintColor={colors.text}
        />
      </View>

      <View>
        <Text style={s.label}>기동 시점</Text>
        <View style={s.chips}>
          {feasible.map((p) => (
            <TouchableOpacity key={p.index} onPress={() => setPassIndex(p.index)} style={[s.chip, passIndex === p.index && s.chipOn]}>
              <Text style={[s.chipText, passIndex === p.index && { color: colors.onPrimary }]}>
                교신 #{p.index + 1} · {fmtDateTime(p.tMax).slice(6)}
              </Text>
            </TouchableOpacity>
          ))}
          {feasible.length === 0 ? <Text style={s.hypo}>명령을 보낼 수 있는 교신이 없어 &quot;12시간 전에 기동했다면&quot; 가정으로 계산해요.</Text> : null}
        </View>
      </View>

      {error ? <ErrorBox message={error} /> : null}

      {res ? (
        <View style={[s.result, busy && { opacity: 0.5 }]}>
          {res.hypothetical ? <Pill label="가정 시나리오 · 현실에서는 실행 불가" color={colors.warning} /> : null}
          <View style={s.beforeAfter}>
            <Level label="기동 전" level={res.before.level} score={res.before.score} />
            <Text style={s.arrow}>→</Text>
            <Level label="기동 후" level={res.after.level} score={res.after.score} />
          </View>
          <Row label="최근접 거리" value={`${fmtDistance(res.missM.before)} → ${fmtDistance(res.missM.typical)}`} strong />
          <Row label="가능한 범위" value={`${fmtDistance(res.missM.worst)} ~ ${fmtDistance(res.missM.best)}`} />
          <Row label="기동 후 위치 이동" value={`약 ${fmtDistance(res.displacementM)}`} />
          <Row label="최근접까지 남기는 시간" value={`${res.leadHours}시간`} />
          {res.afterWorst.level !== res.after.level ? (
            <Text style={s.caution}>
              최악의 방향이면 {riskLabels[res.afterWorst.level]}({res.afterWorst.score})까지 내려갈 수 있어요.
            </Text>
          ) : null}

          {res.required.length > 0 ? (
            <View style={{ marginTop: 6 }}>
              <Text style={s.label}>이 시점에 목표 등급까지 필요한 기동량 (눌러서 적용)</Text>
              <View style={s.chips}>
                {res.required.map((r) => (
                  <TouchableOpacity key={r.level} onPress={() => setDv(Math.min(MAX_CMS, Math.max(1, Math.ceil(r.dvCms))))} style={s.reqChip}>
                    <View style={[s.dot, { backgroundColor: riskColors[r.level] }]} />
                    <Text style={s.chipText}>{riskLabels[r.level]} · {r.dvCms} cm/s</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ) : null}
          <Text style={s.model}>{res.model}. 실제 기동 계획에는 정밀 궤도결정이 필요해요.</Text>
        </View>
      ) : null}
    </View>
  );
}

function Level({ label, level, score }: { label: string; level: RiskLevel; score: number }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={s.small}>{label}</Text>
      <Text style={[s.levelText, { color: riskColors[level] }]}>{riskLabels[level]}</Text>
      <Text style={s.small}>점수 {score.toFixed(2)}</Text>
    </View>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={[s.rowValue, strong && { fontWeight: '800' }]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  label: { color: colors.textMuted, fontSize: 14, fontWeight: '700' },
  dvValue: { color: colors.text, fontSize: 22, fontWeight: '900', letterSpacing: -0.5 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.chip, borderWidth: 1, borderColor: colors.borderStrong },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  hypo: { color: colors.textMuted, fontSize: 13, lineHeight: 20 },
  result: { backgroundColor: colors.bgSurface, borderRadius: 16, padding: 16, gap: 8 },
  beforeAfter: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 4 },
  arrow: { color: colors.textSubtle, fontSize: 22 },
  levelText: { fontSize: 24, fontWeight: '900', letterSpacing: -0.5, marginVertical: 2 },
  small: { color: colors.textMuted, fontSize: 13 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  rowLabel: { color: colors.textMuted, fontSize: 14 },
  rowValue: { color: colors.text, fontSize: 14, fontWeight: '600' },
  caution: { color: colors.warning, fontSize: 13, lineHeight: 20 },
  reqChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.chip, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.borderStrong },
  dot: { width: 7, height: 7, borderRadius: 4 },
  model: { color: colors.textSubtle, fontSize: 12, lineHeight: 18, marginTop: 6 },
});
