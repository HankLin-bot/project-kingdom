import Phaser from 'phaser';
import { RES, toCss } from '@/game/utils/Resolution';
import { sfx, audio } from '@/game/audio/AudioManager';
import { GameManager } from '@/game/managers/GameManager';
import { cellToWorld, worldToCellFloat } from '@/game/utils/IsoMath';
import { attachCameraControls } from '@/game/utils/CameraControls';
import type { BattleSim, Enemy, Projectile, Tower, BattleEvent, HeroUnit } from '@/game/battle/BattleSim';
import { TOWER_BY_ID } from '@/game/battle/data';
import art from '@/data/art/manifest.json';
import battleArt from '@/data/art/battle_manifest.json';

type ArtInfo = { w: number; h: number; ox: number; oy: number };
const ART = art as unknown as { scale: number; tiles: Record<string, ArtInfo>; decor: Record<string, ArtInfo>; buildings: Record<string, ArtInfo> };
type SheetInfo = { frameWidth: number; frameHeight: number; ox: number; oy: number };
const BART = battleArt as unknown as { scale: number; enemies: Record<string, SheetInfo>; heroes: Record<string, SheetInfo>; soldiers: Record<string, SheetInfo>; towers: Record<string, ArtInfo>; markers: Record<string, ArtInfo> };
const S = ART.scale;
const UI_DEPTH = 1_000_000;

/** 防御设施的贴图：箭塔和城墙复用主城素材 */
export function towerTexture(id: string, level: number) {
  const t = level + 1;
  if (id === 'arrow') return { key: `arrow_tower_t${t}`, info: ART.buildings[`arrow_tower_t${t}`] };
  if (id === 'wall') return { key: `wall_t${t}`, info: ART.buildings[`wall_t${t}`] };
  return { key: `${id}_t${t}`, info: BART.towers[`${id}_t${t}`] };
}

interface EnemyView { sprite: Phaser.GameObjects.Sprite; id: number; lastFlash: number }
interface ProjView { img: Phaser.GameObjects.Image; startDist: number }

/**
 * 塔防战斗渲染：只读取 BattleSim 的状态并播放事件效果；所有规则在 BattleSim 中。
 * 敌人、弹道、伤害数字使用对象池，避免频繁创建销毁。
 */
export class BattleScene extends Phaser.Scene {
  sim!: BattleSim;
  speed = 1;
  paused = false;
  private enemyViews = new Map<number, EnemyView>();
  private enemyPool: Phaser.GameObjects.Sprite[] = [];
  private projViews = new Map<number, ProjView>();
  private projPool: Phaser.GameObjects.Image[] = [];
  private textPool: Phaser.GameObjects.Text[] = [];
  private towerViews = new Map<string, Phaser.GameObjects.Image>();
  private heroViews: Array<{ sprite: Phaser.GameObjects.Sprite; label: Phaser.GameObjects.Text; ring: Phaser.GameObjects.Ellipse; timer: Phaser.GameObjects.Text; atkUntil: number }> = [];
  selectedHero: number | null = null;
  private soldierViews = new Map<number, { sprite: Phaser.GameObjects.Sprite; atkUntil: number }>();
  private spotMarkers = new Map<string, Phaser.GameObjects.Image>();
  private bars!: Phaser.GameObjects.Graphics;
  private overlay!: Phaser.GameObjects.Graphics;
  private selectedSpot: string | null = null;
  private highlightKind: 'tower' | 'path' | null = null;
  private pulse = 0;

  constructor() { super('Battle'); }

  private get gm() { return GameManager.instance; }

  /** 格坐标（连续）→ 世界坐标 */
  private W(x: number, y: number) { return cellToWorld(x, y); }

