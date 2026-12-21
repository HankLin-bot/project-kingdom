import type { StorageAdapter } from './StorageAdapter';
import type { SQLiteDBConnection } from '@capacitor-community/sqlite';

const DB_NAME = 'project_kingdom';

/**
 * Android 存储：SQLite（@capacitor-community/sqlite）。
 * 插件仅在此文件中出现，并按需动态加载，Web 构建不会执行它。
 * INSERT OR REPLACE 单语句在 SQLite 中是原子的。
 */
export class SQLiteAdapter implements StorageAdapter {
  readonly name = 'sqlite';
  private db: SQLiteDBConnection | null = null;

  async init() {
    const { CapacitorSQLite, SQLiteConnection } = await import('@capacitor-community/sqlite');
    const sqlite = new SQLiteConnection(CapacitorSQLite);
    const exists = (await sqlite.isConnection(DB_NAME, false)).result;
    this.db = exists
      ? await sqlite.retrieveConnection(DB_NAME, false)
      : await sqlite.createConnection(DB_NAME, false, 'no-encryption', 1, false);
    await this.db.open();
    await this.db.execute('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY NOT NULL, v TEXT NOT NULL);');
  }

  private get conn() {
    if (!this.db) throw new Error('SQLiteAdapter 未初始化');
    return this.db;
  }

  async get(key: string) {
    const res = await this.conn.query('SELECT v FROM kv WHERE k = ?;', [key]);
    return (res.values?.[0]?.v as string | undefined) ?? null;
  }
  async set(key: string, value: string) {
    await this.conn.run('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?);', [key, value]);
  }
  async remove(key: string) { await this.conn.run('DELETE FROM kv WHERE k = ?;', [key]); }
  async keys() {
    const res = await this.conn.query('SELECT k FROM kv;');
    return (res.values ?? []).map((r) => String(r.k));
  }
}
