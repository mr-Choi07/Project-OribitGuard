import Constants from 'expo-constants';
import { Platform } from 'react-native';

// 실기기에서 localhost는 기기 자신을 가리키므로, Expo 개발 서버 호스트(=PC)로 치환한다
function resolveBaseUrl(): string {
  const env = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';
  if (Platform.OS === 'web') return env;
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  if (host && /localhost|127\.0\.0\.1/.test(env)) return env.replace(/localhost|127\.0\.0\.1/, host);
  return env;
}

export const BASE_URL = resolveBaseUrl();

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let tokenProvider: () => Promise<string | null> = async () => null;
export function setTokenProvider(fn: () => Promise<string | null>): void {
  tokenProvider = fn;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  timeoutMs?: number;
}

export async function request<T>(
  path: string,
  { method = 'GET', body, timeoutMs = 30000 }: RequestOptions = {},
): Promise<T> {
  const token = await tokenProvider();
  let res: Response;
  // React Native 에는 AbortSignal.timeout 이 없어서 직접 타이머로 끊는다
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: abort.signal,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', '서버에 연결할 수 없습니다. 네트워크를 확인해주세요');
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(res.status, err?.code ?? 'ERROR', err?.message ?? `요청 실패 (${res.status})`);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown, timeoutMs?: number) => request<T>(path, { method: 'POST', body, timeoutMs }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};
