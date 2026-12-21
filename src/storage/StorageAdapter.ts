/**
 * 统一存储接口。业务代码只能通过 SaveManager → StorageAdapter 读写，
 * 不得直接调用 IndexedDB 或 SQLite 插件。
 *
 * 防损坏约定（由 SaveManager 实现）：
 *  - 写入 slot 前，先把当前 slot 的内容复制到 `${slot}.backup`
 *  - 写入的是带校验和的完整 JSON 信封；读取时校验失败则回退 backup
 */
export interface StorageAdapter {
  readonly name: string;
  init(): Promise<void>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  /** 原子写入多个键：要么全部成功，要么全部不生效 */
  setMany(entries: Record<string, string>): Promise<void>;
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

/** 内存实现：单元测试和存储初始化失败时的兜底 */
export class MemoryStorageAdapter implements StorageAdapter {
  readonly name = 'memory';
  private data = new Map<string, string>();
  async init() {}
  async get(key: string) { return this.data.has(key) ? this.data.get(key)! : null; }
  async set(key: string, value: string) { this.data.set(key, value); }
  async setMany(entries: Record<string, string>) { for (const [k, v] of Object.entries(entries)) this.data.set(k, v); }
  async remove(key: string) { this.data.delete(key); }
  async keys() { return [...this.data.keys()]; }
}
