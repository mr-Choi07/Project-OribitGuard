import { config } from '../config.ts';
import { firestore } from '../firebase.ts';
import { createFileStore } from './fileStore.ts';
import { createFirestoreStore } from './firestoreStore.ts';
import type { Store } from '../types.ts';
import { seedCommonData } from './seed.ts';

export const store: Store = firestore ? createFirestoreStore(firestore) : createFileStore(config.dataDir);

export async function initStore(): Promise<Store['kind']> {
  await seedCommonData(store);
  return store.kind;
}
