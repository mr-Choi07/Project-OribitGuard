import { useRouter } from 'expo-router';
import { User } from 'lucide-react-native';
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ActionCard } from '@/components/EventCard';
import { Button, Card, Empty, ErrorBox, Loading, Pill, RiskBadge, Screen, SectionTitle } from '@/components/ui';
import { colors, riskColors } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { Glossary } from '@/components/Glossary';
import { api } from '@/lib/api';
import { fmtAge, fmtDateTime } from '@/lib/format';
import type { ActionItem, ConjunctionEvent, RiskLevel, RiskSummary, SatelliteStatus } from '@/lib/types';
import { useApi } from '@/lib/useApi';
import { useDemo } from '@/lib/useDemo';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

interface HomeData {
  summary: RiskSummary;
  sats: SatelliteStatus[];
  actions: { items: ActionItem[]; total: number };
  upcoming: ConjunctionEvent | null;
}

export default function HomeScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const demo = useDemo();
  const [seeding, setSeeding] = useState(false);
  const [seedError, setSeedError] = useState<string | null>(null);
  const { data, error, loading, refreshing, reload } = useApi<HomeData>(async () => {
    const [summary, sats, actions, upcoming] = await Promise.all([
      api.get<RiskSummary>('/risk/summary'),
      api.get<SatelliteStatus[]>('/satellites/status'),
      api.get<{ items: ActionItem[]; total: number }>('/actions'),
      api.get<{ event: ConjunctionEvent | null }>('/conjunctions/upcoming'),
    ]);
    return { summary, sats, actions, upcoming: upcoming.event };
  });

  const seedDemo = async (): Promise<void> => {
    setSeeding(true);
    setSeedError(null);
    try {
      await api.post('/demo/seed', undefined, 60000);
      await reload();
    } catch (e) {
      setSeedError((e as Error).message);
    } finally {
      setSeeding(false);
    }
  };

  // 위험 요약 → 충돌분석 (필터 적용, OG-F-002)
  const openFiltered = (levels: RiskLevel[]): void =>
    router.push({ pathname: '/(tabs)/conjunctions', params: { levels: levels.join(','), within: '24', at: String(Date.now()) } });

  const now = new Date();
  const dateLabel = `${now.getMonth() + 1}월 ${now.getDate()}일 ${WEEKDAYS[now.getDay()]}요일`;
  const total = data ? data.summary.counts.high + data.summary.counts.caution + data.summary.counts.safe : 0;

  return (
    <Screen
      title={`${user?.name ?? '운영자'}님`}
      subtitle={dateLabel}
      refreshing={refreshing}
      onRefresh={() => void reload()}
      right={
        <TouchableOpacity onPress={() => router.push('/mypage')} style={s.me}>
          <User size={20} color={colors.text} />
        </TouchableOpacity>
      }
    >
      {loading ? <Loading /> : null}
      {error ? <ErrorBox message={error} onRetry={() => void reload()} /> : null}

      {data && data.summary.satelliteCount === 0 ? (
        <Empty
          title="위성을 등록해주세요"
          hint="위성 번호로 위성을 등록하면 근접 이벤트를 자동으로 분석합니다"
          action={
            <>
              {demo ? <Button label="데모 위성 3기 불러오기" onPress={() => void seedDemo()} loading={seeding} /> : null}
              <Button label="직접 등록하기" variant={demo ? 'ghost' : 'primary'} onPress={() => router.push('/(tabs)/satellites')} />
              {seedError ? <ErrorBox message={seedError} /> : null}
            </>
          }
        />
      ) : null}

      {data && data.summary.satelliteCount > 0 ? (
        <>
          <TouchableOpacity activeOpacity={0.9} onPress={() => openFiltered([])}>
            <View style={s.hero}>
              <Text style={s.heroEyebrow}>앞으로 24시간</Text>
              <Text style={s.heroNumber}>{total}<Text style={s.heroUnit}>건</Text></Text>
              <Text style={s.heroSub}>근접 이벤트가 예정되어 있어요</Text>
              <Text style={s.heroFocus}>
                {total === 0 ? '확인할 이벤트가 없어요' : data.actions.total === 0 ? '지금 조치가 필요한 건은 없어요' : `먼저 처리할 건 ${data.actions.total}건이에요 (아래 목록)`}
              </Text>
              <View style={s.stats}>
                <Stat label="고위험" value={data.summary.counts.high} color={riskColors.CRITICAL} onPress={() => openFiltered(['CRITICAL', 'HIGH'])} />
                <Stat label="주의" value={data.summary.counts.caution} color={riskColors.MEDIUM} onPress={() => openFiltered(['MEDIUM'])} />
                <Stat label="안전" value={data.summary.counts.safe} color={riskColors.SAFE} onPress={() => openFiltered(['LOW', 'SAFE'])} />
              </View>
            </View>
          </TouchableOpacity>

          {/* OG-F-004: 가장 임박한 고위험 이벤트 1건. 없으면 숨긴다 */}
          {data.upcoming ? (
            <TouchableOpacity activeOpacity={0.85} onPress={() => router.push({ pathname: '/event/[id]', params: { id: String(data.upcoming!.EVENT_ID) } })}>
              <View style={[s.banner, { borderColor: riskColors[data.upcoming.risk?.RISK_LEVEL_CD ?? 'HIGH'] }]}>
                <View style={s.bannerTop}>
                  <Text style={s.bannerEyebrow}>임박 고위험 이벤트</Text>
                  <RiskBadge level={data.upcoming.risk?.RISK_LEVEL_CD ?? 'HIGH'} />
                </View>
                <Text style={s.satName}>{data.upcoming.SAT_NAME} ↔ {data.upcoming.TARGET_OBJ_NAME}</Text>
                <Text style={s.satSub}>최근접 예정 {fmtDateTime(data.upcoming.TCA_DTM)} · 눌러서 상세 리포트</Text>
              </View>
            </TouchableOpacity>
          ) : null}

          <SectionTitle>{`지금 조치 필요${data.actions.total ? ` · ${data.actions.total}건` : ''}`}</SectionTitle>
          {data.actions.items.length === 0 ? (
            <Card><Text style={s.allClear}>처리할 위급·고위험 이벤트가 없어요. 모두 대응 완료 상태예요.</Text></Card>
          ) : (
            data.actions.items.slice(0, 3).map((it) => <ActionCard key={it.event.EVENT_ID} item={it} />)
          )}
          {data.actions.total > 3 ? (
            <TouchableOpacity onPress={() => router.push('/(tabs)/conjunctions')}>
              <Text style={s.more}>전체 {data.actions.total}건 보기</Text>
            </TouchableOpacity>
          ) : null}

          <SectionTitle>내 위성</SectionTitle>
          {data.sats.map((sat) => (
            <TouchableOpacity key={sat.SAT_ID} activeOpacity={0.85} onPress={() => router.push('/(tabs)/satellites')}>
              <Card style={s.satRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.satName}>{sat.SAT_NAME}</Text>
                  <Text style={s.satSub}>위성 번호 {sat.NORAD_ID} · 궤도 정보 {fmtAge(sat.TLE_AGE_DAYS)} 경과</Text>
                </View>
                {sat.STATUS_CD === 'STALE' ? <Pill label="갱신 필요" color={colors.warning} /> : <Pill label="정상" color={colors.success} />}
              </Card>
            </TouchableOpacity>
          ))}
        </>
      ) : null}
      <Glossary />
    </Screen>
  );
}

