import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { ActivityIndicator, Platform, View, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { colors } from '@/constants/theme';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { registerPushToken } from '@/lib/push';

function Gate() {
  const { user, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const inLogin = segments[0] === 'login';

  useEffect(() => {
    if (loading) return;
    if (!user && !inLogin) router.replace('/login');
    else if (user && inLogin) router.replace('/(tabs)');
  }, [user, loading, inLogin, router]);

  useEffect(() => {
    if (user) void registerPushToken();
  }, [user]);

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerShadowVisible: false,
        headerTitleStyle: { fontWeight: '800' },
        headerTintColor: colors.text,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="login" options={{ headerShown: false }} />
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="satellite/[id]" options={{ title: '궤도 시각화' }} />
      <Stack.Screen name="event/[id]" options={{ title: '근접 이벤트 리포트' }} />
      <Stack.Screen name="globe" options={{ title: '지구본' }} />
      <Stack.Screen name="mypage" options={{ title: '마이페이지' }} />
    </Stack>
  );
}

// 데스크톱 브라우저(발표 화면)에서는 폰 폭(480)으로 가운데 정렬하고, 화면 높이에 맞춰 키워서 글자가 작게 보이지 않게 한다.
// 실제 폰(네이티브)이나 좁은 창에서는 아무것도 바꾸지 않는다.
function WebShell({ children }: { children: React.ReactNode }) {
  const { width, height } = useWindowDimensions();
  if (Platform.OS !== 'web' || width < 700) return <>{children}</>;
  const zoom = Math.min(1.7, Math.max(1.1, height / 720));
  const colW = 480;
  const style = { width: colW, height: height / zoom, zoom, backgroundColor: colors.bg, overflow: 'hidden' } as unknown as object;
  return (
    <View style={{ flex: 1, backgroundColor: '#E4E4E8', alignItems: 'center' }}>
      <View style={style}>{children}</View>
    </View>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaProvider>
        <AuthProvider>
          <WebShell>
            <Gate />
          </WebShell>
          <StatusBar style="dark" />
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
