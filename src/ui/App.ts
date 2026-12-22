import type Phaser from 'phaser';
import { UIManager, pickTextFile } from './UIManager';
import { buildTitleScreen, askLordName } from './screens/TitleScreen';
import { HUD, type NavKey } from './panels/HUD';
import { openSettings, openProfile, openEvents } from './panels/Panels';
import { openQuests } from './panels/QuestPanels';
import { openNodeInfo, openMarches, showReport } from './panels/WorldPanels';
import { QUEST_BY_ID } from '@/game/quests/data';
import { NODE_BY_ID, REGION_BY_ID } from '@/game/world/data';
import { sfx, audio } from '@/game/audio/AudioManager';
import { CityPanels } from './panels/CityPanels';
import { openResidents, openResourceDetail, showOfflineSummary } from './panels/EconomyPanels';
import { BattleUI, openLevelInfo } from './panels/BattlePanels';
import { HeroUI } from './panels/HeroPanels';
import { openTech } from './panels/TechPanels';
import { TECH_BY_ID } from '@/game/tech/data';
import { SOLDIER_BY_ID } from '@/game/military/data';
import type { BattleScene } from '@/game/scenes/BattleScene';
import type { MainCityScene } from '@/game/scenes/MainCityScene';
import { getBuildingDef } from '@/game/config/buildingData';
import { GameManager } from '@/game/managers/GameManager';
import { SceneRouter } from '@/game/utils/SceneRouter';

/**
 * 应用流程：开始画面 ⇄ 游戏（主城 / 世界地图），以及存档的新建、继续、导入、导出和返回键。
 */
export class App {
  readonly ui = new UIManager();
  readonly router: SceneRouter;
  private hud: HUD | null = null;
  private city: CityPanels | null = null;
  private battleUI: BattleUI | null = null;
  private heroUI: HeroUI | null = null;
  private heroReturn: 'MainCity' | 'WorldMap' = 'MainCity';
  private game: Phaser.Game;