function Stat({ label, value, color, onPress }: { label: string; value: number; color: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={{ flex: 1 }} onPress={onPress} accessibilityLabel={`${label} ${value}건 보기`}>
      <View style={s.statTop}>
        <View style={[s.statDot, { backgroundColor: color }]} />
        <Text style={s.statLabel}>{label}</Text>
      </View>
      <Text style={s.statValue}>{value}</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  me: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.bgSurface, alignItems: 'center', justifyContent: 'center' },
  hero: { backgroundColor: colors.bgInk, borderRadius: 28, padding: 24 },
  heroEyebrow: { color: 'rgba(255,255,255,0.8)', fontSize: 13, fontWeight: '700', letterSpacing: 1 },
  heroNumber: { color: '#fff', fontSize: 72, fontWeight: '900', letterSpacing: -3, marginTop: 6, lineHeight: 78 },
  heroUnit: { fontSize: 24, fontWeight: '700', letterSpacing: 0 },
  heroSub: { color: 'rgba(255,255,255,0.7)', fontSize: 14, marginTop: 2 },
  heroFocus: { color: '#fff', fontSize: 15, fontWeight: '800', marginTop: 10 },
  stats: { flexDirection: 'row', marginTop: 24, paddingTop: 18, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.14)' },
  statTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statDot: { width: 7, height: 7, borderRadius: 4 },
  statLabel: { color: 'rgba(255,255,255,0.82)', fontSize: 13 },
  statValue: { color: '#fff', fontSize: 28, fontWeight: '800', marginTop: 4 },
  banner: { borderWidth: 1.5, borderRadius: 20, padding: 16, backgroundColor: colors.bg },
  bannerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  bannerEyebrow: { color: colors.textMuted, fontSize: 13, fontWeight: '800' },
  allClear: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  more: { color: colors.textMuted, fontSize: 14, fontWeight: '700', textAlign: 'center', paddingVertical: 4 },
  satRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 16 },
  satName: { color: colors.text, fontSize: 16, fontWeight: '800' },
  satSub: { color: colors.textMuted, fontSize: 13, marginTop: 4 },
});
