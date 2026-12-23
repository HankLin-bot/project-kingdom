import type { PlatformAdapter } from '@/platform/PlatformAdapter';
import type { StorageAdapter } from '@/storage/StorageAdapter';
import { SaveManager, MAIN_SLOT, type LoadResult } from './SaveManager';
import { createNewGameState, type GameState } from '@/game/config/GameState';
import { eventBus, type EventBus, type GameEvents } from '@/game/utils/EventBus';
import { exportFileName, sanitizeName } from '@/game/utils/format';
import { BuildingManager } from './BuildingManager';
import { ResourceManager } from './ResourceManager';
import { PopulationManager } from './PopulationManager';
import { TimeManager, type AdvanceResult } from './TimeManager';
import { BattleManager } from './BattleManager';
import { TechManager } from './TechManager';
import { MilitaryManager } from './MilitaryManager';
import { HeroManager } from './HeroManager';
import { WorldManager } from './WorldManager';
import { QuestManager } from './QuestManager';

export interface Settings {
  sfx: boolean; music: boolean;
  /** 画质：高清（按屏幕像素密度渲染、60 帧）/ 省电（1 倍分辨率、30 帧），重启后生效 */
  quality: 'high' | 'saver';
  /** 显示帧率 */
  showFps: boolean;
  /** 高刷新率：不限制帧率（120Hz 屏幕上为 120 帧，更耗电）；关闭时最高 60 帧。重启后生效 */
  highFps: boolean;
  /** 震动反馈 */
  vibrate: boolean;
}
const SETTINGS_KEY = 'settings';
const DEFAULT_SETTINGS: Settings = { sfx: true, music: true, quality: 'high', showFps: false, vibrate: true, highFps: false };
export const AUTOSAVE_MS = 30_000;

/**
 * 全局初始化与存档会话。
 * state 为 null 表示还在开始画面（尚未选择 新游戏 / 继续）。
 */
export class GameManager {
  static instance: GameManager;

  state: GameState | null = null;
  saves!: SaveManager;
  storage!: StorageAdapter;
  lastLoad: LoadResult = { status: 'none' };
  settings: Settings = { ...DEFAULT_SETTINGS };
  private autosaveTimer: ReturnType<typeof setInterval> | null = null;
  private dirty = false;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  buildings!: BuildingManager;
  resources!: ResourceManager;
  population!: PopulationManager;
  time!: TimeManager;
  battle!: BattleManager;
  heroes!: HeroManager;
  tech!: TechManager;
  world!: WorldManager;
  quests!: QuestManager;
  military!: MilitaryManager;
  /** 最近一次进入游戏时的离线结算（UI 用来弹出离线收益） */
  lastOffline: AdvanceResult | null = null;

  constructor(public platform: PlatformAdapter, readonly bus: EventBus<GameEvents> = eventBus) {}

  static async boot(platform: PlatformAdapter): Promise<GameManager> {
    const gm = new GameManager(platform);
    GameManager.instance = gm;
    await platform.init();
    await gm.attachStorage(await platform.createStorage());
    platform.onPause(() => { gm.bus.emit('app.pause'); void gm.saveNow(); });
    platform.onResume(() => gm.bus.emit('app.resume'));
    console.info(`[GameManager] platform=${platform.platform} storage=${gm.storage.name} load=${gm.lastLoad.status}`);
    return gm;
  }

  /** 绑定存储并读取已有存档（单元测试可直接调用） */
  async attachStorage(storage: StorageAdapter) {
    this.storage = storage;
    this.saves = new SaveManager(storage, this.bus);
    this.lastLoad = await this.saves.load();
    try {
      const raw = await storage.get(SETTINGS_KEY);
      if (raw) this.settings = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch { /* 设置损坏时用默认值 */ }
  }

  /** 是否有可继续的存档 */
  get canContinue() { return this.lastLoad.status === 'ok' || this.lastLoad.status === 'recovered'; }

  continueGame(): GameState {
    if (this.lastLoad.status !== 'ok' && this.lastLoad.status !== 'recovered') throw new Error('没有可继续的存档');
    this.state = this.lastLoad.state;
    // 从备份恢复时立即写回主档，修复损坏的主档
    if (this.lastLoad.status === 'recovered') void this.saveNow();
    this.bus.emit('state.loaded', { reason: 'continue' });
    this.startAutosave();
    return this.state;
  }

  async newGame(name = '领主'): Promise<GameState> {
    // 原存档无法读取时，先把原始数据另存一份，避免新档覆盖后彻底丢失
    if (this.lastLoad.status === 'corrupt') await this.preserveCorrupt();
    const s = createNewGameState();
    s.player.name = sanitizeName(name) ?? '领主';
    this.state = s;
    await this.saves.save(s);
    await this.saves.snapshot(s).catch(() => null);
    this.lastLoad = { status: 'ok', state: s };
    this.bus.emit('state.loaded', { reason: 'new' });
    this.startAutosave();
    return s;
  }

  private async preserveCorrupt() {
    const ts = Date.now();
    for (const suffix of ['', '.backup']) {
      const raw = await this.storage.get(MAIN_SLOT + suffix);
      if (raw != null) await this.storage.set(`corrupt.${ts}${suffix}`, raw);
    }
  }

  /** 从自动备份恢复（与导入相同：校验通过才替换当前进度） */
  async restoreSnapshot(key: string): Promise<GameState> {
    return this.importSave(await this.saves.snapshotText(key));
  }

  async importSave(text: string): Promise<GameState> {
    if (this.lastLoad.status === 'corrupt') await this.preserveCorrupt();
    const s = await this.saves.importSave(text);
    this.state = s;
    this.lastLoad = { status: 'ok', state: s };
    this.bus.emit('state.loaded', { reason: 'import' });
    this.startAutosave();
    return s;
  }

  exportSave(): { filename: string; content: string } {
    if (!this.state) throw new Error('当前没有进行中的游戏');
    return { filename: exportFileName(Date.now()), content: this.saves.exportSave(this.state) };
  }

  rename(raw: string): boolean {
    const name = sanitizeName(raw);
    if (!name || !this.state) return false;
    this.state.player.name = name;
    this.markDirty();
    this.bus.emit('player.changed', { name, level: this.state.player.level });
    void this.saveNow();
    return true;
  }

  async setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
    this.settings[key] = value;
    this.bus.emit('settings.changed', { key, value });
    try { await this.storage.set(SETTINGS_KEY, JSON.stringify(this.settings)); } catch (e) { console.error('[Settings] 保存失败', e); }
  }

