import React, { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { EventCard } from '@/components/EventCard';
import { Card, Empty, ErrorBox, Loading, Screen, SectionTitle } from '@/components/ui';
import { RISK_ORDER, colors, riskColors, riskLabels } from '@/constants/theme';
import { api } from '@/lib/api';
import type { ConjunctionEvent, NotificationSetting, RiskLevel } from '@/lib/types';
import { useApi } from '@/lib/useApi';

// OG-F-012 타임라인 + OG-F-013 위험도별 알림 설정
export default function AlertsScreen() {
  const timeline = useApi(() => api.get<{ events: ConjunctionEvent[] }>('/notifications/timeline'));
  const settings = useApi(() => api.get<NotificationSetting[]>('/notification-settings'));
  const [local, setLocal] = useState<Record<string, boolean>>({});
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (settings.data) setLocal(Object.fromEntries(settings.data.map((x) => [x.RISK_LEVEL_CD, x.ALARM_YN === 'Y'])));
  }, [settings.data]);

  // 토글 즉시 저장. 실패하면 되돌린다
  const toggle = async (level: RiskLevel, on: boolean): Promise<void> => {
    setSaveError(null);
    setLocal((p) => ({ ...p, [level]: on }));
    try {
      await api.put(`/notification-settings/${level}`, { alarm: on });
    } catch (e) {
      setLocal((p) => ({ ...p, [level]: !on }));
      setSaveError((e as Error).message);
    }
  };

  const reloadAll = async (): Promise<void> => {
    await Promise.all([timeline.reload(), settings.reload()]);
  };

  return (
    <Screen
      title="알림 · 일정"
      subtitle="다가오는 근접 이벤트"
      refreshing={timeline.refreshing || settings.refreshing}
      onRefresh={() => void reloadAll()}
    >
      <SectionTitle>알림 설정</SectionTitle>
      <Card style={{ paddingVertical: 6 }}>
        {RISK_ORDER.map((level) => (
          <View key={level} style={s.row}>
            <View style={[s.dot, { backgroundColor: riskColors[level] }]} />
            <Text style={s.label}>{riskLabels[level]}</Text>
            <Switch
              value={local[level] ?? false}
              onValueChange={(v) => void toggle(level, v)}
              trackColor={{ true: colors.primary, false: colors.bgSurface }}
            />
          </View>
        ))}
      </Card>
      {saveError ? <ErrorBox message={saveError} /> : null}

      <SectionTitle>임박 이벤트 타임라인</SectionTitle>
      {timeline.loading ? <Loading /> : null}
      {timeline.error ? <ErrorBox message={timeline.error} onRetry={() => void timeline.reload()} /> : null}
      {timeline.data && timeline.data.events.length === 0 ? (
        <Empty title="예정된 이벤트가 없습니다" hint="새 근접 이벤트가 감지되면 이곳에 시간순으로 표시됩니다" />
      ) : null}
      <View style={{ gap: 10 }}>
        {timeline.data?.events.map((e) => <EventCard key={e.EVENT_ID} event={e} compact />)}
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, gap: 12 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  label: { color: colors.text, fontSize: 15, flex: 1 },
});
