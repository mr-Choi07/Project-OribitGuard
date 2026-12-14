import { useLocalSearchParams } from 'expo-router';
import { SlidersHorizontal } from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { BottomSheet } from '@/components/BottomSheet';
import { EventCard } from '@/components/EventCard';
import { Button, Empty, ErrorBox, Loading, Pill, Screen } from '@/components/ui';
import { RISK_ORDER, colors, radius, riskColors, riskLabels } from '@/constants/theme';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import type { ConjunctionEvent, RiskLevel, Satellite, SyncState } from '@/lib/types';
import { useApi } from '@/lib/useApi';

interface ListResponse {
  events: ConjunctionEvent[];
  sync: SyncState;
}

// OG-F-008: 등록 위성 기준 근접이벤트를 위험도 순으로 표시. 필터는 바텀시트로 연다.
export default function ConjunctionsScreen() {
  const [satId, setSatId] = useState<number | null>(null);
  const [levels, setLevels] = useState<RiskLevel[]>([]); // 빈 배열 = 전체
  const [soon, setSoon] = useState(false); // 앞으로 24시간 안의 이벤트만
  const [sheet, setSheet] = useState(false);
  // 홈 위험 요약 카드에서 넘어오면 그 조건으로 필터를 맞춘다 (OG-F-002). at 은 같은 조건을 다시 눌러도 적용되게 하는 값
  const params = useLocalSearchParams<{ levels?: string; within?: string; at?: string }>();
  useEffect(() => {
    if (!params.at) return;
    setLevels(params.levels ? (params.levels.split(',') as RiskLevel[]) : []);
    setSoon(params.within === '24');
    setSatId(null);
  }, [params.at, params.levels, params.within]);
  const sats = useApi(() => api.get<Satellite[]>('/satellites'));
  const { data, error, loading, refreshing, reload } = useApi(
    () => api.get<ListResponse>(`/conjunctions?days=14${satId ? `&satId=${satId}` : ''}`),
    [satId],
  );

  const shown = useMemo(
    () =>
      (data?.events ?? []).filter(
        (e) =>
          (levels.length === 0 || (e.risk && levels.includes(e.risk.RISK_LEVEL_CD))) &&
          (!soon || new Date(e.TCA_DTM).getTime() <= Date.now() + 24 * 3600 * 1000),
      ),
    [data, levels, soon],
  );
  const filterCount = (satId ? 1 : 0) + levels.length + (soon ? 1 : 0);
  const toggleLevel = (l: RiskLevel): void => setLevels((p) => (p.includes(l) ? p.filter((x) => x !== l) : [...p, l]));

  return (
    <Screen
      title="충돌분석"
      subtitle={`${soon ? '앞으로 24시간' : '향후 14일'} · 위험도 높은 순${filterCount ? ` · 필터 ${filterCount}` : ''}`}
      refreshing={refreshing}
      onRefresh={() => void reload()}
      right={
        <TouchableOpacity onPress={() => setSheet(true)} style={s.filterBtn}>
          <SlidersHorizontal size={20} color={colors.text} />
          {filterCount ? <View style={s.filterDot} /> : null}
        </TouchableOpacity>
      }
    >
      {data?.sync.lastError ? <Pill label="갱신 실패 · 마지막 성공 데이터 표시 중" color={colors.warning} /> : null}
      {data?.sync.lastSuccessAt ? (
        <Text style={s.sync}>마지막 동기화 {fmtDateTime(data.sync.lastSuccessAt)} · 6시간 주기</Text>
      ) : null}

      {loading ? <Loading /> : null}
      {error ? <ErrorBox message={error} onRetry={() => void reload()} /> : null}
      {data && shown.length === 0 ? (
        <Empty
          title={data.events.length === 0 ? '예정된 근접 이벤트가 없어요' : '조건에 맞는 이벤트가 없어요'}
          hint={data.events.length === 0 ? '위성을 등록했다면 동기화가 끝날 때까지 잠시 기다려주세요' : '필터를 조정해보세요'}
        />
      ) : null}
      <View style={{ gap: 12 }}>
        {shown.map((e) => <EventCard key={e.EVENT_ID} event={e} />)}
      </View>

      <BottomSheet visible={sheet} title="필터" onClose={() => setSheet(false)}>
        <Text style={s.label}>기간</Text>
        <View style={s.wrap}>
          {[false, true].map((v) => (
            <TouchableOpacity key={String(v)} onPress={() => setSoon(v)} style={[s.chip, soon === v && s.chipOn]}>
              <Text style={[s.chipText, soon === v && { color: colors.onPrimary }]}>{v ? '24시간 안' : '14일'}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={s.label}>위험도</Text>
        <View style={s.wrap}>
          {RISK_ORDER.map((l) => {
            const on = levels.includes(l);
            return (
              <TouchableOpacity key={l} onPress={() => toggleLevel(l)} style={[s.chip, on && s.chipOn]}>
                <View style={[s.dot, { backgroundColor: riskColors[l] }]} />
                <Text style={[s.chipText, on && { color: colors.onPrimary }]}>{riskLabels[l]}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {sats.data && sats.data.length > 1 ? (
          <>
            <Text style={s.label}>위성</Text>
            <View style={s.wrap}>
              <TouchableOpacity onPress={() => setSatId(null)} style={[s.chip, satId === null && s.chipOn]}>
                <Text style={[s.chipText, satId === null && { color: colors.onPrimary }]}>전체</Text>
              </TouchableOpacity>
              {sats.data.map((sat) => (
                <TouchableOpacity key={sat.SAT_ID} onPress={() => setSatId(sat.SAT_ID)} style={[s.chip, satId === sat.SAT_ID && s.chipOn]}>
                  <Text style={[s.chipText, satId === sat.SAT_ID && { color: colors.onPrimary }]}>{sat.SAT_NAME}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
          <Button label="초기화" variant="ghost" onPress={() => { setLevels([]); setSatId(null); setSoon(false); }} style={{ flex: 1 }} />
          <Button label={`${shown.length}건 보기`} onPress={() => setSheet(false)} style={{ flex: 2 }} />
        </View>
      </BottomSheet>
    </Screen>
  );
}

const s = StyleSheet.create({
  filterBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.bgSurface, alignItems: 'center', justifyContent: 'center' },
  filterDot: { position: 'absolute', top: 10, right: 11, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.danger },
  sync: { color: colors.textSubtle, fontSize: 13, marginLeft: 2 },
  label: { color: colors.textMuted, fontSize: 14, fontWeight: '700' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.chip, borderWidth: 1, borderColor: colors.borderStrong },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  dot: { width: 7, height: 7, borderRadius: 4 },
});
