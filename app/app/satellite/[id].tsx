import { useLocalSearchParams } from 'expo-router';
import React from 'react';
import { Text } from 'react-native';
import { TrackMap } from '@/components/TrackMap';
import { Card, Empty, ErrorBox, Loading, Pill, Row, Screen } from '@/components/ui';
import { colors } from '@/constants/theme';
import { api } from '@/lib/api';
import { fmtAge } from '@/lib/format';
import type { OrbitResponse } from '@/lib/types';
import { useApi } from '@/lib/useApi';

// OG-F-007: 선택 위성의 궤도 정보를 SGP4로 propagation한 향후 3시간 지상궤적
export default function SatelliteOrbitScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, loading, refreshing, reload } = useApi(() => api.get<OrbitResponse>(`/satellites/${id}/orbit?minutes=180`), [id]);
  const first = data?.points[0];
  const last = data?.points[data.points.length - 1];

  return (
    <Screen title={data?.satellite ?? '궤도 시각화'} subtitle="향후 3시간 지상궤적" refreshing={refreshing} onRefresh={() => void reload()}>
      {loading ? <Loading /> : null}
      {error ? <ErrorBox message={error} onRetry={() => void reload()} /> : null}
      {data?.warning ? <Pill label={data.warning} color={colors.warning} /> : null}
      {data && data.points.length === 0 ? <Empty title="궤적을 계산할 수 없습니다" hint="궤도 정보가 올바르지 않거나 이미 대기권에 재진입했을 수 있습니다" /> : null}
      {data && data.points.length > 0 ? (
        <>
          <Card style={{ padding: 8 }}>
            <TrackMap points={data.points} station={data.station} />
            <Text style={{ color: colors.textSubtle, fontSize: 12, textAlign: 'center', marginTop: 6 }}>
              ● 현재 위치 · ○ 3시간 후 · ▲ 지상국(점선 안에서 교신 가능)
            </Text>
          </Card>
          <Card>
            <Row label="현재 위치" value={first ? `${first.lat.toFixed(2)}°, ${first.lon.toFixed(2)}°` : '-'} />
            <Row label="현재 고도" value={first ? `${first.altKm.toFixed(0)} km` : '-'} />
            <Row label="3시간 후" value={last ? `${last.lat.toFixed(2)}°, ${last.lon.toFixed(2)}°` : '-'} />
            <Row label="궤도 정보 경과" value={fmtAge(data.tleAgeDays)} />
            <Row label="캐시" value={data.cached ? '캐시 사용' : '새로 계산'} />
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
