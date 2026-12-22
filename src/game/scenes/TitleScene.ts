import Phaser from 'phaser';
import { cellToWorld, depthFor } from '@/game/utils/IsoMath';
import { cssCamera, RES } from '@/game/utils/Resolution';

/**
 * 开始画面背景：黄昏天空 + 等距小岛 + 城堡剪影 + 飘动的云。菜单按钮由 DOM 层（TitleScreen）提供。
 */
export class TitleScene extends Phaser.Scene {
  private clouds: Phaser.GameObjects.Ellipse[] = [];
  constructor() { super('Title'); }

  create() {
    this.clouds = [];
    const { width, height } = cssCamera(this);
    this.cameras.main.setBackgroundColor('#20304a');

    // 天空渐变
    const sky = this.add.graphics();
    const bands = 24;
    for (let i = 0; i < bands; i++) {
      const c = Phaser.Display.Color.Interpolate.ColorWithColor(
        Phaser.Display.Color.ValueToColor(0x2a3d66), Phaser.Display.Color.ValueToColor(0xf3b06b), bands - 1, i);
      sky.fillStyle(Phaser.Display.Color.GetColor(c.r, c.g, c.b)).fillRect(0, (height * 0.75 * i) / bands, width, height * 0.75 / bands + 1);
    }
    sky.fillStyle(0xf3b06b).fillRect(0, height * 0.75, width, height * 0.25);
    this.add.circle(width * 0.72, height * 0.33, Math.min(width, height) * 0.09, 0xffe3a0, 0.9);

    for (let i = 0; i < 5; i++) {
      const e = this.add.ellipse(Math.random() * width, height * (0.12 + Math.random() * 0.3), 120 + Math.random() * 80, 26 + Math.random() * 10, 0xffffff, 0.35);
      e.setData('v', 6 + Math.random() * 10);
      this.clouds.push(e);
    }

    // 等距小岛
    const island = this.add.container(width / 2, height * 0.56);
    const s = Math.min(width / 900, 0.75);
    island.setScale(s);
    const N = 7;
    const g = this.add.graphics();
    island.add(g);
    const o = { originX: 0, originY: -N * 32 };
    // 岛屿侧面（泥土）
    const L = cellToWorld(0, N, o), R = cellToWorld(N, 0, o), B = cellToWorld(N, N, o);
    g.fillStyle(0x6b4220).fillPoints([new Phaser.Math.Vector2(L.x, L.y), new Phaser.Math.Vector2(B.x, B.y), new Phaser.Math.Vector2(B.x, B.y + 70), new Phaser.Math.Vector2(L.x, L.y + 70)], true);
    g.fillStyle(0x4a2d14).fillPoints([new Phaser.Math.Vector2(B.x, B.y), new Phaser.Math.Vector2(R.x, R.y), new Phaser.Math.Vector2(R.x, R.y + 70), new Phaser.Math.Vector2(B.x, B.y + 70)], true);
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const p = cellToWorld(c, r, o);
      const pts = [new Phaser.Math.Vector2(p.x, p.y), new Phaser.Math.Vector2(p.x + 64, p.y + 32), new Phaser.Math.Vector2(p.x, p.y + 64), new Phaser.Math.Vector2(p.x - 64, p.y + 32)];
      g.fillStyle((c + r) % 2 ? 0x7fbf4d : 0x86c653).fillPoints(pts, true);
      g.lineStyle(2, 0x5f9a37).strokePoints(pts, true);
    }
    // 树木
    const trees: Array<[number, number]> = [[0, 0], [1, 0], [0, 1], [6, 1], [5, 0], [0, 5], [6, 6], [1, 6]];
    for (const [c, r] of trees) {
      const p = cellToWorld(c + 0.5, r + 0.5, o);
      const t = this.add.graphics();
      t.fillStyle(0x000000, 0.2).fillEllipse(0, 0, 50, 18);
      t.fillStyle(0x6b4220).fillRect(-5, -30, 10, 30);
      t.fillStyle(0x2f7a2f).fillCircle(0, -52, 28).fillStyle(0x3f9a3a).fillCircle(-8, -60, 18);
      t.setPosition(p.x, p.y).setDepth(depthFor(p.y, p.x));
      island.add(t);
    }
    // 城堡剪影
    const cp = cellToWorld(4, 4, o);
    const castle = this.add.graphics();
    castle.fillStyle(0x000000, 0.25).fillEllipse(0, 6, 220, 60);
    castle.fillStyle(0x9ea3af).fillRect(-80, -150, 160, 150);
    castle.fillStyle(0x8c919c).fillRect(-110, -200, 50, 200).fillRect(60, -200, 50, 200);
    castle.fillStyle(0xc2433a).fillTriangle(-120, -198, -50, -198, -85, -270).fillTriangle(50, -198, 120, -198, 85, -270);
    castle.fillStyle(0x9ea3af);
    for (let i = 0; i < 5; i++) castle.fillRect(-78 + i * 34, -170, 22, 22);
    castle.fillStyle(0x4a2d14).fillRoundedRect(-24, -70, 48, 70, { tl: 24, tr: 24, bl: 0, br: 0 });
    castle.fillStyle(0xffd773).fillRect(-95, -150, 16, 22).fillRect(78, -150, 16, 22);
    castle.lineStyle(4, 0xe8c66a).lineBetween(-85, -270, -85, -310);
    castle.fillStyle(0xe8c66a).fillTriangle(-85, -310, -45, -298, -85, -286);
    castle.setPosition(cp.x, cp.y).setDepth(depthFor(cp.y, cp.x));
    island.add(castle);
    island.sort('depth');
    this.tweens.add({ targets: island, y: island.y - 8, duration: 2600, yoyo: true, repeat: -1, ease: 'Sine.InOut' });

    this.scale.on('resize', this.onResize, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.onResize, this));
  }

  private onResize() { this.scene.restart(); }

  update(_t: number, dt: number) {
    const w = this.scale.width / RES;
    for (const c of this.clouds) {
      c.x += (c.getData('v') as number) * dt / 1000;
      if (c.x - c.width / 2 > w) c.x = -c.width / 2;
    }
  }
}
