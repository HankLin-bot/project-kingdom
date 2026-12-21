import Phaser from 'phaser';
import { attachCameraControls } from '@/game/utils/CameraControls';

/**
 * 世界地图占位场景（Phase 7 实现探索、资源点、派遣）。
 * Phase 1 用于验证场景切换、HUD 切换和相机手势在多个场景中通用。
 */
export class WorldMapScene extends Phaser.Scene {
  constructor() { super('WorldMap'); }

  create() {
    const W = 2400, H = 2400;
    this.cameras.main.setBackgroundColor('#2a5d8a');
    const g = this.add.graphics();
    // 程序化大陆轮廓
    const rnd = new Phaser.Math.RandomDataGenerator(['kingdom']);
    g.fillStyle(0xd9c48f);
    const pts: Phaser.Math.Vector2[] = [];
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const r = 850 + rnd.between(-120, 120);
      pts.push(new Phaser.Math.Vector2(W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r * 0.8));
    }
    g.fillPoints(pts, true);
    g.fillStyle(0x8fbf5d);
    g.fillPoints(pts.map((p) => new Phaser.Math.Vector2(W / 2 + (p.x - W / 2) * 0.92, H / 2 + (p.y - H / 2) * 0.92)), true);
    // 山脉与森林
    for (let i = 0; i < 40; i++) {
      const x = W / 2 + rnd.between(-650, 650), y = H / 2 + rnd.between(-500, 500);
      if (rnd.frac() < 0.4) { g.fillStyle(0x8a8f99).fillTriangle(x - 40, y + 20, x + 40, y + 20, x, y - 50); g.fillStyle(0xffffff).fillTriangle(x - 12, y - 22, x + 12, y - 22, x, y - 50); }
      else { g.fillStyle(0x3f8a3a).fillCircle(x, y, 22).fillCircle(x + 20, y + 8, 18); }
    }
    // 主城标记
    g.fillStyle(0xc2433a).fillCircle(W / 2, H / 2, 34).lineStyle(6, 0xffe08a).strokeCircle(W / 2, H / 2, 34);
    this.add.text(W / 2, H / 2 + 52, '我的王国', { fontFamily: 'sans-serif', fontSize: '28px', color: '#fff4d0', stroke: '#2e1b0b', strokeThickness: 6 }).setOrigin(0.5, 0);
    // 迷雾（未开放区域）
    g.fillStyle(0x1d2a1a, 0.55).fillRect(0, 0, W, H * 0.25).fillRect(0, H * 0.75, W, H * 0.25);
    this.add.text(W / 2, H * 0.2, '迷雾区域 · 世界探索将在后续版本开放', { fontFamily: 'sans-serif', fontSize: '30px', color: '#fff4d0', stroke: '#000', strokeThickness: 6 }).setOrigin(0.5);

    attachCameraControls(this, { bounds: new Phaser.Geom.Rectangle(0, 0, W, H), minZoom: 0.3, maxZoom: 1.5, startZoom: 0.6, center: { x: W / 2, y: H / 2 } });
  }
}