  constructor(private gm: GameManager, game: Phaser.Game) {
    this.router = new SceneRouter(game);
    this.game = game;
    window.addEventListener('pk:back', () => void this.back());
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') void this.back(); });
    window.addEventListener('pk:update-available', () => this.offerUpdate());
    game.events.on('world.level', (id: string) => { if (this.hud && !this.ui.dialogs.size) openLevelInfo(this.ui, this.gm, id, () => void this.startBattle(id)); });
    // 声音与震动
    document.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest?.('.pk-btn, .pk-nav button, .pk-tabs button, .pk-technode, .pk-hero-tab, .pk-armybtn, .pk-skill, .pk-quest-card, .pk-side-btn, .pk-hero-pick, .pk-tray button');
      if (el && !(el as HTMLButtonElement).disabled) sfx('click');
    }, true);
    gm.bus.on('scene.changed', ({ scene }) => audio?.setMusic(scene === 'Battle' ? 'music_battle' : 'music_city'));
    gm.bus.on('building.upgrade_started', () => sfx('build'));
    for (const e of ['building.built', 'building.upgraded', 'tech.completed', 'military.trained'] as const) gm.bus.on(e, () => { if (this.hud) { sfx('done'); audio?.vibrate(20); } });
    gm.bus.on('quest.completed', () => { if (this.hud && this.router.current !== 'Battle') { sfx('quest'); audio?.vibrate(25); } });
    gm.bus.on('world.returned', () => { if (this.hud && this.router.current !== 'Battle') sfx('horn'); });
    game.events.on('world.node', (id: string) => { if (this.hud && !this.ui.dialogs.size) openNodeInfo(this.ui, this.gm, id); });
    gm.bus.on('quest.completed', ({ questId }) => { if (this.hud && this.router.current !== 'Battle') this.ui.toast(`任务完成：${QUEST_BY_ID[questId]?.title ?? questId}`, 'ok'); });
    gm.bus.on('world.region', ({ region }) => { if (this.hud) this.ui.toast(`新区域解锁：${REGION_BY_ID[region].name}`, 'ok'); });
    gm.bus.on('world.returned', ({ reportId }) => {
      if (!this.hud || this.router.current === 'Battle') return;
      const r = this.gm.world.reports.find((x) => x.id === reportId);
      if (!r) return;
      const n = NODE_BY_ID[r.target];
      this.ui.toast(`部队从${n.name}返回：${r.kind === 'attack' ? (r.victory ? '胜利' : '失败') : r.kind === 'gather' ? '采集完成' : '探索完成'}`, r.kind === 'attack' && !r.victory ? 'error' : 'ok');
      if (this.router.current === 'WorldMap' && r.kind === 'attack' && !this.ui.dialogs.size) showReport(this.ui, this.gm, r);
    });
    gm.bus.on('save.failed', ({ error }) => this.ui.toast(`存档失败：${error}`, 'error'));
    gm.bus.on('offline.summary', (r) => { if (this.hud) showOfflineSummary(this.ui, this.gm, r); });
    gm.bus.on('building.built', ({ buildingId }) => { if (this.hud) this.ui.toast(`${getBuildingDef(buildingId).building_name}建造完成`, 'ok'); });
    gm.bus.on('building.upgraded', ({ buildingId, level }) => { if (this.hud) this.ui.toast(`${getBuildingDef(buildingId).building_name}升到 ${level} 级`, 'ok'); });
    gm.bus.on('tech.completed', ({ techId, level }) => { if (this.hud) this.ui.toast(`研究完成：${TECH_BY_ID[techId].name} ${level} 级`, 'ok'); });
    gm.bus.on('military.trained', ({ type, count }) => { if (this.hud) this.ui.toast(`训练完成：${SOLDIER_BY_ID[type as keyof typeof SOLDIER_BY_ID].name} ×${count}`, 'ok'); });
  }

  /* ---------------- 开始画面 ---------------- */

  showTitle() {
    this.city?.destroy(); this.city = null;
    this.hud?.destroy(); this.hud = null;
    this.ui.dialogs.closeAll();
    this.gm.stopTimers();
    this.ui.setScreen(buildTitleScreen(this.ui, this.gm, {
      onContinue: () => this.continueGame(),
      onNewGame: () => void this.newGame(),
      onImport: () => void this.importSave(),
    }));
    void this.router.go('Title');
  }

  private continueGame() {
    try {
      this.gm.continueGame();
      this.enterGame();
    } catch (e) {
      this.ui.toast((e as Error).message, 'error');
    }
  }

  private async newGame() {
    const name = await askLordName(this.ui, this.gm.canContinue || !!this.gm.state);
    if (name == null) return;
    try {
      await this.gm.newGame(name);
      this.enterGame();
      this.ui.toast(`欢迎，${this.gm.state!.player.name}！王国由你守护。`, 'ok');
    } catch (e) {
      this.ui.alert('无法创建存档', (e as Error).message);
    }
  }

  private async importSave() {
    const text = await pickTextFile();
    if (text == null) return;
    if (this.gm.state && !(await this.ui.confirm('导入存档', '导入会替换当前进度，确定继续吗？', '导入', 'red'))) return;
    try {
      await this.gm.importSave(text);
      this.enterGame();
      this.ui.toast('存档导入成功', 'ok');
    } catch (e) {
      this.ui.alert('导入失败', `${(e as Error).message}\n\n当前存档没有被修改。`);
    }
  }

  private async restoreBackup(key: string) {
    if (!(await this.ui.confirm('恢复备份', '恢复会用这份备份替换当前进度（当前进度不会再保留），确定吗？', '恢复', 'red'))) return;
    try {
      this.ui.dialogs.closeAll();
      await this.gm.restoreSnapshot(key);
      this.enterGame();
      this.ui.toast('已恢复备份', 'ok');
    } catch (e) {
      this.ui.alert('恢复失败', `${(e as Error).message}\n\n当前存档没有被修改。`);
    }
  }

  private async exportSave() {
    try {
      const { filename, content } = this.gm.exportSave();
      await this.gm.platform.exportFile(filename, content);
      this.ui.toast(`已导出 ${filename}`, 'ok');
    } catch (e) {
      if ((e as Error)?.message?.includes('cancel')) return;
      this.ui.alert('导出失败', (e as Error).message);
    }
  }

  /* ---------------- 游戏内 ---------------- */

  private enterGame() {
    this.ui.dialogs.closeAll();
    if (!this.hud) {
      this.hud = new HUD(this.gm, {
        onNav: (k) => this.onNav(k),
        onSettings: () => openSettings(this.ui, this.gm, {
          onExport: () => void this.exportSave(),
          onImport: () => void this.importSave(),
          onRestore: (key: string) => void this.restoreBackup(key),
          onNewGame: () => void this.newGame(),
          onTitle: () => void this.toTitle(),
        }),
        onProfile: () => openProfile(this.ui, this.gm),
        onEvents: () => openEvents(this.ui),
        onQuest: () => this.onNav('quest'),
        onResource: (t) => openResourceDetail(this.ui, this.gm, t),
        onResidents: () => openResidents(this.ui, this.gm),
        onMarches: () => openMarches(this.ui, this.gm),
      });
    }
    if (!this.city) this.city = new CityPanels(this.ui, this.gm, this.hud.el, () => this.cityScene());
    this.hud.refreshAll();
    this.hud.setInWorld(false);
    this.ui.setScreen(this.hud.el);
    // 重新进入主城（新档/导入后需要按新状态重建场景）
    if (this.router.current === 'MainCity') { this.router.current = null; }
    void this.router.go('MainCity');
    const off = this.gm.lastOffline;
    this.gm.lastOffline = null;
    if (off && (off.elapsedSec >= 60 || off.anomaly)) setTimeout(() => showOfflineSummary(this.ui, this.gm, off), 500);
  }

  private async toTitle() {
    await this.gm.saveNow();
    this.gm.lastLoad = this.gm.state ? { status: 'ok', state: this.gm.state } : this.gm.lastLoad;
    this.showTitle();
  }

  private onNav(k: NavKey) {
    switch (k) {
      case 'build':
        if (this.router.current !== 'MainCity') { this.hud?.setInWorld(false); void this.router.go('MainCity').then(() => setTimeout(() => this.city?.openBuildList(), 450)); return; }
        return this.city?.openBuildList();
      case 'world': {
        const toWorld = this.router.current !== 'WorldMap';
        this.hud?.setInWorld(toWorld);
        return void this.router.go(toWorld ? 'WorldMap' : 'MainCity');
      }
      case 'hero': return void this.openHeroes();
      case 'tech': return openTech(this.ui, this.gm);
      case 'quest': return openQuests(this.ui, this.gm, this.gm.quests.claimable('main') ? 'main' : this.gm.quests.claimable('daily') ? 'daily' : this.gm.quests.claimable('side') ? 'side' : this.gm.quests.claimable('achievement') ? 'achievement' : 'main');
    }
  }

  /* ---------------- 英雄 ---------------- */

  async openHeroes() {
    this.heroReturn = this.router.current === 'WorldMap' ? 'WorldMap' : 'MainCity';
    this.ui.dialogs.closeAll();
    this.heroUI?.destroy();
    this.heroUI = new HeroUI(this.ui, this.gm, () => this.closeHeroes(), this.game);
    this.ui.setScreen(this.heroUI.el);
    await this.router.go('Hero', { heroId: this.gm.heroes.formation[0] ?? 'erin' });
  }

  private closeHeroes() {
    this.heroUI?.destroy(); this.heroUI = null;
    if (this.hud) { this.hud.setInWorld(this.heroReturn === 'WorldMap'); this.ui.setScreen(this.hud.el); }
    void this.router.go(this.heroReturn);
  }

  /* ---------------- 战斗 ---------------- */

  async startBattle(levelId: string) {
    try { this.gm.battle.start(levelId); } catch (e) { this.ui.toast((e as Error).message, 'error'); return; }
    this.ui.dialogs.closeAll();
    this.battleUI?.destroy(); this.battleUI = null;
    this.ui.setScreen(null);
    const game = this.game;
    game.events.once('battle.ready', () => {
      const scene = game.scene.getScene('Battle') as BattleScene;
      this.battleUI = new BattleUI(this.ui, this.gm, scene, {
        onExit: () => this.leaveBattle(),
        onRetry: () => void this.startBattle(levelId),
        onNext: (id) => { const st = this.gm.battle.status(id); if (st.unlocked) void this.startBattle(id); else { this.ui.toast(st.reason ?? '未解锁', 'error'); this.leaveBattle(); } },
      });
      this.ui.setScreen(this.battleUI.el);
    });
    if (this.router.current === 'Battle') this.router.current = null;
    await this.router.go('Battle');
  }

  private leaveBattle() {
    this.battleUI = null;
    this.gm.battle.current = null;
    if (this.hud) { this.hud.setInWorld(true); this.ui.setScreen(this.hud.el); }
    void this.router.go('WorldMap');
  }

  /** 返回键 / Esc：关弹窗 → 战斗暂停 → 世界地图回主城 → 主城询问退出 */
  async back() {
    if (this.ui.handleBack()) return;
    if (this.router.current === 'Battle' && this.battleUI?.handleBack()) return;
    if (this.heroUI) { this.closeHeroes(); return; }
    if (this.router.current === 'MainCity' && this.city?.handleBack()) return;
    if (this.router.current === 'WorldMap') { this.hud?.setInWorld(false); return void this.router.go('MainCity'); }
    if (this.gm.platform.platform !== 'android') return;
    if (await this.ui.confirm('退出游戏', '进度已自动保存。确定要退出吗？', '退出', 'red')) {
      await this.gm.saveNow();
      await this.gm.platform.exitApp();
    }
  }

  private cityScene(): MainCityScene | null {
    const s = this.game.scene.getScene('MainCity') as MainCityScene | null;
    return s && s.sys.isActive() ? s : null;
  }

  private offerUpdate() {
    void this.ui.confirm('发现新版本', '新版本已下载完成。现在重新加载吗？进度会先保存。', '更新', 'green').then(async (ok) => {
      if (!ok) return;
      await this.gm.saveNow();
      window.dispatchEvent(new CustomEvent('pk:apply-update'));
    });
  }
}
