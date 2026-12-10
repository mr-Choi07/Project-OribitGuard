import { FieldValue, type Firestore, type WriteBatch } from 'firebase-admin/firestore';
import { applyQueryOptions, matches, tableDef, type Row } from './schema.ts';
import { nowIso } from '../lib/time.ts';
import type { Store, TableRows, Where } from '../types.ts';

const COUNTERS = '_COUNTERS';
const IN_CHUNK = 30; // Firestore 'in' 연산자 최대 값 개수
const BATCH_LIMIT = 450;

// 복합 인덱스 없이 동작하도록, 첫 번째 ==/in 조건만 Firestore 쿼리에 쓰고
// 나머지 조건·정렬은 메모리에서 처리한다. (프로토타입 규모 기준)
export function createFirestoreStore(firestore: Firestore): Store {
  async function reserveIds(table: string, count: number): Promise<number[]> {
    const ref = firestore.collection(COUNTERS).doc(table);
    const last = await firestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const cur = snap.exists ? (snap.data() as { value: number }).value : 0;
      tx.set(ref, { value: cur + count });
      return cur;
    });
    return Array.from({ length: count }, (_, i) => last + i + 1);
  }

  function stamp(data: Row, actor: string, isNew: boolean): Row {
    const ts = nowIso();
    return isNew
      ? { ...data, CID: actor, CDTM: ts, MID: actor, MDTM: ts }
      : { ...data, MID: actor, MDTM: ts };
  }

  async function queryRows(table: string, where: Where): Promise<Row[]> {
    const col = firestore.collection(table);
    const pushdown = where.find(([, op]) => op === '==' || op === 'in');
    if (!pushdown) {
      return (await col.get()).docs.map((d) => d.data() as Row);
    }
    const [field, op, value] = pushdown;
    if (op === '==') {
      return (await col.where(field, '==', value).get()).docs.map((d) => d.data() as Row);
    }
    const values = value as unknown[];
    const out: Row[] = [];
    for (let i = 0; i < values.length; i += IN_CHUNK) {
      const snap = await col.where(field, 'in', values.slice(i, i + IN_CHUNK)).get();
      out.push(...snap.docs.map((d) => d.data() as Row));
    }
    return out;
  }

  async function commitInBatches(ops: ((b: WriteBatch) => void)[]): Promise<void> {
    for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
      const batch = firestore.batch();
      for (const op of ops.slice(i, i + BATCH_LIMIT)) op(batch);
      await batch.commit();
    }
  }

  const store: Store = {
    kind: 'firestore',

    async insert(table, data, opts) {
      const [row] = await store.insertMany(table, [data], opts);
      return row!;
    },

    async insertMany(table, rows, { actor = 'SYSTEM' } = {}) {
      if (rows.length === 0) return [];
      const { pk, identity } = tableDef(table);
      const inputs = rows as Row[];
      const ids = identity ? await reserveIds(table, rows.length) : inputs.map((r) => r[pk]);
      const out = inputs.map((r, i) => stamp({ ...r, [pk]: ids[i] }, actor, true));
      await commitInBatches(
        out.map((row) => (batch) => batch.set(firestore.collection(table).doc(String(row[pk])), row)),
      );
      return out as unknown as TableRows[typeof table][];
    },

    async get(table, id) {
      tableDef(table);
      const snap = await firestore.collection(table).doc(String(id)).get();
      return snap.exists ? (snap.data() as unknown as TableRows[typeof table]) : null;
    },

    async update(table, id, patch, { actor = 'SYSTEM' } = {}) {
      const ref = firestore.collection(table).doc(String(id));
      const snap = await ref.get();
      if (!snap.exists) return null;
      const changes = stamp(patch as Row, actor, false);
      // undefined 값은 필드 삭제로 처리
      for (const [k, v] of Object.entries(changes)) {
        if (v === undefined) changes[k] = FieldValue.delete();
      }
      await ref.update(changes);
      return (await ref.get()).data() as unknown as TableRows[typeof table];
    },

    async remove(table, id) {
      await firestore.collection(table).doc(String(id)).delete();
    },

    async find(table, where = [], opts = {}) {
      tableDef(table);
      const rows = (await queryRows(table, where)).filter((r) => matches(r, where));
      return applyQueryOptions(rows, opts) as unknown as TableRows[typeof table][];
    },

    async removeWhere(table, where) {
      const { pk } = tableDef(table);
      const rows = (await store.find(table, where)) as unknown as Row[];
      await commitInBatches(
        rows.map((r) => (batch) => batch.delete(firestore.collection(table).doc(String(r[pk])))),
      );
      return rows.length;
    },
  };
  return store;
}
