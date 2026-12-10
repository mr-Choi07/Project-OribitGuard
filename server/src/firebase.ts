import fs from 'node:fs';
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { config } from './config.ts';

let app = null;
let hasCredentials = false;

if (config.firebaseServiceAccountPath) {
  const sa = JSON.parse(fs.readFileSync(config.firebaseServiceAccountPath, 'utf8'));
  app = initializeApp({ credential: cert(sa), projectId: config.firebaseProjectId || sa.project_id });
  hasCredentials = true;
} else if (config.firebaseProjectId) {
  // 서비스계정 없이도 projectId만으로 ID 토큰 서명 검증은 가능하다
  app = initializeApp({ projectId: config.firebaseProjectId });
}

export const firebaseAuth = app ? getAuth(app) : null;
export const firestore = app && hasCredentials ? getFirestore(app) : null;
