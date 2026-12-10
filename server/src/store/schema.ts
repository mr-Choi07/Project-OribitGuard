import type { QueryOptions, TableName, Where } from '../types.ts';

// DB 설계서 5장의 11개 테이블 → Firestore 컬렉션 1:1 매핑
// identity: true 면 PK를 서버가 순번으로 발급한다 (관계형 설계의 IDENTITY 대응)
export const TABLES: Record<TableName, { pk: string; identity: boolean }> = {
  TB_USER: { pk: 'USER_ID', identity: false },
  TB_SATELLITE: { pk: 'SAT_ID', identity: true },
  TB_TLE_HISTORY: { pk: 'TLE_ID', identity: true },
  TB_CONJUNCTION_EVENT: { pk: 'EVENT_ID', identity: true },
  TB_RISK_ASSESSMENT: { pk: 'RISK_ID', identity: true },
  TB_ORBIT_CACHE: { pk: 'CACHE_ID', identity: true },
  TB_GROUND_STATION: { pk: 'GS_ID', identity: true },
  TB_NOTIFICATION: { pk: 'NOTI_ID', identity: true },
  TB_NOTIFICATION_SETTING: { pk: 'SETTING_ID', identity: true },
  TB_AI_CHAT_LOG: { pk: 'CHAT_ID', identity: true },
  TB_CODE_COMMON: { pk: 'CODE_ID', identity: true },
  TB_EVENT_RESPONSE: { pk: 'RESP_ID', identity: true },
};

export const SYSTEM_ACTOR = 'SYSTEM';

export type Row = Record<string, unknown>;

export function tableDef(table: string): { pk: string; identity: boolean } {
  const def = TABLES[table as TableName];
  if (!def) throw new Error(`Unknown table: ${table}`);
  return def;
}

export function matches(row: Row, where: Where = []): boolean {
  return where.every(([field, op, value]) => {
    const v = row[field] as never;
    switch (op) {
      case '==': return v === value;
      case '!=': return v !== value;
      case 'in': return (value as unknown[]).includes(v);
      case '>': return v > (value as never);
      case '>=': return v >= (value as never);
      case '<': return v < (value as never);
      case '<=': return v <= (value as never);
      default: throw new Error(`Unsupported op: ${op as string}`);
    }
  });
}

export function applyQueryOptions<R extends Row>(rows: R[], { orderBy, desc = false, limit }: QueryOptions = {}): R[] {
  let out = rows;
  if (orderBy) {
    out = [...out].sort((a, b) => {
      const x = a[orderBy] as never;
      const y = b[orderBy] as never;
      if (x === y) return 0;
      return (x < y ? -1 : 1) * (desc ? -1 : 1);
    });
  }
  if (limit) out = out.slice(0, limit);
  return out;
}
