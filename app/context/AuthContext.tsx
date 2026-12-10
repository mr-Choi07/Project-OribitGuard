import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, setTokenProvider } from '@/lib/api';
import { auth, firebaseConfigured } from '@/lib/firebase';

export interface SessionUser {
  uid: string;
  email: string;
  name: string;
}

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  devMode: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string, name: string) => Promise<void>;
  logout: () => Promise<void>;
  updateName: (name: string) => Promise<void>;
  deleteAccount: (password?: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const DEV_KEY = 'orbitguard.devUser';
const MAX_FAILS = 5;
const LOCK_MS = 30_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateCredentials(email: string, password: string): string | null {
  if (!EMAIL_RE.test(email.trim())) return '이메일 형식이 올바르지 않습니다';
  if (password.length < 6) return '비밀번호는 6자 이상이어야 합니다';
  return null;
}

const FIREBASE_MESSAGES: Record<string, string> = {
  'auth/invalid-credential': '이메일 또는 비밀번호가 올바르지 않습니다',
  'auth/wrong-password': '이메일 또는 비밀번호가 올바르지 않습니다',
  'auth/user-not-found': '이메일 또는 비밀번호가 올바르지 않습니다',
  'auth/email-already-in-use': '이미 가입된 이메일입니다',
  'auth/weak-password': '비밀번호가 너무 약합니다',
  'auth/network-request-failed': '네트워크 연결을 확인해주세요',
  'auth/too-many-requests': '요청이 너무 많습니다. 잠시 후 다시 시도해주세요',
};

function toMessage(err: unknown): string {
  const code = (err as { code?: string }).code;
  return (code && FIREBASE_MESSAGES[code]) || (err as Error).message || '알 수 없는 오류가 발생했습니다';
}

function devUser(email: string, name?: string): SessionUser {
  const trimmed = email.trim();
  return { uid: `dev-${trimmed}`, email: trimmed, name: name || trimmed.split('@')[0] || '운영자' };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const fails = useRef({ count: 0, lockedUntil: 0 });
  const devMode = !firebaseConfigured;
  const userRef = useRef<SessionUser | null>(null);
  userRef.current = user;

  useEffect(() => {
    setTokenProvider(async () => {
      const u = userRef.current;
      if (!u) return null;
      if (!auth) return `dev:${u.email}`;
      return auth.currentUser ? auth.currentUser.getIdToken() : null;
    });
  }, []);

  useEffect(() => {
    if (!auth) {
      AsyncStorage.getItem(DEV_KEY)
        .then((raw) => {
          if (raw) setUser(JSON.parse(raw) as SessionUser);
        })
        .catch(() => undefined)
        .finally(() => setLoading(false));
      return;
    }
    return onAuthStateChanged(auth, (fb) => {
      setUser(
        fb ? { uid: fb.uid, email: fb.email ?? '', name: fb.displayName ?? fb.email?.split('@')[0] ?? '' } : null,
      );
      setLoading(false);
    });
  }, []);

  // 인증 실패 5회 시 30초 잠금 (OG-F-001)
  const guard = useCallback(async (fn: () => Promise<void>) => {
    const f = fails.current;
    if (Date.now() < f.lockedUntil) {
      throw new Error(
        `로그인 시도가 5회 실패했습니다. ${Math.ceil((f.lockedUntil - Date.now()) / 1000)}초 후 다시 시도해주세요`,
      );
    }
    try {
      await fn();
      fails.current = { count: 0, lockedUntil: 0 };
    } catch (err) {
      f.count += 1;
      if (f.count >= MAX_FAILS) {
        f.lockedUntil = Date.now() + LOCK_MS;
        f.count = 0;
      }
      throw new Error(toMessage(err));
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      devMode,
      login: (email, password) =>
        guard(async () => {
          const msg = validateCredentials(email, password);
          if (msg) throw new Error(msg);
          if (!auth) {
            const u = devUser(email);
            await AsyncStorage.setItem(DEV_KEY, JSON.stringify(u));
            setUser(u);
            return;
          }
          await signInWithEmailAndPassword(auth, email.trim(), password);
        }),
      signup: (email, password, name) =>
        guard(async () => {
          const msg = validateCredentials(email, password);
          if (msg) throw new Error(msg);
          if (!auth) {
            const u = devUser(email, name);
            await AsyncStorage.setItem(DEV_KEY, JSON.stringify(u));
            setUser(u);
            return;
          }
          const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
          if (name) await updateProfile(cred.user, { displayName: name });
          setUser({
            uid: cred.user.uid,
            email: cred.user.email ?? '',
            name: name || cred.user.email?.split('@')[0] || '',
          });
        }),
      logout: async () => {
        if (auth) await signOut(auth);
        else await AsyncStorage.removeItem(DEV_KEY);
        setUser(null);
      },
      updateName: async (name) => {
        await api.patch('/me', { name });
        if (auth?.currentUser) await updateProfile(auth.currentUser, { displayName: name });
        const next = userRef.current && { ...userRef.current, name };
        if (next) {
          setUser(next);
          if (!auth) await AsyncStorage.setItem(DEV_KEY, JSON.stringify(next));
        }
      },
      deleteAccount: async (password) => {
        // 재인증 → 서버 데이터(위성·이벤트·설정) 삭제 → 계정 삭제
        if (auth?.currentUser?.email && password) {
          await reauthenticateWithCredential(
            auth.currentUser,
            EmailAuthProvider.credential(auth.currentUser.email, password),
          );
        }
        await api.del('/me');
        if (auth?.currentUser) await deleteUser(auth.currentUser);
        else await AsyncStorage.removeItem(DEV_KEY);
        setUser(null);
      },
    }),
    [user, loading, devMode, guard],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
