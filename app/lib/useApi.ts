import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

export interface ApiState<T> {
  data: T | null;
  error: string | null;
  loading: boolean; // 최초 로딩
  refreshing: boolean;
  reload: () => Promise<void>;
  setData: (v: T | null) => void;
}

// 화면 포커스마다 재조회 + 당겨서 새로고침. 실패해도 마지막 성공 데이터는 유지한다.
export function useApi<T>(fetcher: () => Promise<T>, deps: unknown[] = []): ApiState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const seq = useRef(0);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fetcher, deps);

  const load = useCallback(
    async (manual: boolean) => {
      const mine = ++seq.current;
      if (manual) setRefreshing(true);
      try {
        const v = await run();
        if (mine !== seq.current) return;
        setData(v);
        setError(null);
      } catch (e) {
        if (mine !== seq.current) return;
        setError(e instanceof Error ? e.message : '불러오지 못했습니다');
      } finally {
        if (mine === seq.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [run],
  );

  useFocusEffect(
    useCallback(() => {
      void load(false);
    }, [load]),
  );

  return { data, error, loading, refreshing, reload: () => load(true), setData };
}
