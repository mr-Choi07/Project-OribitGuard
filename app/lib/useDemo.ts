import { useEffect, useState } from 'react';
import { api } from './api';

let cached: boolean | null = null;
let inflight: Promise<boolean> | null = null;

// 서버가 DEMO_MODE 인지 한 번만 조회해 모든 화면이 공유한다
function load(): Promise<boolean> {
  inflight ??= api
    .get<{ demo?: boolean }>('/health')
    .then((h) => (cached = Boolean(h.demo)))
    .catch(() => (cached = false));
  return inflight;
}

export function useDemo(): boolean {
  const [demo, setDemo] = useState<boolean>(cached ?? false);
  useEffect(() => {
    let alive = true;
    void load().then((v) => alive && setDemo(v));
    return () => {
      alive = false;
    };
  }, []);
  return demo;
}