  create() {
    this.sim = this.gm.battle.current!;
    this.speed = 1; this.paused = false;
    this.enemyViews.clear(); this.enemyPool = []; this.projViews.clear(); this.projPool = []; this.textPool = [];
    this.towerViews.clear(); this.towerLevels.clear(); this.spotMarkers.clear(); this.selectedSpot = null; this.highlightKind = null;
    this.createAnimations();
    const map = this.sim.map;
    const theme = map.theme;
    this.cameras.main.setBackgroundColor(theme === 'canyon' ? '#8a5a3a' : theme === 'forest' ? '#1f3f22' : '#2f5a2a');

    // ---- 地形 ----
    const inside = (c: number, r: number) => map.terrain[r]?.[c] !== undefined && map.terrain[r][c] !== 'X';
    for (let r = 0; r < map.rows; r++) for (let c = 0; c < map.cols; c++) {
      const t = map.terrain[r][c];
      if (t === 'X') {
        // 地图外：只在边缘附近画森林/岩壁
        let near = false;
        for (let dr = -2; dr <= 2 && !near; dr++) for (let dc = -2; dc <= 2; dc++) if (inside(c + dc, r + dr)) { near = true; break; }
        if (!near) continue;
        const key = theme === 'canyon' ? 'sand' : `grass_${1 + ((c + r) % 3)}`;
        this.tile(key, c, r).setTint(theme === 'canyon' ? 0xb08060 : 0x9ab88a);
        const h = (c * 31 + r * 17) % 5;
        const dkey = theme === 'canyon' ? 'rock_1' : h < 2 ? 'pine_1' : h < 4 ? 'tree_1' : 'tree_2';
        if (theme !== 'canyon' || h < 2) this.decor(dkey, c, r);
        continue;
      }
      const key = t === '=' ? 'road' : t === ':' ? 'sand' : `grass_${1 + ((c * 7 + r * 13) % 3)}`;
      const tileImg = this.tile(key, c, r);
      // 峡谷：地面染成赤岩色，与道路拉开对比
      if (theme === 'canyon' && key === 'sand') tileImg.setTint((c + r) % 2 ? 0xc87a52 : 0xd08458);
      if (t === 'T') this.decor((c + r) % 2 ? 'tree_1' : 'tree_2', c, r);
      else if (t === 'R') this.decor('rock_1', c, r);
      else if (t === 'b') this.decor('bush_1', c, r).setDepth(-500);
      else if (t === 'f') this.decor('flowers_1', c, r).setDepth(-500);
    }
    // 起点营地与终点城门
    for (const p of map.paths) {
      const [x, y] = p[0];
      if (map.paths.indexOf(p) > 0 && Math.hypot(x - map.paths[0][0][0], y - map.paths[0][0][1]) < 1) continue;
      this.placeArt(this.add.image(0, 0, 'camp'), BART.markers.camp, x + 0.5, y + 0.5, BART.scale);
    }
    this.placeArt(this.add.image(0, 0, 'gate'), BART.markers.gate, map.gate[0] + 0.5, map.gate[1] + 0.5, BART.scale);

    // ---- 塔位 ----
    for (const s of map.spots) {
      const key = s.kind === 'tower' ? 'spot_tower' : 'spot_path';
      const m = this.placeArt(this.add.image(0, 0, key), BART.markers[key], s.col + 1, s.row + 1, BART.scale).setDepth(-450);
      this.spotMarkers.set(s.id, m);
    }

    this.bars = this.add.graphics().setDepth(UI_DEPTH);
    this.heroViews = this.sim.heroes.map((h) => {
      const info = BART.heroes[h.id];
      const sprite = this.add.sprite(0, 0, `hero_${h.id}`, 0).setOrigin(info.ox, info.oy).setScale(1.15 / BART.scale);
      const label = this.add.text(0, 0, h.def.name, { fontFamily: 'sans-serif', fontSize: '20px', fontStyle: 'bold', color: '#fff4d0', stroke: '#1a3a6a', strokeThickness: 4, resolution: 2 }).setOrigin(0.5, 1).setDepth(UI_DEPTH - 1);
      const ring = this.add.ellipse(0, 0, 70, 34).setStrokeStyle(4, 0x8ec5ff, 0.95).setDepth(-420).setVisible(false);
      const timer = this.add.text(0, 0, '', { fontFamily: 'sans-serif', fontSize: '22px', fontStyle: 'bold', color: '#ffffff', stroke: '#000', strokeThickness: 4, resolution: 2 }).setOrigin(0.5).setDepth(UI_DEPTH).setVisible(false);
      return { sprite, label, ring, timer, atkUntil: 0 };
    });
    this.selectedHero = null;
    for (const v of this.soldierViews.values()) v.sprite.destroy();
    this.soldierViews.clear();
    this.overlay = this.add.graphics().setDepth(-440);

    // ---- 相机：竖屏下让地图宽度刚好占满屏幕 ----
    const left = cellToWorld(0, map.rows).x, right = cellToWorld(map.cols, 0).x;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let r = 0; r < map.rows; r++) for (let c = 0; c < map.cols; c++) if (inside(c, r)) {
      const p = cellToWorld(c + 0.5, r + 0.5); minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    const fitZoom = Phaser.Math.Clamp((this.scale.width / RES - 10) / (maxX - minX + 140), 0.35, 1.2);
    attachCameraControls(this, {
      bounds: new Phaser.Geom.Rectangle(Math.max(left, minX - 300), minY - 380, Math.min(right, maxX + 300) - Math.max(left, minX - 300), maxY - minY + 760),
      minZoom: Math.max(0.3, fitZoom * 0.75), maxZoom: 1.6, startZoom: fitZoom,
      center: { x: (minX + maxX) / 2, y: minY + this.scale.height / RES / (2 * fitZoom) - 90 },
      onTap: (x, y) => this.onTap(x, y),
    });

    const offPause = this.gm.bus.on('app.pause', () => this.events.emit('battle.autopause'));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => offPause());
    Object.assign(window as any, { __PK_BATTLE__: this });
    this.events.emit('battle.ready');
    this.game.events.emit('battle.ready');
  }

  /* ================== 素材 ================== */

  private placeArt<T extends Phaser.GameObjects.Image | Phaser.GameObjects.Sprite>(img: T, info: ArtInfo, footX: number, footY: number, scale = S): T {
    const p = this.W(footX, footY);
    img.setOrigin(info.ox, info.oy).setScale(1 / scale).setPosition(p.x, p.y);
    return img;
  }
  private tile(key: string, c: number, r: number) { return this.placeArt(this.add.image(0, 0, key), ART.tiles[key], c + 1, r + 1).setDepth(-1000); }
  private decor(key: string, c: number, r: number) {
    const img = this.placeArt(this.add.image(0, 0, key), ART.decor[key], c + 1, r + 1);
    return img.setDepth(img.y);
  }

  private createAnimations() {
    const all: Array<[string, string]> = [...Object.keys(BART.enemies).map((id) => [id, `enemy_${id}`] as [string, string]), ...Object.keys(BART.heroes).map((id) => [id, `hero_${id}`] as [string, string]), ...Object.keys(BART.soldiers).map((id) => [`sol_${id}`, `soldier_${id}`] as [string, string])];
    for (const [id, tex] of all) {
      const mk = (key: string, frames: number[], rate: number, repeat = -1) => {
        if (!this.anims.exists(key)) this.anims.create({ key, frames: this.anims.generateFrameNumbers(tex, { frames }), frameRate: rate, repeat });
      };
      mk(`${id}_walk_f`, [0, 1, 2, 3], 8);
      mk(`${id}_walk_b`, [5, 6, 7, 8], 8);
      mk(`${id}_atk_f`, [0, 4, 4, 0], 6);
      mk(`${id}_atk_b`, [5, 9, 9, 5], 6);
      mk(`${id}_idle_f`, [0], 1);
    }
  }

  /* ================== 防御设施 ================== */

  private createTowerView(t: Tower) {
    this.towerViews.get(t.spot)?.destroy();
    const s = this.sim.spot(t.spot)!;
    const { key, info } = towerTexture(t.def.tower_id, t.level);
    const scale = key.startsWith('arrow_tower') || key.startsWith('wall_') ? S : BART.scale;
    const img = this.placeArt(this.add.image(0, 0, key), info, s.col + 1, s.row + 1, scale);
    img.setDepth(img.y);
    if (t.def.tower_id === 'wall') img.setFlipX(this.wallFlip(t));
    this.towerViews.set(t.spot, img);
    this.spotMarkers.get(t.spot)?.setVisible(false);
  }

  /** 城墙方向与道路垂直 */
  private wallFlip(t: Tower) {
    const p = this.sim.paths[0];
    const d = p.project(t.x, t.y, 2) ?? 0;
    const a = p.at(d);
    return Math.abs(a.dx) > Math.abs(a.dy);
  }

  /** 以模拟器状态为准同步防御设施（不依赖事件，事件只用于特效） */
  private towerLevels = new Map<string, string>();
  private syncTowers() {
    for (const t of this.sim.towers.values()) {
      const sig = `${t.def.tower_id}:${t.level}`;
      if (this.towerLevels.get(t.spot) !== sig) { this.createTowerView(t); this.towerLevels.set(t.spot, sig); }
    }
    for (const spot of [...this.towerViews.keys()]) if (!this.sim.towers.has(spot)) { this.removeTowerView(spot); this.towerLevels.delete(spot); }
  }

  private syncHeroes() {
    this.sim.heroes.forEach((h, i) => {
      const v = this.heroViews[i];
      if (!v) return;
      const p = this.W(h.x, h.y);
      const dead = h.state === 'dead';
      v.sprite.setVisible(!dead).setPosition(p.x, p.y).setDepth(p.y + 0.5);
      v.label.setVisible(!dead).setPosition(p.x, p.y - v.sprite.displayHeight * v.sprite.originY - 4);
      v.ring.setVisible(this.selectedHero === i && !dead).setPosition(p.x, p.y);
      if (dead) {
        const home = this.W(h.tx, h.ty);
        v.timer.setVisible(true).setPosition(home.x, home.y - 30).setText(`${h.def.name} ${Math.ceil(h.respawnAt - this.sim.t)}s`);
        return;
      }
      v.timer.setVisible(false);
      const sx = h.aimX - h.aimY, sy = h.aimX + h.aimY;
      const back = sy < -0.05 && h.state === 'moving';
      const key = h.state === 'moving' ? `${h.id}_walk_${back ? 'b' : 'f'}` : this.time.now < v.atkUntil ? `${h.id}_atk_f` : `${h.id}_idle_f`;
      if (v.sprite.anims.currentAnim?.key !== key) v.sprite.play(key);
      v.sprite.anims.timeScale = this.speed;
      if (Math.abs(sx) > 0.01) v.sprite.setFlipX(sx < 0);
    });
  }

  /** 以模拟器状态为准同步士兵：新部署的创建精灵，阵亡的淡出移除 */
  private syncSoldiers() {
    const alive = new Set<number>();
    for (const u of this.sim.soldiers) {
      if (!u.alive) continue;
      alive.add(u.id);
      let v = this.soldierViews.get(u.id);
      if (!v) {
        const info = BART.soldiers[u.type];
        const sprite = this.add.sprite(0, 0, `soldier_${u.type}`, 0).setOrigin(info.ox, info.oy).setScale(1.0 / BART.scale);
        v = { sprite, atkUntil: 0 };
        this.soldierViews.set(u.id, v);
      }
      const p = this.W(u.x, u.y);
      v.sprite.setPosition(p.x, p.y).setDepth(p.y + 0.4);
      const key = this.time.now < v.atkUntil ? `sol_${u.type}_atk_f` : `sol_${u.type}_idle_f`;
      if (v.sprite.anims.currentAnim?.key !== key) v.sprite.play(key);
      v.sprite.anims.timeScale = this.speed;
      const sx = u.aimX - u.aimY;
      if (Math.abs(sx) > 0.01) v.sprite.setFlipX(sx < 0);
    }
    for (const [id, v] of [...this.soldierViews]) {
      if (alive.has(id)) continue;
      this.soldierViews.delete(id);
      this.tweens.add({ targets: v.sprite, alpha: 0, y: v.sprite.y + 6, duration: 350, onComplete: () => v.sprite.destroy() });
    }
  }

  /** 已显示的士兵数（测试用） */
  get visibleSoldierViews() { return this.soldierViews.size; }

  private removeTowerView(spot: string) {
    this.towerViews.get(spot)?.destroy();
    this.towerViews.delete(spot);
    this.spotMarkers.get(spot)?.setVisible(true);
  }

  /* ================== 帧循环 ================== */

  update(_t: number, delta: number) {
    if (!this.sim) return;
    if (!this.paused && !this.sim.over) this.sim.update(delta / 1000, this.speed);
    for (const ev of this.sim.drain()) this.onEvent(ev);
    this.syncTowers();
    this.syncHeroes();
    this.syncSoldiers();
    this.syncEnemies();
    this.syncProjectiles();
    this.drawBars();
    this.drawOverlay(delta);
  }

  /** 战斗音效与震动 */
  private playSound(ev: BattleEvent) {
    switch (ev.type) {
      case 'shot': sfx(ev.tower.def.tower_id === 'ballista' ? 'bolt' : ev.tower.def.tower_id === 'cannon' ? 'cannon' : ev.tower.def.tower_id === 'mage' ? 'magic' : 'arrow'); break;
      case 'hit': sfx('hit'); break;
      case 'death': sfx('die'); break;
      case 'explode': sfx('explode'); break;
      case 'leak': sfx('leak'); audio?.vibrate(40); break;
      case 'wave_start': sfx('horn'); break;
      case 'tower_built': case 'tower_upgraded': sfx('build'); break;
      case 'tower_destroyed': sfx('explode'); break;
      case 'skill': sfx('skill'); audio?.vibrate(15); break;
      case 'soldier_deploy': sfx('deploy'); break;
      case 'won': sfx('victory'); audio?.vibrate([30, 60, 30]); break;
      case 'lost': sfx('defeat'); audio?.vibrate(200); break;
    }
  }

  private onEvent(ev: BattleEvent) {
    this.playSound(ev);
    switch (ev.type) {
      case 'tower_built': case 'tower_upgraded':
        this.puff(ev.tower.x, ev.tower.y, 0xffe08a);
        break;
      case 'tower_sold':
        this.puff(ev.tower.x, ev.tower.y, 0xffffff);
        if (this.selectedSpot === ev.spot) this.select(null);
        break;
      case 'tower_destroyed':
        this.boom(ev.tower.x, ev.tower.y, 0.8);
        if (this.selectedSpot === ev.spot) this.select(null);
        break;
      case 'tower_hit': {
        const img = this.towerViews.get(ev.tower.spot);
        if (img) { img.setTintFill(0xffb0a0); this.time.delayedCall(70, () => img.clearTint()); }
        break;
      }
      case 'hit': {
        const v = this.enemyViews.get(ev.enemy.id);
        if (v && this.time.now - v.lastFlash > 60) { v.lastFlash = this.time.now; v.sprite.setTintFill(ev.magic ? 0xd8b0ff : 0xffffff); this.time.delayedCall(60, () => { if (v.sprite.active) v.sprite.clearTint(); }); }
        break;
      }
      case 'death': {
        const v = this.enemyViews.get(ev.enemy.id);
        if (v) this.killView(v, ev.enemy);
        this.floatText(ev.enemy.x, ev.enemy.y, `+${ev.reward}`, '#ffe08a');
        break;
      }
      case 'leak': {
        const v = this.enemyViews.get(ev.enemy.id);
        if (v) this.releaseEnemy(v);
        this.cameras.main.shake(160, 0.006);
        this.floatText(ev.enemy.x, ev.enemy.y, `−${ev.lives}`, '#ff8a7a');
        break;
      }
      case 'explode': this.boom(ev.x, ev.y, ev.radius); break;
      case 'hero_attack': { const v = this.heroViews[ev.hero.idx]; if (v) v.atkUntil = this.time.now + 350 / this.speed; break; }
      case 'hero_hit': {
        const v = this.heroViews[ev.hero.idx];
        if (v && !v.sprite.isTinted) { v.sprite.setTintFill(0xffb0a0); this.time.delayedCall(60, () => v.sprite.clearTint()); }
        break;
      }
      case 'soldier_attack': { const v = this.soldierViews.get(ev.unit.id); if (v) v.atkUntil = this.time.now + 350 / this.speed; break; }
      case 'soldier_deploy': for (const u of ev.units) this.puff(u.x, u.y, 0xe8d3a6); break;
      case 'soldier_dead': this.puff(ev.unit.x, ev.unit.y, 0x9aa3ad); break;
      case 'hero_dead': this.puff(ev.hero.x, ev.hero.y, 0x8ec5ff); this.floatText(ev.hero.x, ev.hero.y, `${ev.hero.def.name}倒下了`, '#8ec5ff'); break;
      case 'hero_respawn': this.puff(ev.hero.x, ev.hero.y, 0xffe08a); break;
      case 'skill': this.skillFx(ev.hero, ev.x, ev.y, ev.radius, ev.skill.name); break;
      case 'meteor': this.meteorFx(ev.x, ev.y, ev.at - this.sim.t); break;
      case 'summon': this.puff(ev.enemy.x, ev.enemy.y, 0x9a5a3a); break;
      default: break;
    }
    this.events.emit('battle.event', ev);
  }

  /* ---------- 敌人 ---------- */

  private acquireEnemy(e: Enemy): EnemyView {
    let s = this.enemyPool.pop();
    const info = BART.enemies[e.def.enemy_id];
    if (!s) s = this.add.sprite(0, 0, `enemy_${e.def.enemy_id}`);
    s.setTexture(`enemy_${e.def.enemy_id}`, 0).setOrigin(info.ox, info.oy).setScale(1 / BART.scale).setActive(true).setVisible(true).setAlpha(1).setAngle(0).clearTint();
    const v = { sprite: s, id: e.id, lastFlash: 0 };
    this.enemyViews.set(e.id, v);
    return v;
  }

  private releaseEnemy(v: EnemyView) {
    this.enemyViews.delete(v.id);
    this.tweens.killTweensOf(v.sprite);
    v.sprite.stop();
    v.sprite.setActive(false).setVisible(false);
    this.enemyPool.push(v.sprite);
  }

  private killView(v: EnemyView, e: Enemy) {
    this.enemyViews.delete(v.id);
    const s = v.sprite;
    s.stop(); s.clearTint();
    this.tweens.add({
      targets: s, alpha: 0, angle: (e.dx - e.dy) > 0 ? 70 : -70, y: s.y - 6, duration: 380, ease: 'Quad.In',
      onComplete: () => { s.setActive(false).setVisible(false); this.enemyPool.push(s); },
    });
  }

  private syncEnemies() {
    // 以模拟器为准：已经不在场上的敌人（死亡、抵达城门）回收画面，避免残留
    const alive = new Set<number>();
    for (const e of this.sim.enemies) if (e.hp > 0) alive.add(e.id);
    for (const v of [...this.enemyViews.values()]) if (!alive.has(v.id)) this.releaseEnemy(v);
    for (const e of this.sim.enemies) {
      // 本帧最后一步刚死亡的敌人仍在列表里（下一步才移除），不能再为它创建画面
      if (e.hp <= 0) continue;
      const v = this.enemyViews.get(e.id) ?? this.acquireEnemy(e);
      const p = this.W(e.x, e.y);
      v.sprite.setPosition(p.x, p.y).setDepth(p.y);
      // 屏幕方向：dx-dy 为水平，dx+dy 为竖直
      const sx = e.dx - e.dy, sy = e.dx + e.dy;
      const back = sy < -0.05;
      const id = e.def.enemy_id;
      const atk = !!e.attacking && e.speedNow === 0;
      const key = `${id}_${atk ? 'atk' : 'walk'}_${back ? 'b' : 'f'}`;
      if (v.sprite.anims.currentAnim?.key !== key) v.sprite.play(key);
      v.sprite.anims.timeScale = atk ? this.speed : Math.max(0.3, (e.speedNow / e.def.MOVE_SPEED)) * this.speed;
      v.sprite.setFlipX(sx < 0);
      if (this.sim.t < e.slowUntil || e.speedNow < e.def.MOVE_SPEED * 0.9 && !atk) { if (!v.sprite.isTinted) v.sprite.setTint(0xa8c8ff); }
      else if (v.sprite.isTinted && this.time.now - v.lastFlash > 80) v.sprite.clearTint();
    }
  }

  /* ---------- 弹道 ---------- */

  private syncProjectiles() {
    const alive = new Set<number>();
    for (const p of this.sim.projectiles) {
      alive.add(p.id);
      let v = this.projViews.get(p.id);
      if (!v) v = this.acquireProj(p);
      const w = this.W(p.x, p.y);
      const rest = Math.hypot(p.tx - p.x, p.ty - p.y);
      const k = v.startDist > 0 ? 1 - rest / v.startDist : 1;
      const arc = p.kind === 'cannon' ? Math.sin(Math.PI * k) * 70 : p.kind === 'mage' || p.kind === 'hero_magic' ? 0 : Math.sin(Math.PI * k) * 18;
      const height = 46 * (1 - k) + 18;
      v.img.setPosition(w.x, w.y - height - arc).setDepth(UI_DEPTH - 5);
      if (p.kind === 'arrow' || p.kind === 'ballista' || p.kind === 'hero_arrow') {
        const t = this.W(p.tx, p.ty);
        v.img.setRotation(Math.atan2(t.y - 18 - (w.y - height - arc), t.x - w.x));
      } else if (p.kind === 'mage' || p.kind === 'hero_magic') v.img.setScale(0.9 + Math.sin(this.time.now / 60) * 0.15);
    }
    for (const [id, v] of this.projViews) if (!alive.has(id)) { v.img.setVisible(false).setActive(false); this.projPool.push(v.img); this.projViews.delete(id); }
  }

  private acquireProj(p: Projectile): ProjView {
    const key = p.kind === 'arrow' || p.kind === 'hero_arrow' ? 'pj_arrow' : p.kind === 'ballista' ? 'pj_bolt' : p.kind === 'cannon' ? 'pj_ball' : 'pj_magic';
    let img = this.projPool.pop();
    if (!img) img = this.add.image(0, 0, key);
    img.setTexture(key).setVisible(true).setActive(true).setRotation(0).setScale(1);
    if (p.kind === 'mage' || p.kind === 'hero_magic') img.setBlendMode(Phaser.BlendModes.ADD); else img.setBlendMode(Phaser.BlendModes.NORMAL);
    const v = { img, startDist: Math.hypot(p.tx - p.x, p.ty - p.y) };
    this.projViews.set(p.id, v);
    return v;
  }

  /* ---------- 特效 ---------- */

  private skillFx(h: HeroUnit, x: number, y: number, radius: number, name: string) {
    const color = Phaser.Display.Color.HexStringToColor(h.def.color).color;
    const p = this.W(x, y);
    const ring = this.add.ellipse(p.x, p.y, 30, 15).setStrokeStyle(6, color, 1).setFillStyle(color, 0.25).setDepth(-430);
    const r = Math.max(1, radius);
    this.tweens.add({ targets: ring, scaleX: r * 4.5, scaleY: r * 4.5, alpha: 0, duration: 500, onComplete: () => ring.destroy() });
    const hp = this.W(h.x, h.y);
    this.floatText(h.x, h.y, name, '#' + color.toString(16).padStart(6, '0'));
    void hp;
  }

  private meteorFx(x: number, y: number, delay: number) {
    const p = this.W(x, y);
    const m = this.add.circle(p.x + 160, p.y - 420, 18, 0xff7030).setDepth(UI_DEPTH - 3);
    const glow = this.add.circle(p.x + 160, p.y - 420, 32, 0xffc060, 0.4).setDepth(UI_DEPTH - 4);
    const mark = this.add.ellipse(p.x, p.y, 90, 45).setStrokeStyle(3, 0xff7030, 0.9).setDepth(-430);
    this.tweens.add({ targets: [m, glow], x: p.x, y: p.y, duration: Math.max(200, delay * 1000 / this.speed), ease: 'Quad.In', onComplete: () => { m.destroy(); glow.destroy(); mark.destroy(); } });
  }

  private boom(x: number, y: number, radius: number) {
    const p = this.W(x, y);
    const e = this.add.particles(p.x, p.y - 10, 'puff', { lifespan: 500, speed: { min: 40, max: 120 * radius }, scale: { start: 0.9, end: 0 }, tint: [0xffc060, 0xff7030, 0x555555], quantity: 16, emitting: false }).setDepth(UI_DEPTH - 2);
    e.explode(16);
    const ring = this.add.ellipse(p.x, p.y, 20, 10).setStrokeStyle(4, 0xffd080, 0.9).setDepth(-430);
    this.tweens.add({ targets: ring, scaleX: radius * 6, scaleY: radius * 6, alpha: 0, duration: 380, onComplete: () => ring.destroy() });
    this.time.delayedCall(700, () => e.destroy());
  }

  private puff(x: number, y: number, tint: number) {
    const p = this.W(x, y);
    const e = this.add.particles(p.x, p.y - 20, 'puff', { lifespan: 600, speed: { min: 30, max: 90 }, scale: { start: 0.6, end: 0 }, tint, quantity: 10, emitting: false }).setDepth(UI_DEPTH - 2);
    e.explode(10);
    this.time.delayedCall(800, () => e.destroy());
  }

  private floatText(x: number, y: number, text: string, color: string) {
    const p = this.W(x, y);
    let t = this.textPool.pop();
    if (!t) t = this.add.text(0, 0, '', { fontFamily: 'sans-serif', fontSize: '18px', fontStyle: 'bold', stroke: '#2e1b0b', strokeThickness: 4, resolution: 2 }).setOrigin(0.5);
    t.setText(text).setColor(color).setPosition(p.x, p.y - 60).setAlpha(1).setVisible(true).setActive(true).setDepth(UI_DEPTH + 1);
    this.tweens.add({ targets: t, y: p.y - 100, alpha: 0, duration: 800, onComplete: () => { t!.setVisible(false).setActive(false); this.textPool.push(t!); } });
  }

  private drawBars() {
    const g = this.bars;
    g.clear();
    for (const e of this.sim.enemies) {
      if (e.hp >= e.maxHp && e.def.ENEMY_TYPE !== 'boss') continue;
      const v = this.enemyViews.get(e.id);
      if (!v) continue;
      const w = e.def.ENEMY_TYPE === 'boss' ? 70 : e.def.ENEMY_TYPE === 'heavy' || e.def.ENEMY_TYPE === 'elite' ? 40 : 28;
      const top = v.sprite.y - v.sprite.displayHeight * v.sprite.originY + 8;
      const r = Math.max(0, e.hp / e.maxHp);
      g.fillStyle(0x1a0f06, 0.85).fillRect(v.sprite.x - w / 2 - 1, top - 1, w + 2, 6);
      g.fillStyle(r > 0.5 ? 0x8fd16a : r > 0.25 ? 0xe8b33c : 0xe0503a).fillRect(v.sprite.x - w / 2, top, w * r, 4);
    }
    this.sim.heroes.forEach((h, i) => {
      const v = this.heroViews[i];
      if (!v || h.state === 'dead') return;
      const top = v.label.y + 2;
      const r = Math.max(0, h.hp / h.maxHp);
      g.fillStyle(0x0a1a2a, 0.9).fillRect(v.sprite.x - 25, top - 1, 50, 7);
      g.fillStyle(r > 0.3 ? 0x4aa8ff : 0xe0503a).fillRect(v.sprite.x - 24, top, 48 * r, 5);
    });
    for (const u of this.sim.soldiers) {
      const v = this.soldierViews.get(u.id);
      if (!v || !u.alive) continue;
      const top = v.sprite.y - v.sprite.displayHeight * v.sprite.originY + 4;
      const r = Math.max(0, u.hp / u.maxHp);
      g.fillStyle(0x0a1a2a, 0.85).fillRect(v.sprite.x - 13, top - 1, 26, 5);
      g.fillStyle(r > 0.3 ? 0x6ad0ff : 0xe0503a).fillRect(v.sprite.x - 12, top, 24 * r, 3);
    }
    for (const t of this.sim.towers.values()) {
      if (t.hp >= t.maxHp || t.def.tower_id === 'barricade') continue;
      const img = this.towerViews.get(t.spot);
      if (!img) continue;
      const top = img.y - img.displayHeight * img.originY - 6;
      const r = Math.max(0, t.hp / t.maxHp);
      g.fillStyle(0x1a0f06, 0.85).fillRect(img.x - 21, top - 1, 42, 7);
      g.fillStyle(r > 0.5 ? 0x6ab0ff : 0xe0503a).fillRect(img.x - 20, top, 40 * r, 5);
    }
  }

  /** 选中塔的射程圈、可建造位置提示 */
  private drawOverlay(delta: number) {
    const g = this.overlay;
    g.clear();
    this.pulse += delta / 1000;
    if (this.highlightKind) {
      const a = 0.35 + Math.sin(this.pulse * 5) * 0.2;
      for (const s of this.sim.map.spots) {
        if (s.kind !== this.highlightKind || this.sim.towers.has(s.id)) continue;
        this.diamond(g, s.col, s.row, 0x8fff6a, a);
      }
    }
    if (this.selectedSpot) {
      const s = this.sim.spot(this.selectedSpot)!;
      this.diamond(g, s.col, s.row, 0xffe08a, 0.6);
      const t = this.sim.towers.get(this.selectedSpot);
      const range = (t ? this.sim.towerRange(t) : undefined) ?? t?.def.levels[t.level].radius;
      if (range) this.rangeEllipse(g, s.col + 0.5, s.row + 0.5, range);
    }
  }

  private diamond(g: Phaser.GameObjects.Graphics, c: number, r: number, color: number, alpha: number) {
    const pts = [this.W(c, r), this.W(c + 1, r), this.W(c + 1, r + 1), this.W(c, r + 1)].map((p) => new Phaser.Math.Vector2(p.x, p.y));
    g.fillStyle(color, alpha * 0.6).fillPoints(pts, true);
    g.lineStyle(3, color, alpha).strokePoints(pts, true);
  }

  /** 格空间中的圆 = 屏幕上的等距椭圆 */
  rangeEllipse(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number) {
    const pts: Phaser.Math.Vector2[] = [];
    for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2; const p = this.W(x + Math.cos(a) * r, y + Math.sin(a) * r); pts.push(new Phaser.Math.Vector2(p.x, p.y)); }
    g.fillStyle(0xffffff, 0.1).fillPoints(pts, true);
    g.lineStyle(2, 0xffffff, 0.7).strokePoints(pts, true);
  }

  /* ================== 输入 / 对外接口 ================== */

  private onTap(wx: number, wy: number) {
    const f = worldToCellFloat(wx, wy);
    const c = Math.floor(f.col), r = Math.floor(f.row);
    // 先找精确格子，再找附近（高塔的上半部分）
    let spot = this.sim.map.spots.find((s) => s.col === c && s.row === r);
    if (!spot) {
      for (const [id, img] of this.towerViews) if (img.getBounds().contains(wx, wy)) { spot = this.sim.spot(id); break; }
    }
    // 点到英雄
    let hero: number | null = null;
    this.heroViews.forEach((v, i) => { if (v.sprite.visible && v.sprite.getBounds().contains(wx, wy)) hero = i; });
    this.events.emit('battle.tap', spot?.id ?? null, { x: f.col, y: f.row, hero });
  }

  select(spot: string | null) { this.selectedSpot = spot; }
  selectHero(i: number | null) { this.selectedHero = i; }
  /** 测试辅助：英雄的屏幕坐标 */
  heroToScreen(i: number) { const h = this.sim.heroes[i]; return this.worldToScreen(this.W(h.x, h.y)); }
  cellToScreenF(x: number, y: number) { return this.worldToScreen(this.W(x, y)); }
  private worldToScreen(p: { x: number; y: number }) { const cam = this.cameras.main; const vx = cam.scrollX + cam.width / 2 - cam.width / (2 * cam.zoom); const vy = cam.scrollY + cam.height / 2 - cam.height / (2 * cam.zoom); return toCss({ x: (p.x - vx) * cam.zoom, y: (p.y - vy) * cam.zoom }); }
  highlight(kind: 'tower' | 'path' | null) { this.highlightKind = kind; }

  /** 测试辅助：塔位中心的屏幕坐标 */
  spotToScreen(id: string) {
    const s = this.sim.spot(id)!;
    const p = this.W(s.col + 0.5, s.row + 0.5);
    const cam = this.cameras.main;
    const vx = cam.scrollX + cam.width / 2 - cam.width / (2 * cam.zoom);
    const vy = cam.scrollY + cam.height / 2 - cam.height / (2 * cam.zoom);
    return toCss({ x: (p.x - vx) * cam.zoom, y: (p.y - vy) * cam.zoom });
  }
  centerOnSpot(id: string) {
    const s = this.sim.spot(id)!;
    const p = this.W(s.col + 0.5, s.row + 0.5);
    this.cameras.main.centerOn(p.x, p.y);
  }
  towerName(id: string) { return TOWER_BY_ID[id]?.name ?? id; }

  /** 测试辅助：当前显示中的敌人画面数量（不含正在播放死亡动画的） */
  get visibleEnemyViews() { return this.enemyViews.size; }
}
