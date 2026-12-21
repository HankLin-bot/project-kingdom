import { openDB, type IDBPDatabase } from 'idb';
import type { StorageAdapter } from './StorageAdapter';

const DB_NAME = 'project-kingdom';
const STORE = 'kv';

/** Web / PWA 存储：IndexedDB 键值表。单次 put 在一个事务内完成，具备原子性。 */
export class IndexedDBAdapter implements StorageAdapter {
  readonly name = 'indexeddb';
  private db: IDBPDatabase | null = null;

  async init() {
    this.db = await openDB(DB_NAME, 1, {
      upgrade(db) { if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE); },
    });
    // 请求持久化存储，降低浏览器清理存档的概率
    try { await navigator.storage?.persist?.(); } catch { /* 不支持时忽略 */ }
  }

  private get store() {
    if (!this.db) throw new Error('IndexedDBAdapter 未初始化');
    return this.db;
  }

  async get(key: string) { return ((await this.store.get(STORE, key)) as string | undefined) ?? null; }
  async set(key: string, value: string) { await this.store.put(STORE, value, key); }
  async setMany(entries: Record<string, string>) {
    const tx = this.store.transaction(STORE, 'readwrite');
    await Promise.all([...Object.entries(entries).map(([k, v]) => tx.store.put(v, k)), tx.done]);
  }
  async remove(key: string) { await this.store.delete(STORE, key); }
  async keys() { return (await this.store.getAllKeys(STORE)).map(String); }
}
