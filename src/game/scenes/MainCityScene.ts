import Phaser from 'phaser';
import { GameManager } from '@/game/managers/GameManager';
import { TILE_H, cellToWorld, depthFor, mapBounds, worldToCell, type IsoOrigin } from '@/game/utils/IsoMath';

const COLS = 20;
const ROWS = 20;
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 1.6;

/**
 * Phase 0 主城骨架：验证等距渲染、坐标反向映射、单指拖动、双指缩放、点击选格和存档读写。
 * 建筑、资源、UI 面板在 Phase 1–3 实现。
 */
export class MainCityScene extends Phaser.Scene {
  private origin: IsoOrigin = { originX: 0, originY: 0 };
  private highlight!: Phaser.GameObjects.Image;
  private info!: Phaser.GameObjects.Text;
  private dragStart: { x: number; y: number; scrollX: number; scrollY: number } | null = null;
  private pinchStartDist = 0;
  private pinchStartZoom = 1;
  private moved = false;

  constructor() { super('MainCity'); }

  create() {
    const gm = GameManager.instance;
    this.origin = { originX: 0, originY: 0 };

    // 地块（按 col+row 顺序添加，深度用 Y-Sorting）
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const p = cellToWorld(c, r, this.origin);
        this.add.image(p.x, p.y, (c + r) % 2 ? 'tile_grass' : 'tile_grass2').setOrigin(0.5, 0).setDepth(-1);
      }
    }
    this.highlight = this.add.image(0, 0, 'tile_highlight').setOrigin(0.5, 0).setVisible(false).setDepth(0);

    // 临时城堡标记（正式素材 Phase 2）
    for (const b of gm.state.buildings) {
      const foot = cellToWorld(b.col + 1, b.row + 1, this.origin); // 2×2 占地最前方顶点
      const g = this.add.graphics();
      g.fillStyle(0x8a8f99).fillRect(-40, -90, 80, 90);
      g.fillStyle(0xb5413a).fillTriangle(-48, -90, 48, -90, 0, -140);
      g.fillStyle(0x3b2a12).fillRect(-12, -36, 24, 36);
      g.setPosition(foot.x, foot.y).setDepth(depthFor(foot.y, foot.x));
    }

    // 相机
    const b = mapBounds(COLS, ROWS, this.origin);
    const cam = this.cameras.main;
    cam.setBackgroundColor('#2c4a2a');
    cam.setBounds(b.x - 200, b.y - 300, b.width + 400, b.height + 600);
    cam.centerOn(0, b.height / 2);
    cam.setZoom(0.8);

    this.info = this.add.text(12, 12, '', {
      fontFamily: 'sans-serif', fontSize: '14px', color: '#fff', backgroundColor: '#00000088', padding: { x: 8, y: 6 },
    }).setScrollFactor(0).setDepth(1e9);
    this.refreshInfo();
    this.events.on('pk:saved', () => this.refreshInfo());

    this.setupInput();
    gm.bus.emit('game.ready');
    (window as any).__PK_READY__ = true; // e2e 测试用
  }

  private refreshInfo(extra = '') {
    const gm = GameManager.instance;
    const r = gm.state.resources;
    this.info.setText(
      `平台: ${gm.platform.platform}  存档: ${gm.lastLoad.status}\n` +
      `木 ${r.wood}  粮 ${r.food}  石 ${r.stone}  铁 ${r.iron}  金 ${r.gold}  宝石 ${r.gem}` + (extra ? `\n${extra}` : ''),
    );
  }

  private setupInput() {
    const cam = this.cameras.main;

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.moved = false;
      this.dragStart = { x: p.x, y: p.y, scrollX: cam.scrollX, scrollY: cam.scrollY };
    });

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const p1 = this.input.pointer1, p2 = this.input.pointer2;
      if (p1.isDown && p2.isDown) {
        // 双指缩放
        const d = Phaser.Math.Distance.Between(p1.x, p1.y, p2.x, p2.y);
        if (this.pinchStartDist === 0) { this.pinchStartDist = d; this.pinchStartZoom = cam.zoom; }
        cam.setZoom(Phaser.Math.Clamp(this.pinchStartZoom * (d / this.pinchStartDist), MIN_ZOOM, MAX_ZOOM));
        this.moved = true;
        this.dragStart = null;
        return;
      }
      if (!p.isDown || !this.dragStart) return;
      const dx = p.x - this.dragStart.x, dy = p.y - this.dragStart.y;
      if (Math.abs(dx) + Math.abs(dy) > 8) this.moved = true;
      if (this.moved) cam.setScroll(this.dragStart.scrollX - dx / cam.zoom, this.dragStart.scrollY - dy / cam.zoom);
    });

    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (!this.input.pointer1.isDown && !this.input.pointer2.isDown) this.pinchStartDist = 0;
      if (!this.moved) this.onTap(p);
      this.dragStart = null;
    });

    // 桌面浏览器滚轮缩放
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      cam.setZoom(Phaser.Math.Clamp(cam.zoom * (dy > 0 ? 0.9 : 1.1), MIN_ZOOM, MAX_ZOOM));
    });
  }

  private onTap(p: Phaser.Input.Pointer) {
    const wp = this.cameras.main.getWorldPoint(p.x, p.y);
    const cell = worldToCell(wp.x, wp.y, this.origin);
    if (cell.col < 0 || cell.row < 0 || cell.col >= COLS || cell.row >= ROWS) {
      this.highlight.setVisible(false);
      return;
    }
    const tp = cellToWorld(cell.col, cell.row, this.origin);
    this.highlight.setPosition(tp.x, tp.y).setVisible(true);
    // Phase 0 存档验证：每次点地块金币 +1 并保存，刷新后应保留
    const gm = GameManager.instance;
    gm.state.resources.gold += 1;
    void gm.saveNow().then(() => this.events.emit('pk:saved'));
    this.refreshInfo(`格子 (${cell.col}, ${cell.row})  y=${Math.round(tp.y + TILE_H / 2)}`);
  }
}
