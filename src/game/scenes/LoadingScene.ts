import Phaser from 'phaser';
import { TILE_W, TILE_H } from '@/game/utils/IsoMath';

/**
 * 加载场景：显示进度条并加载素材。
 * Phase 0 尚无正式美术，用程序生成的临时地块纹理验证渲染管线；
 * Phase 2 起由 ASSET_MANIFEST 中的正式素材替换（文件名保持 key 不变）。
 */
export class LoadingScene extends Phaser.Scene {
  constructor() { super('Loading'); }

  preload() {
    const { width, height } = this.scale;
    const barW = Math.min(280, width * 0.7);
    const bg = this.add.rectangle(width / 2, height / 2, barW, 16, 0x000000, 0.4).setStrokeStyle(2, 0xe8c66a);
    const bar = this.add.rectangle(width / 2 - barW / 2 + 2, height / 2, 0, 12, 0xe8c66a).setOrigin(0, 0.5);
    this.add.text(width / 2, height / 2 - 40, '王国物语', { fontFamily: 'sans-serif', fontSize: '28px', color: '#f5e6b8', stroke: '#3b2a12', strokeThickness: 5 }).setOrigin(0.5);
    this.load.on('progress', (p: number) => { bar.width = (barW - 4) * p; });
    this.load.on('complete', () => { bg.destroy(); bar.destroy(); });
    // 正式素材在此处 this.load.image(...)
  }

  create() {
    this.makeTileTexture('tile_grass', 0x7fbf4d, 0x5f9a37);
    this.makeTileTexture('tile_grass2', 0x86c653, 0x64a03b);
    this.makeTileTexture('tile_highlight', 0xfff2a8, 0xffd84a, 0.55);
    this.scene.start('MainCity');
  }

  private makeTileTexture(key: string, fill: number, edge: number, alpha = 1) {
    if (this.textures.exists(key)) return;
    const g = this.make.graphics({ x: 0, y: 0 }, false);
    const pts = [new Phaser.Math.Vector2(TILE_W / 2, 0), new Phaser.Math.Vector2(TILE_W, TILE_H / 2),
      new Phaser.Math.Vector2(TILE_W / 2, TILE_H), new Phaser.Math.Vector2(0, TILE_H / 2)];
    g.fillStyle(fill, alpha).fillPoints(pts, true);
    g.lineStyle(2, edge, alpha).strokePoints(pts, true);
    g.generateTexture(key, TILE_W, TILE_H);
    g.destroy();
  }
}
