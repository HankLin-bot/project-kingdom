import Phaser from 'phaser';
import { GameManager } from '@/game/managers/GameManager';
import { cellToWorld, depthFor, mapBounds, worldToCell, type IsoOrigin } from '@/game/utils/IsoMath';
import { attachCameraControls } from '@/game/utils/CameraControls';

export const CITY_COLS = 20;
export const CITY_ROWS = 20;

/**
 * 主城场景。Phase 1：等距地块、临时城堡、相机手势、点击选格。
 * 建筑摆放、操作面板等在 Phase 2 实现。
 */
export class MainCityScene extends Phaser.Scene {
  private origin: IsoOrigin = { originX: 0, originY: 0 };
  private highlight!: Phaser.GameObjects.Image;

  constructor() { super('MainCity'); }

  create() {
    const gm = GameManager.instance;
    const state = gm.state!;

    for (let r = 0; r < CITY_ROWS; r++) {
      for (let c = 0; c < CITY_COLS; c++) {
        const p = cellToWorld(c, r, this.origin);
        this.add.image(p.x, p.y, (c + r) % 2 ? 'tile_grass' : 'tile_grass2').setOrigin(0.5, 0).setDepth(-1);
      }
    }
    this.highlight = this.add.image(0, 0, 'tile_highlight').setOrigin(0.5, 0).setVisible(false).setDepth(0);

    // 临时城堡（正式素材 Phase 2）
    for (const b of state.buildings) {
      const foot = cellToWorld(b.col + 1, b.row + 1, this.origin);
      const g = this.add.graphics();
      g.fillStyle(0x000000, 0.2).fillEllipse(0, 0, 150, 40);
      g.fillStyle(0x9ea3af).fillRect(-50, -100, 100, 100);
      g.fillStyle(0x8c919c).fillRect(-70, -130, 32, 130).fillRect(38, -130, 32, 130);
      g.fillStyle(0xc2433a).fillTriangle(-76, -128, -32, -128, -54, -175).fillTriangle(32, -128, 76, -128, 54, -175);
      g.fillStyle(0x4a2d14).fillRoundedRect(-15, -44, 30, 44, { tl: 15, tr: 15, bl: 0, br: 0 });
      g.setPosition(foot.x, foot.y).setDepth(depthFor(foot.y, foot.x));
    }

    const b = mapBounds(CITY_COLS, CITY_ROWS, this.origin);
    this.cameras.main.setBackgroundColor('#2c4a2a');
    attachCameraControls(this, {
      bounds: new Phaser.Geom.Rectangle(b.x - 300, b.y - 400, b.width + 600, b.height + 800),
      minZoom: 0.4, maxZoom: 1.6, startZoom: 0.8,
      center: cellToWorld(10, 10, this.origin),
      onTap: (x, y) => this.onTap(x, y),
    });

    gm.bus.emit('game.ready');
    (window as any).__PK_READY__ = true; // e2e 测试用
  }

  private onTap(x: number, y: number) {
    const cell = worldToCell(x, y, this.origin);
    if (cell.col < 0 || cell.row < 0 || cell.col >= CITY_COLS || cell.row >= CITY_ROWS) {
      this.highlight.setVisible(false);
      return;
    }
    const tp = cellToWorld(cell.col, cell.row, this.origin);
    this.highlight.setPosition(tp.x, tp.y).setVisible(true);
    this.events.emit('cell.tapped', cell);
  }
}
