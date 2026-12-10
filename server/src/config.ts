import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 실행 위치와 무관하게 server/.env 를 읽는다
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env') });

function bool(v: string | undefined, fallback = false): boolean {
  if (v === undefined || v === '') return fallback;
  return ['1', 'true', 'yes', 'y'].includes(String(v).toLowerCase());
}

export const config = {
  port: Number(process.env.PORT || 4000),
  dataDir: path.resolve(root, process.env.DATA_DIR || 'data'),

  // Firebase: projectId만 있으면 ID 토큰 검증 가능, 서비스계정이 있으면 Firestore 사용
  firebaseProjectId: process.env.FIREBASE_PROJECT_ID || '',
  firebaseServiceAccountPath: process.env.FIREBASE_SERVICE_ACCOUNT_PATH || '',

  // dev 인증: Authorization: Bearer dev:<email> 허용 (Firebase 미설정 시 기본 활성)
  allowDevAuth: bool(process.env.ALLOW_DEV_AUTH, !process.env.FIREBASE_PROJECT_ID),

  // 시연 모드: 외부 API 없이 합성 TLE·근접이벤트로 전체 흐름을 동작시킨다
  demoMode: bool(process.env.DEMO_MODE, false),

  // 쉼표로 구분한 관리자 이메일. 로그인 시 ROLE_CD가 ADMIN으로 부여된다
  adminEmails: (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),

  // AI 채팅: ANTHROPIC_API_KEY 가 있으면 Claude, 없고 UPSTAGE_API_KEY 가 있으면 Solar, 둘 다 없으면 규칙 기반 코치
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
  anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
  upstageApiKey: process.env.UPSTAGE_API_KEY || '',
  upstageModel: process.env.UPSTAGE_MODEL || 'solar-mini',

  // 실데이터 출처: celestrak | spacetrack | auto(Space-Track 계정이 있으면 spacetrack, 없으면 celestrak)
  dataSource: ((): 'celestrak' | 'spacetrack' => {
    const want = (process.env.DATA_SOURCE || 'auto').toLowerCase();
    if (want === 'celestrak' || want === 'spacetrack') return want;
    return process.env.SPACETRACK_USER && process.env.SPACETRACK_PASS ? 'spacetrack' : 'celestrak';
  })(),
  spaceTrackUser: process.env.SPACETRACK_USER || '',
  spaceTrackPass: process.env.SPACETRACK_PASS || '',

  celestrakBase: process.env.CELESTRAK_BASE || 'https://celestrak.org',
  syncIntervalHours: Number(process.env.SYNC_INTERVAL_HOURS || 6),
  syncOnStart: bool(process.env.SYNC_ON_START, true),
};
