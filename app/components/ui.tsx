import React from 'react';
import {
  ActivityIndicator,
  Animated,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, riskColors, riskLabels } from '@/constants/theme';
import type { RiskLevel } from '@/lib/types';
import { useDemo } from '@/lib/useDemo';

interface ScreenProps {
  title?: string;
  subtitle?: string;
  right?: React.ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  scroll?: boolean;
  children: React.ReactNode;
}

// 모든 화면의 공통 레이아웃: 큰 타이틀 + 넉넉한 여백 + 당겨서 새로고침
export function Screen({ title, subtitle, right, refreshing = false, onRefresh, scroll = true, children }: ScreenProps) {
  const demo = useDemo();
  const header = title ? (
    <View style={s.header}>
      <View style={{ flex: 1 }}>
        <View style={s.titleRow}>
          <Text style={s.title}>{title}</Text>
          {demo ? <Text style={s.demo}>DEMO</Text> : null}
        </View>
        {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  ) : null;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      {header}
      {scroll ? (
        <ScrollView
          contentContainerStyle={s.content}
          showsVerticalScrollIndicator={false}
          refreshControl={
            onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.text} /> : undefined
          }
        >
          {children}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <Text style={s.section}>{children}</Text>;
}

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'ghost' | 'danger';
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Button({ label, onPress, variant = 'primary', loading = false, disabled = false, style }: ButtonProps) {
  const bg = variant === 'primary' ? colors.primary : variant === 'danger' ? colors.danger : 'transparent';
  const inactive = disabled || loading;
  const ink = variant === 'ghost' ? colors.text : '#fff';
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={inactive}
      activeOpacity={0.8}
      style={[
        s.btn,
        { backgroundColor: bg, borderColor: variant === 'ghost' ? colors.borderStrong : bg, opacity: inactive ? 0.4 : 1 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={ink} /> : <Text style={[s.btnText, { color: ink }]}>{label}</Text>}
    </TouchableOpacity>
  );
}

export function RiskBadge({ level, size = 'md' }: { level: RiskLevel; size?: 'sm' | 'md' }) {
  const c = riskColors[level];
  return (
    <View style={[s.badge, { backgroundColor: `${c}14`, borderColor: `${c}40` }, size === 'sm' && s.badgeSm]}>
      <View style={[s.dot, { backgroundColor: c }]} />
      <Text style={[s.badgeText, { color: c }, size === 'sm' && { fontSize: 12 }]}>{riskLabels[level]}</Text>
    </View>
  );
}

export function Pill({ label, color = colors.textMuted }: { label: string; color?: string }) {
  return (
    <View style={[s.badge, { backgroundColor: `${color}14`, borderColor: `${color}40` }, s.badgeSm]}>
      <Text style={[s.badgeText, { color, fontSize: 12 }]}>{label}</Text>
    </View>
  );
}

export function Loading() {
  return (
    <View style={s.center}>
      <ActivityIndicator color={colors.text} />
    </View>
  );
}

// 모양을 미리 보여 주는 자리표시자 (OG-F-010: 연산이 늦을 때)
export function Skeleton({ height, lines = 0 }: { height: number; lines?: number }) {
  const opacity = React.useRef(new Animated.Value(0.45)).current;
  React.useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 650, useNativeDriver: false }),
        Animated.timing(opacity, { toValue: 0.45, duration: 650, useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return (
    <Animated.View accessibilityLabel="불러오는 중" style={{ opacity, gap: 8 }}>
      <View style={{ height, borderRadius: 14, backgroundColor: colors.bgSurface }} />
      {Array.from({ length: lines }, (_, i) => (
        <View key={i} style={{ height: 12, borderRadius: 6, backgroundColor: colors.bgSurface, width: i === lines - 1 ? '60%' : '100%' }} />
      ))}
    </Animated.View>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={s.error}>
      <Text style={s.errorText}>{message}</Text>
      {onRetry ? <Button label="다시 시도" variant="ghost" onPress={onRetry} style={{ marginTop: 10 }} /> : null}
    </View>
  );
}

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <View style={s.empty}>
      <Text style={s.emptyTitle}>{title}</Text>
      {hint ? <Text style={s.emptyHint}>{hint}</Text> : null}
      {action ? <View style={{ marginTop: 18, alignSelf: 'stretch', gap: 10 }}>{action}</View> : null}
    </View>
  );
}

export function Row({ label, value, valueColor }: { label: string; value: string; valueColor?: string }) {
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={[s.rowValue, valueColor ? { color: valueColor } : null]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { color: colors.text, fontSize: 30, fontWeight: '800', letterSpacing: -0.8 },
  demo: {
    color: colors.onPrimary,
    backgroundColor: colors.text,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    overflow: 'hidden',
  },
  subtitle: { color: colors.textMuted, fontSize: 14, marginTop: 4 },
  content: { paddingHorizontal: 20, paddingBottom: 48, gap: 14 },
  card: {
    backgroundColor: colors.bgCard,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
  },
  section: { color: colors.text, fontSize: 17, fontWeight: '800', letterSpacing: -0.3, marginTop: 14 },
  btn: { height: 52, borderRadius: radius.button, alignItems: 'center', justifyContent: 'center', borderWidth: 1, paddingHorizontal: 18 },
  btnText: { fontSize: 15, fontWeight: '700' },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.chip,
    borderWidth: 1,
  },
  badgeSm: { paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { fontSize: 13, fontWeight: '800' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  center: { paddingVertical: 48, alignItems: 'center' },
  error: { backgroundColor: '#FEF2F2', borderColor: '#FECACA', borderWidth: 1, borderRadius: 16, padding: 14 },
  errorText: { color: colors.danger, fontSize: 14, lineHeight: 21 },
  empty: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 8 },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  emptyHint: { color: colors.textMuted, fontSize: 14, marginTop: 8, textAlign: 'center', lineHeight: 20 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 7 },
  rowLabel: { color: colors.textMuted, fontSize: 14 },
  rowValue: { color: colors.text, fontSize: 14, fontWeight: '600', flexShrink: 1, textAlign: 'right', marginLeft: 12 },
});
