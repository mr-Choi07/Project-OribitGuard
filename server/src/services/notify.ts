import { getMessaging } from 'firebase-admin/messaging';
import { firestore } from '../firebase.ts';
import { store } from '../store/index.ts';
import { RISK_LEVELS } from '../lib/risk.ts';
import type { EventRow, NotificationRow, RiskLevel, RiskRow, SatelliteRow } from '../types.ts';

const LEVEL_LABEL: Record<RiskLevel, string> = { CRITICAL: '위급', HIGH: '고위험', MEDIUM: '주의', LOW: '낮음', SAFE: '안전' };

// 설정 행이 없으면 CRITICAL/HIGH/MEDIUM은 기본 ON
export function defaultAlarm(level: RiskLevel): boolean {
  return ['CRITICAL', 'HIGH', 'MEDIUM'].includes(level);
}

export async function alarmEnabled(userId: string, level: RiskLevel): Promise<boolean> {
  const [row] = await store.find('TB_NOTIFICATION_SETTING', [
    ['USER_ID', '==', userId],
    ['RISK_LEVEL_CD', '==', level],
  ]);
  return row ? row.ALARM_YN === 'Y' : defaultAlarm(level);
}

async function sendPush(token: string | null | undefined, title: string, body: string, data: Record<string, string>): Promise<boolean> {
  if (!token || !firestore) return false; // 서비스계정(자격증명)이 있을 때만 FCM 발송
  try {
    await getMessaging().send({ token, notification: { title, body }, data, android: { priority: 'high', notification: { channelId: 'default' } } });
    return true;
  } catch (err) {
    console.warn('[fcm] send failed:', (err as { code?: string; message?: string }).code ?? (err as Error).message);
    return false;
  }
}

// 새 이벤트이거나 위험도 등급이 올라갔을 때만 알림 (동기화마다 중복 발송 방지)
export async function notifyForRisk(
  sat: SatelliteRow,
  event: EventRow,
  risk: RiskRow,
  previousLevel: RiskLevel | null,
): Promise<NotificationRow | null> {
  const level = risk.RISK_LEVEL_CD;
  const worsened = previousLevel === null || RISK_LEVELS.indexOf(level) < RISK_LEVELS.indexOf(previousLevel);
  if (!worsened || !(await alarmEnabled(sat.OWNER_USER_ID, level))) return null;
  if (new Date(event.TCA_DTM).getTime() < Date.now()) return null;

  const already = await store.find('TB_NOTIFICATION', [
    ['USER_ID', '==', sat.OWNER_USER_ID],
    ['RISK_ID', '==', risk.RISK_ID],
  ]);
  if (already.some((n) => n.RISK_LEVEL_CD === level)) return null;

  const user = await store.get('TB_USER', sat.OWNER_USER_ID);
  const title = `[${LEVEL_LABEL[level]}] ${sat.SAT_NAME} 근접 이벤트`;
  const body = `${event.TARGET_OBJ_NAME} · TCA ${event.TCA_DTM.slice(0, 16).replace('T', ' ')} UTC`;
  const pushed = await sendPush(user?.PUSH_TOKEN, title, body, { eventId: String(event.EVENT_ID) });
  return store.insert('TB_NOTIFICATION', {
    USER_ID: sat.OWNER_USER_ID,
    RISK_ID: risk.RISK_ID,
    EVENT_ID: event.EVENT_ID,
    RISK_LEVEL_CD: level,
    TITLE: title,
    BODY: body,
    PUSHED_YN: pushed ? 'Y' : 'N',
    SENT_DTM: new Date().toISOString(),
  });
}
