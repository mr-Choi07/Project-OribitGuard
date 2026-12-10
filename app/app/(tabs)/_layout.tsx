import { Tabs } from 'expo-router';
import { Bell, Bot, Home, Satellite, ShieldAlert } from 'lucide-react-native';
import React from 'react';
import { colors } from '@/constants/theme';

// 홈 | 위성 | 충돌분석 | 알림 | AI
export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textSubtle,
        tabBarStyle: { backgroundColor: colors.bg, borderTopColor: colors.border, height: 62, paddingTop: 6 },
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
