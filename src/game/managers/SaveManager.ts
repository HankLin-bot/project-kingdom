import type { StorageAdapter } from '@/storage/StorageAdapter';
import { CorruptSaveError, decodeSave, encodeSave } from '@/storage/SaveMigration';
import type { GameState } from '@/game/config/GameState';
import type { EventBus, GameEvents } from '@/game/utils/EventBus';

export const MAIN_SLOT = 'save.main';
const BACKUP_SUFFIX = '.backup';

export type LoadResult =
  | { status: 'none' }
  | { status: 'ok'; state: GameState }
  | { status: 'recovered'; state: GameState; error: string }
  | { status: 'corrupt'; error: string };

/**
 * 存档读写。每次保存在同一个事务中写入：备份 = 上一次可用的存档，主档 = 新存档。
 * 写入中断时事务整体回滚，因此任何时候都至少保留一份可用存档。
 */
export class SaveManager {
  private writing: Promise<void> = Promise.resolve();
  /** 每个存档位最近一次确认可用的存档文本（作为下次保存的备份） */
  private lastGood = new Map<string, string>();

  constructor(private storage: StorageAdapter, private bus?: EventBus<GameEvents>) {}

  async load(slot = MAIN_SLOT): Promise<LoadResult> {
    const main = await this.storage.get(slot);
    if (main == null) {
      const bak = await this.storage.get(slot + BACKUP_SUFFIX);
      if (bak == null) return { status: 'none' };
      return this.tryBackup(slot, '主存档丢失');
    }
    try {
      const state = decodeSave(main);
      this.lastGood.set(slot, main);
      return { status: 'ok', state };
    } catch (e) {
      return this.tryBackup(slot, (e as Error).message);
    }
  }

  private async tryBackup(slot: string, reason: string): Promise<LoadResult> {
    const bak = await this.storage.get(slot + BACKUP_SUFFIX);
    if (bak == null) return { status: 'corrupt', error: reason };
    try {
      const state = decodeSave(bak);
      this.lastGood.set(slot, bak);
      return { status: 'recovered', state, error: reason };
    } catch (e) {
      return { status: 'corrupt', error: `${reason}；备份也不可用: ${(e as Error).message}` };
    }
  }

  /** 串行化保存，避免并发写入互相覆盖 */
  save(state: GameState, slot = MAIN_SLOT): Promise<void> {
    const job = this.writing.then(() => this.doSave(state, slot));
    this.writing = job.catch(() => undefined);
    return job;
  }

  private async doSave(state: GameState, slot: string) {
    try {
      const now = Date.now();
      state.last_save_time = now;
      const text = encodeSave(state, now);
      decodeSave(text); // 写前自检
      let prev = this.lastGood.get(slot);
      if (prev === undefined) {
        const current = await this.storage.get(slot);
        if (current != null) { try { decodeSave(current); prev = current; } catch { /* 当前主档已坏，不覆盖旧备份 */ } }
      }
      if (prev !== undefined) await this.storage.setMany({ [slot + BACKUP_SUFFIX]: prev, [slot]: text });
      else await this.storage.set(slot, text);
      this.lastGood.set(slot, text);
      this.bus?.emit('save.completed', { at: now });
    } catch (e) {
      this.bus?.emit('save.failed', { error: (e as Error).message });
      throw e;
    }
  }

  /** 导出为统一 JSON 文本（Android / Web 互通） */
  exportSave(state: GameState): string { return encodeSave(state); }

  /** 导入 JSON 文本；校验通过才覆盖当前存档 */
  async importSave(text: string, slot = MAIN_SLOT): Promise<GameState> {
    const state = decodeSave(text); // 失败时抛 CorruptSaveError / SaveVersionError
    await this.save(state, slot);
    return state;
  }
}

export { CorruptSaveError };
