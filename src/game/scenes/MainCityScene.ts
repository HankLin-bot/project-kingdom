import Phaser from 'phaser';
import { toCss } from '@/game/utils/Resolution';
import { GameManager } from '@/game/managers/GameManager';
import { tierForLevel, BuildError } from '@/game/managers/BuildingManager';
import { cellToWorld, mapBounds, worldToCell, worldToCellFloat, type IsoOrigin } from '@/game/utils/IsoMath';
import { attachCameraControls } from '@/game/utils/CameraControls';
import { isoSort, type SortItem } from '@/game/city/isoSort';
import { footprintOf, getBuildingDef } from '@/game/city/CityMap';
import type { BuildingInstance } from '@/game/config/GameState';
import art from '@/data/art/manifest.json';
import { buildingOutput } from '@/game/systems/EconomySystem';

type ArtInfo = { w: number; h: number; ox: number; oy: number; smoke?: number[] };
const ART = art as unknown as { scale: number; buildings: Record<string, ArtInfo>; tiles: Record<string, ArtInfo>; decor: Record<string, ArtInfo>; overlays: Record<string, ArtInfo> };
const S = ART.scale;

interface BuildingView {
  img: Phaser.GameObjects.Image;
  scaffold?: Phaser.GameObjects.Image;
  bar?: Phaser.GameObjects.Graphics;
  label?: Phaser.GameObjects.Text;
  smoke?: Phaser.GameObjects.Particles.ParticleEmitter;
}

interface Mode {
  kind: 'move' | 'place';
  buildingId: string;
  instanceId?: string;
  col: number; row: number; flipped: boolean;
  orig?: { col: number; row: number; flipped: boolean };
  img: Phaser.GameObjects.Image;
  grab: { dc: number; dr: number };
  valid: boolean;
}

const UI_DEPTH = 1_000_000;

/**
 * 主城场景：等距地形、装饰、建筑渲染与交互（选中、长按移动、拖动放置、建造状态显示）。
 * 所有数据修改都交给 BuildingManager，场景只负责表现和输入。
 */
export class MainCityScene extends Phaser.Scene {
  private origin: IsoOrigin = { originX: 0, originY: 0 };
  private views = new Map<string, BuildingView>();
  private sortables = new Map<string, { item: SortItem; objs: Phaser.GameObjects.GameObject[] }>();
  private flatDecor = new Map<string, Phaser.GameObjects.Image>();
  private hlPool: Phaser.GameObjects.Image[] = [];
  private selected: string | null = null;
  private mode: Mode | null = null;

  constructor() { super('MainCity'); }

  private get gm() { return GameManager.instance; }
  private get bm() { return GameManager.instance.buildings; }