  markDirty() { this.dirty = true; }

  async saveNow(): Promise<boolean> {
    if (!this.state) return false;
    try {
      await this.saves.save(this.state);
      this.dirty = false;
      // 每 6 小时自动保留一份备份（最多 3 份）
      this.saves.snapshot(this.state).catch((e) => console.warn('[GameManager] 自动备份失败', e));
      return true;
    } catch (e) {
      console.error('[GameManager] 存档失败', e);
      return false;
    }
  }

  /** 进入游戏状态后初始化各系统（新游戏 / 继续 / 导入都会调用） */
  private initSystems() {
    const s = this.state!;
    const changed = () => { this.markDirty(); this.saveSoon(); };
    this.resources = new ResourceManager(s, this.bus);
    this.buildings = new BuildingManager(s, this.bus, this.resources, changed);
    this.population = new PopulationManager(s, this.bus, changed);
    this.tech = new TechManager(s, this.bus, this.resources, changed);
    this.military = new MilitaryManager(s, this.bus, this.resources, changed);
    this.heroes = new HeroManager(s, this.bus, this.resources, changed);
    this.world = new WorldManager(s, this.bus, this.resources, this.military, this.heroes, changed);
    this.time = new TimeManager(s, this.resources, this.buildings, this.tech, this.military, this.world);
    this.battle = new BattleManager(s, this.bus, this.resources, () => { this.markDirty(); void this.saveNow(); }, this.heroes, this.military, this.world);
    // 任务订阅游戏事件（先于离线结算，离线期间完成的事件也计入任务进度）
    this.quests?.dispose();
    this.quests = new QuestManager(s, this.bus, this.resources, this.heroes, this.military, changed);
    this.quests.attach();
    // 离线收益结算（新游戏时为 0）
    this.lastOffline = this.time.advance(Date.now(), true);
    if (this.lastOffline.elapsedSec > 0 || this.lastOffline.anomaly) changed();
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.tickTimer = setInterval(() => this.tick(), 1000);
  }

  /** 每秒结算：生产、吃粮、居民、工程计时。应用切到后台再回来时会一次性补算（同离线规则） */
  tick(now = Date.now()) {
    if (!this.state) return;
    const before = this.state.last_tick_time;
    const long = now - before > 5 * 60_000;
    const r = this.time.advance(now, long);
    this.markDirty();
    this.bus.emit('economy.tick', { at: now });
    if (long || r.anomaly) { this.bus.emit('offline.summary', r); this.saveSoon(); }
  }

  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** 合并短时间内的多次修改，1 秒后保存一次 */
  saveSoon() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => { this.saveTimer = null; void this.saveNow(); }, 1000);
  }

  private startAutosave() {
    this.initSystems();
    if (this.autosaveTimer) clearInterval(this.autosaveTimer);
    this.autosaveTimer = setInterval(() => { if (this.dirty) void this.saveNow(); }, AUTOSAVE_MS);
  }

  /** 城镇等级 = 城堡等级 */
  get townLevel(): number {
    return this.state?.buildings.find((b) => b.buildingId === 'castle')?.level ?? 1;
  }

  /** 单元测试 / 返回开始画面时停止计时器 */
  stopTimers() {
    for (const t of [this.autosaveTimer, this.tickTimer]) if (t) clearInterval(t);
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.autosaveTimer = this.tickTimer = this.saveTimer = null;
  }
}
