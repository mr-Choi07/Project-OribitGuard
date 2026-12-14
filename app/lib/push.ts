import { Platform } from 'react-native';
import { api } from './api';

// OG-F-013: FCM 디바이스 토큰을 서버에 등록한다.
// Expo Go / 웹 / 권한 거부 환경에서는 조용히 건너뛴다 (알림 이력은 앱 내 타임라인에서 확인 가능).
export async function registerPushToken(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const Device = await import('expo-device');
    if (!Device.isDevice) return;
    const Notifications = await import('expo-notifications');
    // 앱을 보고 있는 동안에도 알림을 띄운다
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    });
    // 안드로이드 13+ 는 채널이 있어야 권한 요청 창이 뜬다
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', { name: '근접 이벤트 경보', importance: Notifications.AndroidImportance.MAX });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return;
    const token = await Notifications.getDevicePushTokenAsync();
    if (typeof token.data === 'string') await api.patch('/me', { pushToken: token.data });
  } catch {
    /* 푸시는 부가 기능 — 실패해도 앱 사용에는 영향 없음 */
  }
}
