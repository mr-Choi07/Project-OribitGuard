import { useLocalSearchParams } from 'expo-router';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { DistanceChart } from '@/components/DistanceChart';
import { ManeuverSim } from '@/components/ManeuverSim';
import { NoThrusterGuide } from '@/components/NoThrusterGuide';
import { PlanBanner, PlanTimeline } from '@/components/PlanPanel';
import { ResponsePanel } from '@/components/ResponsePanel';
import { Card, ErrorBox, Loading, Pill, RiskBadge, Row, Screen, SectionTitle, Skeleton } from '@/components/ui';
import { Glossary } from '@/components/Glossary';
import { colors, riskLabels } from '@/constants/theme';
import { api } from '@/lib/api';
import { OBJ_LABEL, fmtAge, fmtDateTime, fmtDistance, fmtHours, fmtPc, fmtSpeed, pcLabel, pcNote, uncertaintyOf } from '@/lib/format';
import type { EventDetail, Plan, SeriesResponse } from '@/lib/types';
import { useApi } from '@/lib/useApi';
import { useThrusters } from '@/lib/useThruster';

// OG-F-009 보정 근거 / 010 그래프 / 011 리포트 / 017 기동 마감 / 018 시뮬레이터 / 019 대응 상태
export default function EventScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const detail = useApi(() => api.get<EventDetail>(`/conjunctions/${id}`), [id]);
  const plan = useApi(() => api.get<{ plan: Plan }>(`/conjunctions/${id}/plan`), [id]);
  const series = useApi(() => api.get<SeriesResponse>(`/conjunctions/${id}/series`), [id]);

  const thrusters = useThrusters();
  const d = detail.data;
  const e = d?.event;
  const level = e?.risk?.RISK_LEVEL_CD ?? 'HIGH';
  const p = plan.data?.plan;

  const briefing =
    e && d
      ? [
          `[OrbitGuard] ${e.SAT_NAME} ↔ ${e.TARGET_OBJ_NAME} · ${riskLabels[level]}`,
          `최근접 ${fmtDateTime(e.TCA_DTM)} · 최근접 ${fmtDistance(e.MISS_DISTANCE)} · 상대속도 ${e.REL_VELOCITY < 0 ? '미상' : `${e.REL_VELOCITY.toFixed(1)}km/s`}`,
          d.basis ? `위험 점수 ${d.basis.correctedRiskScore.toFixed(2)} (데이터 오래됨 ×${d.basis.uncertaintyFactor.toFixed(2)}, 속도 ×${d.basis.relVelFactor.toFixed(2)})` : '',
          p && p.deadlineAt ? `기동 마감 ${fmtDateTime(p.deadlineAt)} (${fmtHours(p.hoursToDeadline ?? 0)} 후), 결정 시한 ${fmtDateTime(p.decideBy!)}` : p?.status === 'MISSED' ? '기동 마감 경과 (최근접 전 명령을 보낼 수 있는 교신 없음)' : '',
        ]
          .filter(Boolean)
          .join('\n')
      : '';

  return (
    <Screen
      refreshing={detail.refreshing}
      onRefresh={() => {
        void detail.reload();
        void plan.reload();
        void series.reload();
      }}
    >
      {detail.loading ? <Loading /> : null}
      {detail.error ? <ErrorBox message={detail.error} onRetry={() => void detail.reload()} /> : null}

      {d && e ? (
        <>
          <Card>
            <View style={s.head}>
              <RiskBadge level={level} />
              {d.basis?.dataError ? <Pill label="데이터 오류" color={colors.warning} /> : null}
              {d.basis?.failSafe ? <Pill label="안전을 위해 등급 올림" color={colors.warning} /> : null}
            </View>
            <Text style={s.title}>{e.SAT_NAME} ↔ {e.TARGET_OBJ_NAME}</Text>
            <Text style={s.sub}>{OBJ_LABEL[e.TARGET_OBJ_TYPE] ?? e.TARGET_OBJ_TYPE} · 위성 번호 {e.TARGET_NORAD_ID}</Text>
            <View style={{ marginTop: 10 }}>
              <Row label="가장 가까워지는 시각" value={fmtDateTime(e.TCA_DTM)} />
              <Row label="측정된 최근접 거리" value={fmtDistance(e.MISS_DISTANCE)} />
              <Row label="상대속도" value={fmtSpeed(e.REL_VELOCITY, 2)} />
              <Row label={pcLabel(e.SOURCE_CD)} value={fmtPc(e.MAX_PROB)} />
            </View>
            {pcNote(e.MAX_PROB) ? (
              <Text style={{ color: colors.textSubtle, fontSize: 12, lineHeight: 18, marginTop: 8 }}>
                {pcNote(e.MAX_PROB)}. 충돌확률은 두 물체의 위치 오차까지 따져서 계산한 값이고, 아래 위험 등급은 거리·데이터 오래됨·속도로 만든 우선순위 점수예요. 서로 다른 지표입니다.
              </Text>
            ) : null}
            {(() => {
              // 공식 충돌 경보(Space-Track)은 정밀 궤도결정 결과라 해당 없음. 궤도 정보로 구한 거리에만 오차 범위를 보여준다.
              const u = e.SOURCE_CD === 'SPACETRACK' ? null : uncertaintyOf(e.MISS_DISTANCE / 1000, e.risk?.TLE_AGE_DAYS);
              if (!u) return null;
              const tone = u.inside ? colors.warning : colors.success;
              return (
                <View style={{ marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: colors.bgSurface, borderLeftWidth: 4, borderLeftColor: tone }}>
                  <Text style={{ color: tone, fontSize: 13, fontWeight: '800' }}>
                    {u.inside ? '오차 범위 안 · 위험 여부 확정 불가' : '오차 범위 밖 · 거리 차이가 오차보다 큼'}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: 13, lineHeight: 19, marginTop: 4 }}>
                    궤도 정보 {e.risk?.TLE_AGE_DAYS?.toFixed(1)}일 경과 → 위치 오차 약 ±{u.errKm.toFixed(1)} km (가정). 최근접 거리 {fmtDistance(e.MISS_DISTANCE)}는 {u.inside ? '이 오차 안에 있어서 실제로는 더 가깝거나 더 멀 수 있어요. 최신 궤도 정보와 공식 충돌 경보로 재확인하세요.' : '오차보다 커서 판정이 비교적 믿을 만해요.'}
                  </Text>
                </View>
              );
            })()}
          </Card>

          <SectionTitle>지금 해야 할 일</SectionTitle>
          {plan.loading ? <Loading /> : null}
          {plan.error ? <ErrorBox message={plan.error} onRetry={() => void plan.reload()} /> : null}
          {p ? (
            <>
              <PlanBanner plan={p} />
              <Card>
                <PlanTimeline plan={p} />
              </Card>
            </>
          ) : null}

          <SectionTitle>대응 상태</SectionTitle>
          <Card>
            <ResponsePanel
              eventId={e.EVENT_ID}
              initialStatus={e.response?.STATUS_CD ?? 'NEW'}
              initialMemo={e.response?.MEMO ?? ''}
              briefing={briefing}
            />
          </Card>

          {thrusters.ready && !thrusters.has(e.SAT_ID) ? (
            <>
              <SectionTitle>추력기 없는 위성의 대응</SectionTitle>
              <Card>
                <NoThrusterGuide targetName={e.TARGET_OBJ_NAME} targetType={e.TARGET_OBJ_TYPE} />
              </Card>
            </>
          ) : p && p.status !== 'EXPIRED' ? (
            <>
              <SectionTitle>회피기동 시뮬레이터</SectionTitle>
              <Card>
                <ManeuverSim eventId={e.EVENT_ID} plan={p} />
              </Card>
            </>
          ) : null}

          {d.basis ? (
            <>
              <SectionTitle>위험 점수 계산 과정</SectionTitle>
              <Card>
                <Text style={s.formula}>{d.basis.formula}</Text>
                <Row label="측정된 거리" value={`${d.basis.missDistanceKm.toFixed(3)} km`} />
                <Row label={`데이터 오래됨 보정 (궤도 정보 ${fmtAge(d.basis.tleAgeDays)} 경과)`} value={`× ${d.basis.uncertaintyFactor.toFixed(3)}`} />
                <Row label="속도 보정" value={`× ${d.basis.relVelFactor.toFixed(3)}`} />
                <View style={s.divider} />
                <Row label="최종 위험 점수" value={d.basis.correctedRiskScore.toFixed(3)} valueColor={colors.danger} />
                <Text style={s.hint}>점수가 낮을수록 위험합니다 · 0~2 위급 · 2~5 고위험 · 5~10 주의 · 10~20 낮음 · 20 이상 안전</Text>
                {d.basis.notes.map((n) => (
                  <Text key={n} style={s.note}>⚠ {n}</Text>
                ))}
              </Card>
            </>
          ) : null}

          <SectionTitle>거리 변화</SectionTitle>
          <Card>
            {series.loading ? <Skeleton height={230} lines={2} /> : null}
            {series.error ? <ErrorBox message={series.error} onRetry={() => void series.reload()} /> : null}
            {series.data ? (
              <>
                {d.basis ? (
                  <DistanceChart
                    series={series.data.series}
                    tca={series.data.tca}
                    missKm={series.data.socratesMissKm}
                    uncertaintyFactor={d.basis.uncertaintyFactor}
                    relVelFactor={d.basis.relVelFactor}
                  />
                ) : null}
                <Text style={s.hint}>
                  {series.data.demo
                    ? '시연용 합성 곡선이에요. 최근접 거리와 상대속도로 그렸습니다.'
                    : `궤도 정보 전파 기반 추정이라 공식 최근접 거리(${series.data.socratesMissKm.toFixed(2)} km)와 차이가 있을 수 있습니다.`}
                </Text>
              </>
            ) : null}
          </Card>

          <SectionTitle>권고사항</SectionTitle>
          <Card style={{ gap: 8 }}>
            {d.recommendations.map((r) => (
              <Text key={r} style={s.rec}>• {r}</Text>
            ))}
          </Card>

          <SectionTitle>용어가 어려우셨나요?</SectionTitle>
          <Glossary />
        </>
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 10 },
  title: { color: colors.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.4 },
  sub: { color: colors.textMuted, fontSize: 14, marginTop: 4 },
  formula: { color: colors.textMuted, fontSize: 13, marginBottom: 10, lineHeight: 20, backgroundColor: colors.bgSurface, padding: 10, borderRadius: 10, overflow: 'hidden' },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: 6 },
  hint: { color: colors.textSubtle, fontSize: 12, marginTop: 8, lineHeight: 18 },
  note: { color: colors.warning, fontSize: 13, marginTop: 6 },
  rec: { color: colors.text, fontSize: 14, lineHeight: 21 },
});