  create() {
    this.views.clear(); this.sortables.clear(); this.flatDecor.clear(); this.hlPool = [];
    this.selected = null; this.mode = null;
    const map = this.bm.map;

    // ---- 地面 ----
    for (let r = 0; r < map.rows; r++) for (let c = 0; c < map.cols; c++) {
      const t = map.terrainAt(c, r);
      const key = t === '~' ? 'water' : t === ':' ? 'sand' : t === '=' ? 'road' : `grass_${1 + ((c * 7 + r * 13) % 3)}`;
      this.placeArt(this.add.image(0, 0, key), ART.tiles[key], c + 1, r + 1).setDepth(-1000);
    }
    // ---- 装饰 ----
    for (let r = 0; r < map.rows; r++) for (let c = 0; c < map.cols; c++) {
      const t = map.terrainAt(c, r);
      const h = (c * 31 + r * 17) % 7;
      if (t === 'T' || t === 'P' || t === 'R') {
        const key = t === 'P' ? 'pine_1' : t === 'R' ? 'rock_1' : (h < 4 ? 'tree_1' : 'tree_2');
        const img = this.placeArt(this.add.image(0, 0, key), ART.decor[key], c + 1, r + 1);
        img.x += ((h % 3) - 1) * 6; // 轻微错位，避免网格感
        this.sortables.set(`d_${c}_${r}`, { item: { id: `d_${c}_${r}`, col: c, row: r, w: 1, h: 1 }, objs: [img] });
      } else if (t === 'b' || t === 'f') {
        const key = t === 'b' ? 'bush_1' : 'flowers_1';
        const img = this.placeArt(this.add.image(0, 0, key), ART.decor[key], c + 1, r + 1).setDepth(-500);
        this.flatDecor.set(`${c},${r}`, img);
      }
    }
    // 水面闪光
    for (let r = 0; r < map.rows; r++) for (let c = 0; c < map.cols; c++) {
      if (map.terrainAt(c, r) !== '~' || (c + r) % 3) continue;
      const p = cellToWorld(c + 0.5, r + 0.5, this.origin);
      const s = this.add.ellipse(p.x, p.y, 26, 6, 0xffffff, 0.5).setDepth(-900);
      this.tweens.add({ targets: s, alpha: 0, scaleX: 1.6, duration: 1400 + ((c * r) % 5) * 300, yoyo: true, repeat: -1, delay: (c * 97 + r * 53) % 1500 });
    }

    // ---- 建筑 ----
    for (const b of this.bm.buildings) this.createView(b);
    this.refreshFlatDecor();
    this.resort();

    // ---- 相机 ----
    const mb = mapBounds(map.cols, map.rows, this.origin);
    this.cameras.main.setBackgroundColor('#2f5a2a');
    const castle = this.bm.buildings.find((b) => b.buildingId === 'castle');
    const center = castle ? cellToWorld(castle.col + 1.5, castle.row + 1.5, this.origin) : cellToWorld(12, 12, this.origin);
    attachCameraControls(this, {
      bounds: new Phaser.Geom.Rectangle(mb.x - 200, mb.y - 300, mb.width + 400, mb.height + 500),
      minZoom: 0.35, maxZoom: 1.6, startZoom: 0.75,
      center: { x: center.x, y: center.y - 40 },
      onTap: (x, y) => this.onTap(x, y),
      onLongPress: (x, y) => this.onLongPress(x, y),
      claimDrag: (x, y) => this.claimDrag(x, y),
      onDragMove: (x, y) => this.onDragMove(x, y),
      onDragEnd: () => this.emitMode(),
    });

    // ---- 事件 ----
    const offs = [
      this.gm.bus.on('building.built', ({ instanceId }) => this.refreshView(instanceId, true)),
      this.gm.bus.on('building.upgraded', ({ instanceId }) => this.refreshView(instanceId, true)),
      this.gm.bus.on('building.upgrade_started', ({ instanceId }) => this.refreshView(instanceId)),
      this.gm.bus.on('resident.changed', () => this.updateSmoke()),
    ];
    this.time.addEvent({ delay: 3000, loop: true, callback: () => this.updateSmoke() });
    this.time.addEvent({ delay: 250, loop: true, callback: () => this.updateTimers() });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => { offs.forEach((f) => f()); this.mode = null; this.selected = null; this.gm.bus.emit('city.mode', { active: false }); this.gm.bus.emit('city.select', { instanceId: null }); });

