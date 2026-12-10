// Space-Track 연결 점검: npm run check:spacetrack [-- 25544 43013 ...]
// 계정은 server/.env 의 SPACETRACK_USER / SPACETRACK_PASS 에서 읽고, 출력에는 절대 찍지 않는다.
// 호출은 앱과 같은 예산·캐시를 거치므로 연달아 다시 실행해도 한도를 넘지 않는다 (결과가 캐시되어 있으면 네트워크에 나가지 않음).
import { config } from '../config.ts';
import { spaceTrackStatus, stFetchCdms, stFetchGp, SpaceTrackError } from '../services/spacetrack.ts';

const ids = process.argv.slice(2).filter((a) => /^\d+$/.test(a));
const targets = ids.length ? ids : ['25544'];
const ok = (m: string): void => console.log(`  ✅ ${m}`);
const bad = (m: string): void => console.log(`  ❌ ${m}`);
const info = (m: string): void => console.log(`     ${m}`);

console.log('\n[1] 설정');
info(`DATA_SOURCE 결정값: ${config.dataSource}  (DEMO_MODE=${config.demoMode})`);
info(`SPACETRACK_USER 설정: ${config.spaceTrackUser ? '예' : '아니오'} / SPACETRACK_PASS 설정: ${config.spaceTrackPass ? '예' : '아니오'}`);
if (!config.spaceTrackUser || !config.spaceTrackPass) {
  bad('server/.env 에 SPACETRACK_USER, SPACETRACK_PASS 를 넣고 다시 실행하세요');
  process.exit(1);
}

try {
  console.log(`\n[2] 로그인 + TLE(GP) 조회: NORAD ${targets.join(', ')}`);
  const gp = await stFetchGp(targets);
  ok('로그인 성공 (세션 쿠키 수신)');
  for (const id of targets) {
    const g = gp.get(id);
    if (!g) {
      bad(`${id}: TLE 없음 (대기권 재진입했거나 TLE가 10일 이상 오래됨, 또는 존재하지 않는 ID)`);
      continue;
    }
    ok(`${id} ${g.name ?? ''} · 유형 ${g.objType} · TLE ${g.line1.slice(18, 32).trim()}`);
  }

  console.log('\n[3] 공개 CDM(충돌 경보) 조회 — 앞으로 14일');
  const r = await stFetchCdms(targets);
  info(`CDM ${r.total}건 (중복 제거 후) · MIN_RNG 단위 판별: ${r.unit} · 상대속도 계산 가능 ${r.withRelSpeed}건 · 캐시 사용 ${r.stale ? '예(오래됨)' : '아니오'}`);
  if (r.total === 0) {
    info('공개 CDM에는 일부 위성만 올라옵니다. 0건이어도 정상일 수 있어요 (아래 [4] 참고).');
  } else {
    ok(`이벤트 ${r.rows.length}건을 앱 형식으로 변환`);
    for (const row of r.rows.slice(0, 3)) {
      info(`${row.name1} ↔ ${row.name2} · TCA ${row.tca} · 거리 ${row.rangeKm.toFixed(3)}km · 상대속도 ${row.relSpeedKmS < 0 ? '미상' : row.relSpeedKmS + 'km/s'} · PC ${row.maxProb}`);
    }
    const unknown = r.rows.filter((x) => x.relSpeedKmS < 0).length;
    if (unknown) info(`상대속도 미상 ${unknown}건 → 위험도 엔진이 Fail-safe(등급 한 단계 상향)로 처리합니다`);
  }

  console.log('\n[4] 호출 현황');
  const st = spaceTrackStatus();
  info(`최근 1시간 호출 ${st.usedLastHour}회 (앱 한도 200회, 공식 한도 300회) · 쿨다운 ${st.cooldownUntil ?? '없음'}`);
  info('GP(TLE)는 1시간, CDM은 8시간 동안 디스크 캐시를 재사용합니다 (server/data/spacetrack-cache.json).');
  console.log('\n완료. 이 출력(계정 정보는 포함되지 않음)을 그대로 붙여 주시면 확인할게요.\n');
} catch (e) {
  if (e instanceof SpaceTrackError) {
    bad(`${e.code}: ${e.message}`);
    if (e.code === 'AUTH') info('계정 승인 대기 중이거나 아이디/비밀번호가 틀렸을 수 있어요. 웹사이트(space-track.org)에서 직접 로그인되는지 확인하세요.');
  } else {
    bad(`예상치 못한 오류: ${(e as Error).message}`);
  }
  process.exit(1);
}
