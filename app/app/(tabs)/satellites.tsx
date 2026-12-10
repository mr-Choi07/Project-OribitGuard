import { useRouter } from 'expo-router';
import { Globe2, Plus, RefreshCw, Trash2 } from 'lucide-react-native';
import React, { useState } from 'react';
import { Alert, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { BottomSheet } from '@/components/BottomSheet';
import { Button, Card, Empty, ErrorBox, Loading, Pill, Screen } from '@/components/ui';
import { colors, radius } from '@/constants/theme';
import { api } from '@/lib/api';
import { fmtAge, fmtDateTime } from '@/lib/format';
import type { Satellite } from '@/lib/types';
import { useApi } from '@/lib/useApi';
import { useDemo } from '@/lib/useDemo';
import { useThrusters } from '@/lib/useThruster';

// 시연 모드에서 한 번에 고를 수 있는 예시 위성 번호
const DEMO_IDS: { id: string; label: string }[] = [
  { id: '25544', label: 'ISS' },
  { id: '53495', label: 'STARLINK-4429' },
  { id: '90001', label: '큐브샛 예시' },
];

function confirm(title: string, message: string, onOk: () => void): void {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n${message}`)) onOk();
    return;
  }
  Alert.alert(title, message, [
    { text: '취소', style: 'cancel' },
    { text: '확인', style: 'destructive', onPress: onOk },
  ]);
}

export default function SatellitesScreen() {
  const router = useRouter();
  const demo = useDemo();
  const thrusters = useThrusters();
  const { data, error, loading, refreshing, reload } = useApi(() => api.get<Satellite[]>('/satellites'));
  const [open, setOpen] = useState(false);
  const [norad, setNorad] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const add = async (id: string = norad): Promise<void> => {
    setFormError(null);
    if (!/^\d{1,9}$/.test(id.trim())) {
      setFormError('위성 번호는 숫자로 입력해주세요 (예: 25544)');
      return;
    }
    setBusy(true);
    try {
      await api.post('/satellites', { noradId: id.trim() });
      setOpen(false);
      setNorad('');
      await reload();
    } catch (e) {
      setFormError((e as Error).message); // 존재하지 않는 ID, CelesTrak 실패 → 재시도 가능
    } finally {
      setBusy(false);
    }
  };

  const refreshTle = async (sat: Satellite): Promise<void> => {
    setBusyId(sat.SAT_ID);
    setNotice(null);
    try {
      const r = await api.post<{ changed: boolean }>(`/satellites/${sat.SAT_ID}/refresh`);
      setNotice(r.changed ? `${sat.SAT_NAME} 궤도 정보를 최신으로 갱신하고 위험도를 다시 계산했어요` : `${sat.SAT_NAME}은(는) 이미 최신 궤도 정보입니다`);
      await reload();
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const remove = (sat: Satellite): void =>
    confirm('위성 삭제', `${sat.SAT_NAME}과(와) 관련 이벤트를 모두 삭제합니다.`, () => {
      void api.del(`/satellites/${sat.SAT_ID}`).then(() => reload());
    });

  return (
    <Screen
      title="위성"
      subtitle="위성 번호로 등록하면 궤도 정보를 자동으로 가져와요"
      refreshing={refreshing}
      onRefresh={() => void reload()}
      right={
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity onPress={() => router.push('/globe')} style={s.globe} accessibilityLabel="지구본으로 보기">
            <Globe2 size={22} color={colors.text} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setOpen(true)} style={s.add}>
            <Plus size={22} color={colors.onPrimary} />
          </TouchableOpacity>
        </View>
      }
    >
      {loading ? <Loading /> : null}
      {error ? <ErrorBox message={error} onRetry={() => void reload()} /> : null}
      {notice ? <Text style={s.notice}>{notice}</Text> : null}

      {data && data.length === 0 ? (
        <Empty title="등록된 위성이 없어요" hint="오른쪽 위 + 버튼으로 위성 번호를 입력하세요. 예: ISS = 25544" />
      ) : null}

      {data?.map((sat) => (
        <TouchableOpacity key={sat.SAT_ID} activeOpacity={0.85} onPress={() => router.push(`/satellite/${sat.SAT_ID}`)}>
          <Card>
            <View style={s.top}>
              <Text style={s.name}>{sat.SAT_NAME}</Text>
              {sat.STATUS_CD === 'STALE' ? <Pill label="궤도 정보 갱신 필요" color={colors.warning} /> : <Pill label="정상" color={colors.success} />}
            </View>
            <Text style={s.sub}>
              위성 번호 {sat.NORAD_ID} · 마지막 궤도 정보 {sat.TLE_EPOCH_DTM ? fmtDateTime(sat.TLE_EPOCH_DTM) : '-'} ({fmtAge(sat.TLE_AGE_DAYS)} 전)
            </Text>
            <TouchableOpacity style={s.thrusterRow} onPress={() => thrusters.toggle(sat.SAT_ID)} activeOpacity={0.7}>
              <Text style={s.thrusterLabel}>추력기(회피용 엔진)</Text>
              <Pill label={thrusters.has(sat.SAT_ID) ? '있음' : '없음 · 직접 피할 수 없음'} color={thrusters.has(sat.SAT_ID) ? colors.success : colors.warning} />
              <Text style={s.thrusterHint}>눌러서 바꾸기</Text>
            </TouchableOpacity>
            {sat.TLE_OLD_WARNING ? <Text style={s.warn}>궤도 정보가 7일 이상 지나 정확도가 낮을 수 있어요</Text> : null}
            <View style={s.actions}>
              <TouchableOpacity style={s.act} onPress={() => void refreshTle(sat)} disabled={busyId === sat.SAT_ID}>
                <RefreshCw size={16} color={colors.text} />
                <Text style={s.actText}>{busyId === sat.SAT_ID ? '갱신 중...' : '궤도 정보 갱신'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.act} onPress={() => remove(sat)}>
                <Trash2 size={16} color={colors.danger} />
                <Text style={[s.actText, { color: colors.danger }]}>삭제</Text>
              </TouchableOpacity>
            </View>
          </Card>
        </TouchableOpacity>
      ))}

      <BottomSheet visible={open} title="위성 등록" onClose={() => { setOpen(false); setFormError(null); }}>
        <TextInput
          style={s.input}
          placeholder="위성 번호 (예: 25544)"
          placeholderTextColor={colors.textSubtle}
          keyboardType="number-pad"
          value={norad}
          onChangeText={setNorad}
          autoFocus
        />
        {demo ? (
          <View style={s.quick}>
            {DEMO_IDS.map((d) => (
              <TouchableOpacity key={d.id} style={s.quickChip} onPress={() => setNorad(d.id)}>
                <Text style={s.quickText}>{d.label} · {d.id}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
        {formError ? <ErrorBox message={formError} onRetry={() => void add()} /> : null}
        <Button label="등록" onPress={() => void add()} loading={busy} disabled={!norad.trim()} />
      </BottomSheet>
    </Screen>
  );
}

const s = StyleSheet.create({
  add: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  globe: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.bgSurface, alignItems: 'center', justifyContent: 'center' },
  thrusterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, flexWrap: 'wrap' },
  thrusterLabel: { color: colors.textMuted, fontSize: 13, fontWeight: '700' },
  thrusterHint: { color: colors.textSubtle, fontSize: 12 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { color: colors.text, fontSize: 18, fontWeight: '800', flex: 1, letterSpacing: -0.3 },
  sub: { color: colors.textMuted, fontSize: 14, marginTop: 8 },
  warn: { color: colors.warning, fontSize: 13, marginTop: 6 },
  notice: { color: colors.textMuted, fontSize: 14, marginLeft: 2 },
  actions: { flexDirection: 'row', gap: 22, marginTop: 16, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 14 },
  act: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  actText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  input: { height: 54, borderRadius: radius.button, backgroundColor: colors.bgSurface, paddingHorizontal: 18, color: colors.text, fontSize: 17 },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quickChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.chip, borderWidth: 1, borderColor: colors.borderStrong },
  quickText: { color: colors.text, fontSize: 13, fontWeight: '600' },
});