    this.gm.bus.emit('game.ready');
    Object.assign(window as any, { __PK_READY__: true, __PK_CITY__: this });
  }

  /* =================== 渲染 =================== */

  /** 把素材按落地点放到格子 (col,row) 的下顶点（即占地右下角 +1） */
  private placeArt(img: Phaser.GameObjects.Image, info: ArtInfo, footCol: number, footRow: number) {
    const p = cellToWorld(footCol, footRow, this.origin);
    return img.setOrigin(info.ox, info.oy).setScale(1 / S).setPosition(p.x, p.y);
  }

  private texKey(b: BuildingInstance) { return `${b.buildingId}_t${tierForLevel(b.level)}`; }

  private createView(b: BuildingInstance) {
    const { w, h } = footprintOf(b.buildingId);
    const building = b.busyType === 'build';
    const key = building ? `foundation_${w}` : this.texKey(b);
    const info = building ? ART.overlays[key] : ART.buildings[key];
    const img = this.placeArt(this.add.image(0, 0, key), info, b.col + w, b.row + h).setFlipX(b.flipped && !building);
    const v: BuildingView = { img };
    if (b.busyUntil != null) {
      const sk = `scaffold_${w}`;
      v.scaffold = this.placeArt(this.add.image(0, 0, sk), ART.overlays[sk], b.col + w, b.row + h);
      v.bar = this.add.graphics().setDepth(UI_DEPTH);
      v.label = this.add.text(0, 0, '', { fontFamily: 'sans-serif', fontSize: '15px', fontStyle: 'bold', color: '#fff4d0', stroke: '#2e1b0b', strokeThickness: 4, resolution: 2 })
        .setOrigin(0.5, 1).setDepth(UI_DEPTH);
    } else if (ART.buildings[key]?.smoke) {
      const [dx, dy] = ART.buildings[key].smoke!;
      v.smoke = this.add.particles(img.x + (b.flipped ? -dx : dx), img.y + dy, 'puff', {
        lifespan: 2400, speedY: { min: -22, max: -14 }, speedX: { min: -4, max: 8 }, scale: { start: 0.35, end: 1.1 },
        alpha: { start: 0.55, end: 0 }, frequency: 700, quantity: 1, tint: 0xd8d8d8,
      }).setDepth(UI_DEPTH - 10);
    }
    this.views.set(b.instanceId, v);
    this.sortables.set(b.instanceId, { item: { id: b.instanceId, col: b.col, row: b.row, w, h }, objs: [img, ...(v.scaffold ? [v.scaffold] : [])] });
    this.updateTimers();
  }

  private destroyView(id: string) {
    const v = this.views.get(id);
    if (!v) return;
    v.img.destroy(); v.scaffold?.destroy(); v.bar?.destroy(); v.label?.destroy(); v.smoke?.destroy();
    this.views.delete(id); this.sortables.delete(id);
  }

  private refreshView(id: string, celebrate = false) {
    const b = this.bm.get(id);
    this.destroyView(id);
    if (b) {
      this.createView(b);
      if (celebrate) {
        const img = this.views.get(id)!.img;
        this.tweens.add({ targets: img, scaleY: { from: 0.85 / S, to: 1 / S }, duration: 380, ease: 'Back.Out' });
        this.burst(img.x, img.y - 30);
      }
    }
    this.refreshFlatDecor();
    this.resort();
    if (this.selected === id) this.showSelection(id);
  }

  private burst(x: number, y: number) {
    const e = this.add.particles(x, y, 'puff', { lifespan: 700, speed: { min: 60, max: 140 }, scale: { start: 0.5, end: 0 }, tint: [0xffe08a, 0xffffff], quantity: 14, emitting: false }).setDepth(UI_DEPTH);
    e.explode(14);
    this.time.delayedCall(900, () => e.destroy());
  }

  /** 被建筑覆盖的灌木和花隐藏 */
  private refreshFlatDecor() {
    const map = this.bm.map;
    for (const [k, img] of this.flatDecor) {
      const [c, r] = k.split(',').map(Number);
      img.setVisible(!map.occupant(c, r));
    }
  }

  /** 重新计算遮挡顺序 */
  private resort() {
    const items: SortItem[] = [];
    for (const [id, s] of this.sortables) {
      if (this.mode && id === (this.mode.instanceId ?? '__ghost')) {
        const { w, h } = footprintOf(this.mode.buildingId);
        s.item = { id, col: this.mode.col, row: this.mode.row, w, h };
      }
      items.push(s.item);
    }
    const order = isoSort(items);
    order.forEach((id, i) => {
      const objs = this.sortables.get(id)!.objs;
      objs.forEach((o, k) => (o as unknown as Phaser.GameObjects.Components.Depth).setDepth(i * 2 + k * 0.5));
    });
  }

  private updateTimers() {
    const now = Date.now();
    for (const [id, v] of this.views) {
      if (!v.bar || !v.label) continue;
      const b = this.bm.get(id);
      if (!b || b.busyUntil == null) continue;
      const p = this.bm.progress(b, now) ?? 0;
      const top = v.img.y - v.img.displayHeight * v.img.originY - 14;
      const x = v.img.x, W = 84;
      v.bar.clear();
      v.bar.fillStyle(0x2e1b0b, 0.9).fillRoundedRect(x - W / 2 - 3, top - 3, W + 6, 14, 6);
      v.bar.fillStyle(0x8fd16a, 1).fillRoundedRect(x - W / 2, top, Math.max(6, W * p), 8, 4);
      const sec = Math.max(0, Math.ceil((b.busyUntil - now) / 1000));
      v.label.setPosition(x, top - 4).setText(`${b.busyType === 'upgrade' ? '升级中' : '建造中'} ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);
    }
  }

  /* =================== 选中 =================== */

  private hl(i: number) {
    while (this.hlPool.length <= i) this.hlPool.push(this.add.image(0, 0, 'hl_sel').setDepth(-400));
    return this.hlPool[i];
  }
  private clearHL() { this.hlPool.forEach((h) => h.setVisible(false)); }

  private showCells(cells: Array<{ col: number; row: number; ok?: boolean }>, key?: string) {
    this.clearHL();
    cells.forEach((c, i) => {
      const k = key ?? (c.ok ? 'hl_ok' : 'hl_bad');
      this.placeArt(this.hl(i).setTexture(k).setVisible(true), ART.tiles[k], c.col + 1, c.row + 1).setDepth(-400);
    });
  }

  private showSelection(id: string) {
    const b = this.bm.get(id);
    if (!b) return;
    const { w, h } = footprintOf(b.buildingId);
    const cells = [];
    for (let r = b.row; r < b.row + h; r++) for (let c = b.col; c < b.col + w; c++) cells.push({ col: c, row: r });
    this.showCells(cells, 'hl_sel');
  }

  select(id: string | null) {
    if (this.mode) return;
    this.selected = id;
    if (id) {
      this.showSelection(id);
      const img = this.views.get(id)?.img;
      if (img) this.tweens.add({ targets: img, scaleY: { from: 0.94 / S, to: 1 / S }, duration: 260, ease: 'Back.Out' });
    } else this.clearHL();
    this.gm.bus.emit('city.select', { instanceId: id });
  }

  /** 世界坐标命中测试：先看格子占用，再按从前到后检查建筑图像的不透明像素（高建筑点上半部也能选中） */
  private hitTest(wx: number, wy: number): string | null {
    const cell = worldToCell(wx, wy, this.origin);
    const occ = this.bm.map.occupant(cell.col, cell.row);
    const candidates = [...this.views.entries()].sort((a, b) => b[1].img.depth - a[1].img.depth);
    for (const [id, v] of candidates) {
      const img = v.img;
      const bounds = img.getBounds();
      if (!bounds.contains(wx, wy)) continue;
      let lx = (wx - bounds.x) / img.scaleX;
      const ly = (wy - bounds.y) / img.scaleY;
      if (img.flipX) lx = img.width - lx;
      const a = this.textures.getPixelAlpha(Math.floor(lx), Math.floor(ly), img.texture.key);
      if (a != null && a > 60) return id;
    }
    return occ;
  }

  private onTap(wx: number, wy: number) {
    if (this.mode) {
      // 移动模式下轻点地图：把建筑移到该处
      const f = worldToCellFloat(wx, wy, this.origin);
      const { w, h } = footprintOf(this.mode.buildingId);
      this.setModePos(Math.round(f.col - w / 2), Math.round(f.row - h / 2));
      return;
    }
    const id = this.hitTest(wx, wy);
    this.select(id === this.selected ? null : id);
  }

  /** 长按建筑：进入移动模式，并让这根手指直接拖动建筑 */
  private onLongPress(wx: number, wy: number): boolean {
    if (this.mode) return false;
    const id = this.hitTest(wx, wy);
    if (!id) return false;
    this.select(id);
    this.startMove(id);
    if (navigator.vibrate) try { navigator.vibrate(15); } catch { /* 不支持时忽略 */ }
    return this.claimDrag(wx, wy) || true;
  }

  /* =================== 移动 / 放置模式 =================== */

  startMove(id: string) {
    const b = this.bm.get(id);
    if (!b || this.mode) return;
    const v = this.views.get(id)!;
    this.mode = { kind: 'move', buildingId: b.buildingId, instanceId: id, col: b.col, row: b.row, flipped: b.flipped, orig: { col: b.col, row: b.row, flipped: b.flipped }, img: v.img, grab: { dc: 0, dr: 0 }, valid: true };
    v.img.setAlpha(0.85); v.scaffold?.setAlpha(0.6); v.smoke?.stop();
    this.setModePos(b.col, b.row);
  }

  startPlace(buildingId: string) {
    if (this.mode) this.cancelMode();
    this.select(null);
    const { w, h } = footprintOf(buildingId);
    const cam = this.cameras.main;
    const c = worldToCellFloat(cam.midPoint.x, cam.midPoint.y + 40, this.origin);
    const spot = this.bm.map.findFreeSpot(w, h, Math.round(c.col - w / 2), Math.round(c.row - h / 2)) ?? { col: Math.round(c.col), row: Math.round(c.row) };
    const key = `${buildingId}_t1`;
    const img = this.placeArt(this.add.image(0, 0, key), ART.buildings[key], spot.col + w, spot.row + h).setAlpha(0.85);
    this.sortables.set('__ghost', { item: { id: '__ghost', col: spot.col, row: spot.row, w, h }, objs: [img] });
    this.mode = { kind: 'place', buildingId, col: spot.col, row: spot.row, flipped: false, img, grab: { dc: 0, dr: 0 }, valid: true };
    this.setModePos(spot.col, spot.row);
    this.cameras.main.pan(img.x, img.y - 60, 300, 'Sine.easeOut');
  }

  private setModePos(col: number, row: number) {
    const m = this.mode;
    if (!m) return;
    const { w, h } = footprintOf(m.buildingId);
    const map = this.bm.map;
    col = Phaser.Math.Clamp(col, -w + 1, map.cols - 1);
    row = Phaser.Math.Clamp(row, -h + 1, map.rows - 1);
    m.col = col; m.row = row;
    const p = cellToWorld(col + w, row + h, this.origin);
    m.img.setPosition(p.x, p.y).setFlipX(m.flipped);
    if (m.instanceId) {
      const v = this.views.get(m.instanceId)!;
      v.scaffold?.setPosition(p.x, p.y);
    }
    const chk = map.check(w, h, col, row, m.instanceId);
    m.valid = chk.ok;
    m.img.setTint(chk.ok ? 0xffffff : 0xff9a8a);
    this.showCells(chk.cells);
    this.resort();
    this.emitMode();
  }

  private emitMode() {
    const m = this.mode;
    this.gm.bus.emit('city.mode', m
      ? { active: true, kind: m.kind, valid: m.valid, buildingId: m.buildingId, flippable: true }
      : { active: false });
  }

  private claimDrag(wx: number, wy: number): boolean {
    const m = this.mode;
    if (!m) return false;
    const f = worldToCellFloat(wx, wy, this.origin);
    const { w, h } = footprintOf(m.buildingId);
    const inFoot = f.col >= m.col - 0.5 && f.col <= m.col + w + 0.5 && f.row >= m.row - 0.5 && f.row <= m.row + h + 0.5;
    const inImg = m.img.getBounds().contains(wx, wy);
    if (!inFoot && !inImg) return false;
    m.grab = inFoot ? { dc: Math.floor(f.col) - m.col, dr: Math.floor(f.row) - m.row } : { dc: Math.floor(w / 2), dr: Math.floor(h / 2) };
    m.grab.dc = Phaser.Math.Clamp(m.grab.dc, 0, w - 1); m.grab.dr = Phaser.Math.Clamp(m.grab.dr, 0, h - 1);
    return true;
  }

  private onDragMove(wx: number, wy: number) {
    const m = this.mode;
    if (!m) return;
    // 手指位置略微上移，避免手指挡住建筑
    const c = worldToCell(wx, wy + 20, this.origin);
    const col = c.col - m.grab.dc, row = c.row - m.grab.dr;
    if (col !== m.col || row !== m.row) this.setModePos(col, row);
  }

  flipMode() {
    const m = this.mode;
    if (!m) return;
    m.flipped = !m.flipped;
    m.img.setFlipX(m.flipped);
    this.emitMode();
  }

  /** 确认放置/移动。返回错误信息（成功返回 null） */
  confirmMode(): string | null {
    const m = this.mode;
    if (!m) return null;
    if (!m.valid) return '这里不能放置建筑';
    try {
      if (m.kind === 'move') {
        this.bm.move(m.instanceId!, m.col, m.row, m.flipped);
        this.endMode();
        this.refreshView(m.instanceId!);
        this.select(m.instanceId!);
      } else {
        const b = this.bm.placeNew(m.buildingId, m.col, m.row, m.flipped);
        this.endMode();
        this.refreshView(b.instanceId);
        this.burst(cellToWorld(b.col + footprintOf(b.buildingId).w, b.row + footprintOf(b.buildingId).h, this.origin).x, cellToWorld(b.col, b.row + 2, this.origin).y);
      }
      return null;
    } catch (e) {
      return e instanceof BuildError ? e.message : String((e as Error).message);
    }
  }

  cancelMode() {
    const m = this.mode;
    if (!m) return;
    if (m.kind === 'move') {
      const id = m.instanceId!;
      this.endMode();
      this.refreshView(id);
      this.select(id);
    } else this.endMode();
  }

  private endMode() {
    const m = this.mode;
    if (!m) return;
    if (m.kind === 'place') { m.img.destroy(); this.sortables.delete('__ghost'); }
    this.mode = null;
    this.clearHL();
    this.resort();
    this.emitMode();
  }

  get inMode() { return !!this.mode; }

  refreshBuilding(id: string) { this.refreshView(id); }

  /** 生产状态：只有在实际生产（有产出）的建筑烟囱才冒烟 */
  private updateSmoke() {
    const s = this.gm.state;
    if (!s) return;
    for (const [id, v] of this.views) {
      if (!v.smoke) continue;
      const b = this.bm.get(id);
      if (!b) continue;
      const out = buildingOutput(s, b);
      const producing = !out.paused && (out.type ? out.perHour > 0 && out.workers > 0 : true);
      if (producing && !v.smoke.emitting) v.smoke.start();
      else if (!producing && v.smoke.emitting) v.smoke.stop();
    }
  }

  removeSelected(): string | null {
    const id = this.selected;
    if (!id) return null;
    try {
      const b = this.bm.get(id)!;
      const p = cellToWorld(b.col + footprintOf(b.buildingId).w / 2, b.row + footprintOf(b.buildingId).h / 2, this.origin);
      this.bm.remove(id);
      this.destroyView(id);
      this.burst(p.x, p.y);
      this.select(null);
      this.refreshFlatDecor();
      this.resort();
      return null;
    } catch (e) { return (e as Error).message; }
  }

  /** 测试辅助：格子中心对应的屏幕坐标 */
  cellToScreen(col: number, row: number) {
    const p = cellToWorld(col + 0.5, row + 0.5, this.origin);
    const cam = this.cameras.main;
    // 直接由 scroll/zoom 计算（worldView 要到下一帧渲染时才更新）
    const vx = cam.scrollX + cam.width / 2 - cam.width / (2 * cam.zoom);
    const vy = cam.scrollY + cam.height / 2 - cam.height / (2 * cam.zoom);
    return toCss({ x: (p.x - vx) * cam.zoom, y: (p.y - vy) * cam.zoom });
  }

  /** 测试辅助：相机对准某格 */
  centerOnCell(col: number, row: number) {
    const p = cellToWorld(col + 0.5, row + 0.5, this.origin);
    this.cameras.main.panEffect.reset();
    this.cameras.main.centerOn(p.x, p.y);
  }

  buildingName(id: string) { const b = this.bm.get(id); return b ? getBuildingDef(b.buildingId).building_name : ''; }
}
