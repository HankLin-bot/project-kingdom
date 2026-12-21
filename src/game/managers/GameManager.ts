import type { PlatformAdapter } from '@/platform/PlatformAdapter';
import { SaveManager, type LoadResult } from './SaveManager';
import { createNewGameState, type GameState } from '@/game/config/GameState';
import { eventBus } from '@/game/utils/EventBus';

/**
 * 全局初始化与状态持有者。场景通过 GameManager.instance 访问，不各自创建存储。
 */
export class GameManager {
  static instance: GameManager;

  state!: GameState;
  saves!: SaveManager;
  lastLoad: LoadResult = { status: 'none' };
  readonly bus = eventBus;

  private constructor(public platform: PlatformAdapter) {}

  static async boot(platform: PlatformAdapter): Promise<GameManager> {
    const gm = new GameManager(platform);
    GameManager.instance = gm;
    await platform.init();
    const storage = await platform.createStorage();
    gm.saves = new SaveManager(storage, eventBus);

    gm.lastLoad = await gm.saves.load();
    if (gm.lastLoad.status === 'ok' || gm.lastLoad.status === 'recovered') {
      gm.state = gm.lastLoad.state;
    } else {
      // 'none' 或无法恢复的 'corrupt'：新建存档（corrupt 情况下原始数据保留在存储中不覆盖，见 newGame）
      gm.state = createNewGameState();
    }

    platform.onPause(() => { eventBus.emit('app.pause'); void gm.saveNow(); });
    platform.onResume(() => eventBus.emit('app.resume'));
    console.info(`[GameManager] platform=${platform.platform} storage=${storage.name} load=${gm.lastLoad.status}`);
    return gm;
  }

  async saveNow() {
    try { await this.saves.save(this.state); }
    catch (e) { console.error('[GameManager] 存档失败', e); }
  }
}
