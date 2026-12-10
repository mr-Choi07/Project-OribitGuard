import fs from 'node:fs';
import path from 'node:path';
import { TABLES, applyQueryOptions, matches, tableDef, type Row } from './schema.ts';
import { nowIso } from '../lib/time.ts';
import type { Store, TableName, TableRows } from '../types.ts';

interface Db {
  counters: Record<string, number>;
  tables: Record<string, Record<string, Row>>;
}

// Firebase 서비스계정이 없을 때 쓰는 로컬 JSON 저장소 (개발/시연용)
export function createFileStore(dataDir: string): Store {
  const file = path.join(dataDir, 'db.json');
  fs.mkdirSync(dataDir, { recursive: true });

  let db: Db = { counters: {}, tables: {} };
  if (fs.existsSync(file)) {
    db = JSON.parse(fs.readFileSync(file, 'utf8')) as Db;
  }
  for (const t of Object.keys(TABLES)) db.tables[t] ??= {};

  let timer: NodeJS.Timeout | null = null;
  function flush(): void {
    timer = null;
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, file);
  }
  function persist(): void {
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, 200);
  }
  process.on('exit', () => {
    if (timer) flush();
  });

  function nextId(table: string): number {
    db.counters[table] = (db.counters[table] ?? 0) + 1;
    return db.counters[table];
  }

  function stamp(data: Row, actor: string, isNew: boolean): Row {
    const ts = nowIso();
    return isNew
      ? { ...data, CID: actor, CDTM: ts, MID: actor, MDTM: ts }
      : { ...data, MID: actor, MDTM: ts };
  }

  const tbl = (table: string): Record<string, Row> => db.tables[table]!;

  const store: Store = {
    kind: 'file',

    async insert(table, data, { actor = 'SYSTEM' } = {}) {
      const { pk, identity } = tableDef(table);
      const input = data as Row;
      const id = identity ? nextId(table) : input[pk];
      if (id === undefined || id === null) throw new Error(`${table}.${pk} required`);
      const row = stamp({ ...input, [pk]: id }, actor, true);
      tbl(table)[String(id)] = row;
      persist();
      return row as unknown as TableRows[typeof table];
    },

    async insertMany(table, rows, opts) {
      const out = [];
      for (const r of rows) out.push(await store.insert(table, r, opts));
      return out;
    },

    async get(table, id) {
      tableDef(table);
      return (tbl(table)[String(id)] as unknown as TableRows[typeof table]) ?? null;
    },

    async update(table, id, patch, { actor = 'SYSTEM' } = {}) {
      const cur = tbl(table)[String(id)];
      if (!cur) return null;
      const row = stamp({ ...cur, ...(patch as Row) }, actor, false);
      tbl(table)[String(id)] = row;
      persist();
      return row as unknown as TableRows[typeof table];
    },

    async remove(table, id) {
      delete tbl(table)[String(id)];
      persist();
    },

    async find(table, where = [], opts = {}) {
      tableDef(table);
      const rows = Object.values(tbl(table)).filter((r) => matches(r, where));
      return applyQueryOptions(rows, opts) as unknown as TableRows[typeof table][];
    },

    async removeWhere(table: TableName, where) {
      const { pk } = tableDef(table);
      const rows = await store.find(table, where);
      for (const r of rows) delete tbl(table)[String((r as unknown as Row)[pk])];
      if (rows.length) persist();
      return rows.length;
    },
  };
  return store;
}
