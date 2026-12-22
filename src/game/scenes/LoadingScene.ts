import Phaser from 'phaser';
import { SFX, MUSIC } from '@/game/audio/AudioManager';
import { cssCamera } from '@/game/utils/Resolution';
import { TILE_W, TILE_H } from '@/game/utils/IsoMath';
import art from '@/data/art/manifest.json';
import battleArt from '@/data/art/battle_manifest.json';

const ICONS = ['res_wood', 'res_food', 'res_stone', 'res_iron', 'res_gold', 'res_gem',
  'nav_build', 'nav_hero', 'nav_world', 'nav_tech', 'nav_quest', 'nav_city', 'ui_gear', 'ui_gift', 'ui_people', 'ui_clock'];

/**
 * 加载场景：加载素材并显示真实进度；完成后触发 'loading.done'，由 App 决定进入开始画面。
 */
export class LoadingScene extends Phaser.Scene {
  constructor() { super('Loading'); }

  preload() {
    const { width, height } = cssCamera(this);
    const barW = Math.min(280, width * 0.7);
    this.cameras.main.setBackgroundColor('#1d2a1a');
    this.add.text(width / 2, height / 2 - 48, '王国物语', { fontFamily: 'sans-serif', fontSize: '32px', fontStyle: 'bold', color: '#fff4d0', stroke: '#2e1b0b', strokeThickness: 6 }).setOrigin(0.5);
    this.add.rectangle(width / 2, height / 2, barW, 18, 0x3a2714).setStrokeStyle(3, 0x2e1b0b);
    const bar = this.add.rectangle(width / 2 - barW / 2 + 3, height / 2, 0, 12, 0x8fd16a).setOrigin(0, 0.5);
    const pct = this.add.text(width / 2, height / 2 + 26, '0%', { fontFamily: 'sans-serif', fontSize: '14px', color: '#e8d3a6' }).setOrigin(0.5);
    this.load.on('progress', (p: number) => { bar.width = (barW - 6) * p; pct.setText(`${Math.round(p * 100)}%`); });
    this.load.on('loaderror', (f: Phaser.Loader.File) => console.error('[Loading] 素材加载失败', f.key, f.src));

    for (const k of [...SFX, ...MUSIC]) this.load.audio(k, `assets/audio/${k}.ogg`);
    for (const k of ICONS) this.load.image(k, `assets/icons/${k}.png`);
    for (const k of Object.keys(art.buildings)) this.load.image(k, `assets/buildings/${k}.png`);
    for (const k of Object.keys(art.overlays)) this.load.image(k, `assets/buildings/${k}.png`);
    for (const k of Object.keys(art.tiles)) this.load.image(k, `assets/maps/${k}.png`);
    for (const k of Object.keys(art.decor)) this.load.image(k, `assets/maps/${k}.png`);
    for (const [k, v] of Object.entries(battleArt.enemies)) this.load.spritesheet(`enemy_${k}`, `assets/enemies/${k}.png`, { frameWidth: v.frameWidth, frameHeight: v.frameHeight });
    for (const [k, v] of Object.entries(battleArt.heroes)) this.load.spritesheet(`hero_${k}`, `assets/heroes/${k}.png`, { frameWidth: v.frameWidth, frameHeight: v.frameHeight });
    for (const k of ['res_wood', 'res_food', 'res_stone', 'res_iron', 'res_gold', 'monster', 'rebel', 'elite', 'boss', 'ruins', 'spring', 'bones', 'home']) this.load.image(`w_${k}`, `assets/world/${k}.png`);
    for (const [k, v] of Object.entries(battleArt.soldiers)) this.load.spritesheet(`soldier_${k}`, `assets/soldiers/${k}.png`, { frameWidth: v.frameWidth, frameHeight: v.frameHeight });
    for (const k of Object.keys(battleArt.towers)) this.load.image(k, `assets/towers/${k}.png`);
    for (const k of Object.keys(battleArt.markers)) this.load.image(k, `assets/towers/${k}.png`);
  }

  create() {
    this.makeTileTexture('tile_grass', 0x7fbf4d, 0x5f9a37);
    this.makeTileTexture('tile_grass2', 0x86c653, 0x64a03b);
    this.makeTileTexture('tile_highlight', 0xfff2a8, 0xffd84a, 0.55);
    // 烟雾粒子
    if (!this.textures.exists('puff')) {
      const g = this.make.graphics({ x: 0, y: 0 }, false);
      for (let r = 16; r > 0; r -= 2) g.fillStyle(0xffffff, 0.08).fillCircle(16, 16, r);
      g.generateTexture('puff', 32, 32); g.destroy();
    }
    this.makeProjectiles();
    this.game.events.emit('loading.done');
  }

  /** 弹道贴图（程序生成） */
  private makeProjectiles() {
    const mk = (key: string, w: number, h: number, draw: (g: Phaser.GameObjects.Graphics) => void) => {
      if (this.textures.exists(key)) return;
      const g = this.make.graphics({ x: 0, y: 0 }, false);
      draw(g); g.generateTexture(key, w, h); g.destroy();
    };
    mk('pj_arrow', 26, 6, (g) => { g.fillStyle(0x6b4220).fillRect(2, 2, 18, 2); g.fillStyle(0xd8dde4).fillTriangle(18, 0, 26, 3, 18, 6); g.fillStyle(0xf2ead0).fillTriangle(0, 0, 6, 3, 0, 6); });
    mk('pj_bolt', 36, 8, (g) => { g.fillStyle(0x4a2d14).fillRect(2, 2, 26, 4); g.fillStyle(0xcfd4dc).fillTriangle(26, 0, 36, 4, 26, 8); g.fillStyle(0xc2433a).fillTriangle(0, 0, 8, 4, 0, 8); });
    mk('pj_ball', 16, 16, (g) => { g.fillStyle(0x1a1a1e).fillCircle(8, 8, 7); g.fillStyle(0x6a6a74).fillCircle(5, 5, 2.5); });
    mk('pj_magic', 28, 28, (g) => { for (let r = 14; r > 0; r -= 2) g.fillStyle(0xb890ff, 0.12).fillCircle(14, 14, r); g.fillStyle(0xffffff, 0.9).fillCircle(14, 14, 4); });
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
