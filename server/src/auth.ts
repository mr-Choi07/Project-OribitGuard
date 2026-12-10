import type { NextFunction, Request, Response } from 'express';
import type { UserRow } from './types.ts';
import { config } from './config.ts';
import { firebaseAuth } from './firebase.ts';
import { store } from './store/index.ts';
import { HttpError } from './services/satellites.ts';

interface Identity {
  uid: string;
  email: string;
  name: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user: { uid: string; email: string };
      userRow: UserRow;
    }
  }
}

async function verify(token: string): Promise<Identity | null> {
  if (token.startsWith('dev:')) {
    if (!config.allowDevAuth) return null;
    const email = token.slice(4).trim();
    if (!email) return null;
    return { uid: `dev-${email.replace(/[^a-z0-9]/gi, '_').slice(0, 40)}`, email, name: email.split('@')[0] };
  }
  if (!firebaseAuth) return null;
  try {
    const d = await firebaseAuth.verifyIdToken(token);
    return { uid: d.uid, email: d.email ?? '', name: d.name ?? d.email?.split('@')[0] ?? '' };
  } catch {
    return null;
  }
}

function roleFor(email: string): 'ADMIN' | 'USER' {
  return config.adminEmails.includes(email.toLowerCase()) ? 'ADMIN' : 'USER';
}

async function ensureUser(identity: Identity): Promise<UserRow> {
  const existing = await store.get('TB_USER', identity.uid);
  if (existing) {
    const role = roleFor(identity.email);
    if (existing.ROLE_CD === role) return existing;
    return (await store.update('TB_USER', identity.uid, { ROLE_CD: role })) ?? existing;
  }
  return store.insert(
    'TB_USER',
    { USER_ID: identity.uid, USER_NAME: identity.name || '운영자', EMAIL: identity.email, ROLE_CD: roleFor(identity.email), PUSH_TOKEN: null },
    { actor: identity.uid },
  );
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const identity = token ? await verify(token) : null;
    if (!identity) {
      throw new HttpError(401, '인증이 필요합니다', 'UNAUTHORIZED');
    }
    req.user = { uid: identity.uid, email: identity.email };
    req.userRow = await ensureUser(identity);
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (req.userRow.ROLE_CD !== 'ADMIN') {
    next(new HttpError(403, '관리자 권한이 필요합니다', 'FORBIDDEN'));
    return;
  }
  next();
}
