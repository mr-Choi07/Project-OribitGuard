// 한국 위성(SATCAT 국가코드 SKOR)의 궤도 정보를 Space-Track 에서 한 번 받아 저장한다.
// 실행: npm run snapshot:korea   (server/.env 의 SPACETRACK_USER / SPACETRACK_PASS 필요)
// 결과: src/data/korea-sats.json  → 지구본의 "한국 위성" 레이어가 이 파일을 쓴다 (발표 환경에서 네트워크 없이도 동작).
// 호출은 앱과 같은 예산·캐시를 거친다 (요청 수 3~4회).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.ts';
import { stFetchGp, stFetchSatcatByCountry } from '../services/spacetrack.ts';

if (!config.spaceTrackUser || !config.spaceTrackPass) {
  console.log('server/.env 에 SPACETRACK_USER, SPACETRACK_PASS 를 넣고 다시 실행하세요');
  process.exit(1);
}

const list = await stFetchSatcatByCountry('SKOR');
console.log(`SATCAT: 궤도에 남은 한국 물체 ${list.length}개`);
const gp = await stFetchGp(list.map((x) => x.noradId), { maxAgeDays: null });
console.log(`TLE 수신: ${gp.size}개`);

const items = list
  .map((x) => {
    const g = gp.get(x.noradId);
    if (!g) return null;
    // 제1행 18~32자리가 에폭(연도 2자리 + 연중 일수)
    const yy = Number(g.line1.slice(18, 20));
    const day = Number(g.line1.slice(20, 32));
    const year = yy < 57 ? 2000 + yy : 1900 + yy;
    const epoch = new Date(Date.UTC(year, 0, 1) + (day - 1) * 86_400_000).toISOString();
    return { noradId: x.noradId, name: x.name, objType: x.objType, line1: g.line1, line2: g.line2, epoch };
  })
  .filter((x): x is NonNullable<typeof x> => x !== null);

const out = { source: 'Space-Track (SATCAT COUNTRY=SKOR, GP)', fetchedAt: new Date().toISOString(), count: items.length, items };
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'korea-sats.json');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(out, null, 1));
const byType = items.reduce<Record<string, number>>((a, x) => ((a[x.objType] = (a[x.objType] ?? 0) + 1), a), {});
console.log(`저장: ${file}`);
console.log(`총 ${items.length}개 ·`, byType);
console.log(`가장 오래된 TLE 에폭: ${items.map((x) => x.epoch).sort()[0]}`);
