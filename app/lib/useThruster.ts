import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

// 위성별 "추력기(자세·궤도를 바꾸는 엔진) 있음/없음" 설정. 이 기기에만 저장한다.
// 기본값은 "있음"이다. 큐브샛처럼 추력기가 없는 위성은 "없음"으로 바꾼다.
const KEY = 'orbitguard.thrusters';

type ThrusterMap = Record<string, boolean>;

async function readAll(): Promise<ThrusterMap> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as ThrusterMap) : {};
  } catch {
    return {};
  }
}

export function useThrusters(): { ready: boolean; has: (satId: number) => boolean; toggle: (satId: number) => void } {
  const [map, setMap] = useState<ThrusterMap>({});
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void readAll().then((m) => {
      setMap(m);
      setReady(true);
    });
  }, []);

  const has = useCallback((satId: number) => map[String(satId)] !== false, [map]);

  const toggle = useCallback((satId: number) => {
    setMap((prev) => {
      const next: ThrusterMap = { ...prev, [String(satId)]: prev[String(satId)] === false };
      AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
      return next;
    });
  }, []);

  return { ready, has, toggle };
}
