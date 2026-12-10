// TB_CODE_COMMON / TB_GROUND_STATION 초기값
import type { NewRow, Store } from '../types.ts';

const CODES: [string, string, string][] = [
  ['RISK_LEVEL', 'CRITICAL', '위급'],
  ['RISK_LEVEL', 'HIGH', '고위험'],
  ['RISK_LEVEL', 'MEDIUM', '주의'],
  ['RISK_LEVEL', 'LOW', '낮음'],
  ['RISK_LEVEL', 'SAFE', '안전'],
  ['ROLE', 'USER', '일반 운영자'],
  ['ROLE', 'ADMIN', '관리자'],
  ['SAT_STATUS', 'NORMAL', '정상'],
  ['SAT_STATUS', 'STALE', '갱신필요'],
  ['OBJ_TYPE', 'PAYLOAD', '활동위성'],
  ['OBJ_TYPE', 'DEBRIS', '우주쓰레기'],
  ['OBJ_TYPE', 'ROCKET_BODY', '로켓 잔해'],
  ['SOURCE', 'SOCRATES', 'CelesTrak SOCRATES'],
];

const GROUND_STATIONS: NewRow<'TB_GROUND_STATION'>[] = [
  { GS_NAME: '동의대학교 (부산)', LATITUDE: 35.143889, LONGITUDE: 129.034444 },
];

export async function seedCommonData(store: Store): Promise<void> {
  const existing = await store.find('TB_CODE_COMMON');
  const have = new Set(existing.map((c) => `${c.GROUP_CD}:${c.CODE_VALUE}`));
  const missing = CODES.filter(([g, v]) => !have.has(`${g}:${v}`)).map(([GROUP_CD, CODE_VALUE, CODE_NAME]) => ({
    GROUP_CD,
    CODE_VALUE,
    CODE_NAME,
  }));
  if (missing.length) await store.insertMany('TB_CODE_COMMON', missing);

  if ((await store.find('TB_GROUND_STATION')).length === 0) {
    await store.insertMany('TB_GROUND_STATION', GROUND_STATIONS);
  }
}
