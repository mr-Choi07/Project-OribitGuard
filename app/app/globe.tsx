import Slider from '@react-native-community/slider';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Globe, type GlobeFocus, type GlobeSat } from '@/components/Globe';
import { Card, Empty, ErrorBox, Loading, Pill, Row, Screen, SectionTitle } from '@/components/ui';
import { colors, riskColors, riskLabels } from '@/constants/theme';
import { api } from '@/lib/api';
import { OBJ_LABEL, fmtDateTime } from '@/lib/format';
import type { GlobePartner, GlobeResponse, OrbitResponse, Satellite } from '@/lib/types';
import { useApi } from '@/lib/useApi';
import { useDemo } from '@/lib/useDemo';

const PALETTE = ['#1D4ED8', '#C2410C', '#15803D', '#A21CAF', '#B45309', '#0E7490'];
const MAX_MIN = 180;
const KOREA_PREVIEW = 8;

interface GlobeData {
  sats: GlobeSat[];
  globe: GlobeResponse | null;
}

const fmtIn = (m: number): string => (m <= 0 ? '이미 지남' : m >= 60 * 24 ? `${Math.round(m / 60 / 24)}일 후` : m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분 후` : `${m}분 후`);

// 내 위성의 현재 위치와 향후 3시간 경로, 접근하는 물체, 한국 위성을 지구본 위에 보여준다
export default function GlobeScreen() {
  const router = useRouter();
  const demo = useDemo();
  const [minute, setMinute] = useState(0);
  const [showPartners, setShowPartners] = useState(true);
  const [showKorea, setShowKorea] = useState(true);
  const [focus, setFocus] = useState<GlobeFocus | null>(null);
  const [hotPartner, setHotPartner] = useState<number | null>(null);
  const [hotKorea, setHotKorea] = useState<string | null>(null);
  const [koreaAll, setKoreaAll] = useState(false);

  const { data, error, loading, refreshing, reload } = useApi<GlobeData>(async () => {
    const sats = await api.get<Satellite[]>('/satellites');
    const orbits = await Promise.all(
      sats.map(async (sat, i) => {
        try {
          const o = await api.get<OrbitResponse>(`/satellites/${sat.SAT_ID}/orbit?minutes=${MAX_MIN}`);
          return { id: sat.SAT_ID, name: sat.SAT_NAME, color: PALETTE[i % PALETTE.length]!, points: o.points };
        } catch {
          return null;
        }
      }),
    );
    const globe = await api.get<GlobeResponse>('/globe').catch(() => null);
    return { sats: orbits.filter((x): x is GlobeSat => x !== null && x.points.length > 0), globe };
  });

  const label = minute === 0 ? '지금' : minute >= 60 ? `${Math.floor(minute / 60)}시간${minute % 60 ? ` ${minute % 60}분` : ''} 후` : `${minute}분 후`;
  const partners = data?.globe?.partners ?? [];
  const korea = data?.globe?.korea ?? null;

  const focusPartner = (p: GlobePartner): void => {
    setHotPartner(p.eventId);
    setHotKorea(null);
    setShowPartners(true);
    if (p.minutesFromNow >= 0 && p.minutesFromNow <= MAX_MIN) setMinute(p.minutesFromNow);
    setFocus({ lat: p.lat, lon: p.lon, nonce: Date.now() });
  };
  const focusKorea = (id: string): void => {
    const k = korea?.items.find((x) => x.id === id);
    if (!k) return;
    const pt = k.points[Math.min(Math.round(minute / (korea?.stepMin ?? 2)), k.points.length - 1)];
    if (!pt) return;
    setHotKorea(id);
    setHotPartner(null);
    setShowKorea(true);
    setFocus({ lat: pt[0], lon: pt[1], nonce: Date.now() });
  };

  return (
    <Screen title="지구본" subtitle="내 위성 · 접근하는 물체 · 한국 위성" refreshing={refreshing} onRefresh={() => void reload()}>
      {loading ? <Loading /> : null}
      {error ? <ErrorBox message={error} onRetry={() => void reload()} /> : null}
      {data && data.sats.length === 0 ? <Empty title="표시할 위성이 없어요" hint="위성 탭에서 위성을 등록하면 지구본에 나타나요" /> : null}
      {data && data.sats.length > 0 ? (
        <>
          <Card style={{ padding: 8 }}>
            <Globe
              sats={data.sats}
              minute={minute}
              partners={showPartners ? partners : []}
              korea={showKorea ? korea : null}
              focus={focus}
              highlightPartner={hotPartner}
              highlightKorea={hotKorea}
            />
            <View style={s.layers}>
              <TouchableOpacity style={[s.chip, showPartners && s.chipOn]} onPress={() => setShowPartners((v) => !v)}>
                <Text style={[s.chipText, showPartners && s.chipTextOn]}>◆ 접근하는 물체 {partners.length}</Text>
              </TouchableOpacity>
              {korea ? (
                <TouchableOpacity style={[s.chip, showKorea && s.chipOn]} onPress={() => setShowKorea((v) => !v)}>
                  <Text style={[s.chipText, showKorea && s.chipTextOn]}>● 한국 위성 {korea.items.length}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            <Text style={s.help}>화면을 끌어서 지구를 돌려 보세요 · 색 점선은 내 위성의 향후 3시간 경로</Text>
          </Card>

          <Card>
            <View style={s.timeRow}>
              <Text style={s.timeLabel}>시간</Text>
              <Text style={s.timeValue}>{label}</Text>
            </View>
            <Slider
              minimumValue={0}
              maximumValue={MAX_MIN}
              step={1}
              value={minute}
              onValueChange={(v) => setMinute(Math.round(v))}
              minimumTrackTintColor={colors.text}
              maximumTrackTintColor={colors.borderStrong}
              thumbTintColor={colors.text}
            />
            <View style={s.quick}>
              {[0, 30, 60, 120, 180].map((m) => (
                <TouchableOpacity key={m} style={[s.chip, minute === m && s.chipOn]} onPress={() => setMinute(m)}>
                  <Text style={[s.chipText, minute === m && s.chipTextOn]}>{m === 0 ? '지금' : m >= 60 ? `${m / 60}시간` : `${m}분`}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </Card>

          <SectionTitle>내 위성</SectionTitle>
          <Card>
            {data.sats.map((sat) => {
              const pt = sat.points[Math.min(minute, sat.points.length - 1)];
              return (
                <View key={sat.id} style={s.legend}>
                  <View style={[s.dot, { backgroundColor: sat.color }]} />
                  <View style={{ flex: 1 }}>
                    <Row label={sat.name} value={pt ? `${pt.lat.toFixed(1)}°, ${pt.lon.toFixed(1)}° · ${pt.altKm.toFixed(0)}km` : '-'} />
                  </View>
                </View>
              );
            })}
          </Card>

          <SectionTitle>{`내 위성에 접근하는 물체 · ${partners.length}건`}</SectionTitle>
          <Card>
            <Text style={s.note}>
              ◆ 표시는 상대 물체가 있는 곳이 아니라, <Text style={s.bold}>내 위성이 그 물체와 가장 가까워지는 시각에 있을 지점</Text>이에요. 눌러서 지구본에서 확인하세요.
              {demo ? ' (시연 모드의 이벤트는 합성 데이터예요.)' : ''}
            </Text>
            {partners.length === 0 ? <Text style={s.empty}>앞으로 48시간 안에 접근하는 물체가 없어요</Text> : null}
            {partners.map((p) => (
              <TouchableOpacity key={p.eventId} style={[s.item, p.eventId === hotPartner && s.itemOn]} onPress={() => focusPartner(p)} activeOpacity={0.8}>
                <View style={[s.diamond, { backgroundColor: riskColors[p.level] }]} />
                <View style={{ flex: 1 }}>
                  <Text style={s.itemTitle}>{p.name} <Text style={s.itemSub}>↔ {p.satName ?? '내 위성'}</Text></Text>
                  <Text style={s.itemSub}>
                    {OBJ_LABEL[p.type]} · {riskLabels[p.level]} · 최근접 {fmtIn(p.minutesFromNow)} ({fmtDateTime(p.tca)}) · 거리 {p.missKm.toFixed(2)}km
                  </Text>
                </View>
                <TouchableOpacity onPress={() => router.push(`/event/${p.eventId}`)} hitSlop={8}>
                  <Text style={s.link}>리포트 ›</Text>
                </TouchableOpacity>
              </TouchableOpacity>
            ))}
          </Card>

          {korea ? (
            <>
              <SectionTitle>{`한국 위성 · ${korea.items.length}개`}</SectionTitle>
              <Card>
                <Text style={s.note}>
                  미 우주군 Space-Track의 공개 데이터(국가코드 SKOR)를 <Text style={s.bold}>{fmtDateTime(korea.fetchedAt)}에 받아 저장한 궤도 정보</Text>로 계산한 위치예요. 지금 이 순간의 실시간 위치가 아니라 예측값이고, 저장 후 시간이 지날수록 실제와 차이가 커져요. 운영이 끝난 위성과 로켓 잔해도 포함돼 있어요.
                  {korea.excluded.length ? ` 달 궤도선처럼 지구 궤도가 아닌 ${korea.excluded.join(', ')}은(는) 제외했어요.` : ''}
                </Text>
                {(koreaAll ? korea.items : korea.items.slice(0, KOREA_PREVIEW)).map((k) => (
                  <TouchableOpacity key={k.id} style={[s.item, k.id === hotKorea && s.itemOn]} onPress={() => focusKorea(k.id)} activeOpacity={0.8}>
                    <View style={[s.dotSm, { backgroundColor: '#0891B2' }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.itemTitle}>{k.name}</Text>
                      <Text style={s.itemSub}>{k.type === 'ROCKET_BODY' ? '로켓 잔해' : '위성'} · 위성 번호 {k.id} · 고도 약 {k.points[0]?.[2] ?? '-'}km</Text>
                    </View>
                  </TouchableOpacity>
                ))}
                {korea.items.length > KOREA_PREVIEW ? (
                  <TouchableOpacity onPress={() => setKoreaAll((v) => !v)}>
                    <Text style={s.more}>{koreaAll ? '접기' : `나머지 ${korea.items.length - KOREA_PREVIEW}개 더 보기`}</Text>
                  </TouchableOpacity>
                ) : null}
                <Pill label={`전체 추적 물체는 약 3만 개 이상 · 여기에는 한국 위성만 표시`} color={colors.textMuted} />
              </Card>
            </>
          ) : null}

          <Text style={s.foot}>궤도 정보(TLE)로 계산한 예측 위치예요. 오래된 궤도 정보일수록 실제와 차이가 날 수 있어요.</Text>
        </>
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  help: { color: colors.textSubtle, fontSize: 12, textAlign: 'center', marginTop: 6 },
  layers: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'center', marginTop: 4 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  timeLabel: { color: colors.textMuted, fontSize: 14, fontWeight: '700' },
  timeValue: { color: colors.text, fontSize: 20, fontWeight: '900' },
  quick: { flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: colors.borderStrong },
  chipOn: { backgroundColor: colors.bgInk, borderColor: colors.bgInk },
  chipText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  chipTextOn: { color: '#fff' },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  dotSm: { width: 9, height: 9, borderRadius: 5 },
  diamond: { width: 11, height: 11, transform: [{ rotate: '45deg' }], borderRadius: 2 },
  note: { color: colors.textMuted, fontSize: 13, lineHeight: 19, marginBottom: 8 },
  bold: { fontWeight: '800', color: colors.text },
  empty: { color: colors.textSubtle, fontSize: 14 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 6, borderRadius: 10 },
  itemOn: { backgroundColor: colors.bgSurface },
  itemTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  itemSub: { color: colors.textMuted, fontSize: 12, fontWeight: '500', marginTop: 2, lineHeight: 17 },
  link: { color: colors.text, fontSize: 13, fontWeight: '800' },
  more: { color: colors.textMuted, fontSize: 14, fontWeight: '700', textAlign: 'center', paddingVertical: 8 },
  foot: { color: colors.textSubtle, fontSize: 12, lineHeight: 17, textAlign: 'center' },
});
