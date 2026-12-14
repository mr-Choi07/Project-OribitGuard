import { Tabs } from 'expo-router';
import { Bell, Bot, Home, Satellite, ShieldAlert } from 'lucide-react-native';
import React from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@/constants/theme';

// 홈 | 위성 | 충돌분석 | 알림 | AI
export default function TabLayout() {
  // 안드로이드 제스처 바·아이폰 홈 표시줄이 탭 글자를 가리지 않게 그 높이만큼 늘린다
  const { bottom } = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textSubtle,
        tabBarStyle: { backgroundColor: colors.bg, borderTopColor: colors.border, height: 62 + bottom, paddingTop: 6, paddingBottom: bottom },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: '홈', tabBarIcon: ({ color }) => <Home size={22} color={color} /> }} />
      <Tabs.Screen name="satellites" options={{ title: '위성', tabBarIcon: ({ color }) => <Satellite size={22} color={color} /> }} />
      <Tabs.Screen name="conjunctions" options={{ title: '충돌분석', tabBarIcon: ({ color }) => <ShieldAlert size={22} color={color} /> }} />
      <Tabs.Screen name="alerts" options={{ title: '알림', tabBarIcon: ({ color }) => <Bell size={22} color={color} /> }} />
      <Tabs.Screen name="ai" options={{ title: 'AI', tabBarIcon: ({ color }) => <Bot size={22} color={color} /> }} />
    </Tabs>
  );
}
