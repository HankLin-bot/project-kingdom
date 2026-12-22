import Phaser from 'phaser';
import battleArt from '@/data/art/battle_manifest.json';
import { HERO_BY_ID } from '@/game/heroes/data';
import { cssCamera } from '@/game/utils/Resolution';

const SHEET = battleArt.heroes as Record<string, { frameWidth: number; frameHeight: number; ox: number; oy: number }>;

/**
 * 英雄大厅展示场景：石墙大厅背景 + 当前选中英雄的大号形象（呼吸、偶尔挥武器）。
 * 列表、属性、装备等文字界面由 DOM（HeroPanels）提供。
 */
export class HeroScene extends Phaser.Scene {
  private hero: Phaser.GameObjects.Sprite | null = null;
  private glow!: Phaser.GameObjects.Ellipse;
  private current = '';

  constructor() { super('Hero'); }

  private W = 0; private H = 0;

  create(data: { heroId?: string }) {
    const { width, height } = cssCamera(this);
    this.W = width; this.H = height;
    const g = this.add.graphics();
    // 墙
    for (let i = 0; i < 20; i++) {
      const c = Phaser.Display.Color.Interpolate.ColorWithColor(Phaser.Display.Color.ValueToColor(0x2a2230), Phaser.Display.Color.ValueToColor(0x4a3a3a), 19, i);
      g.fillStyle(Phaser.Display.Color.GetColor(c.r, c.g, c.b)).fillRect(0, (height * 0.55 * i) / 20, width, height * 0.55 / 20 + 1);
    }
    g.lineStyle(2, 0x000000, 0.18);
    for (let y = 18; y < height * 0.55; y += 26) {
      g.lineBetween(0, y, width, y);
      for (let x = ((y / 26) % 2) * 30; x < width; x += 60) g.lineBetween(x, y, x, y + 26);
    }
    // 地面与地毯
    g.fillStyle(0x5a4030).fillRect(0, height * 0.55, width, height * 0.45);
    g.fillStyle(0x8a2a2a).fillTriangle(width / 2 - 40, height * 0.55, width / 2 + 40, height * 0.55, width / 2 + 160, height);
    g.fillTriangle(width / 2 - 40, height * 0.55, width / 2 - 160, height, width / 2 + 160, height);
    // 旗帜
    for (const [x, col] of [[width * 0.14, 0x3e6fb0], [width * 0.86, 0xc2433a]] as Array<[number, number]>) {
      g.fillStyle(0x6b4220).fillRect(x - 30, height * 0.06, 60, 6);
      g.fillStyle(col).fillRect(x - 24, height * 0.06 + 6, 48, height * 0.24);
      g.fillTriangle(x - 24, height * 0.3 + 6, x + 24, height * 0.3 + 6, x, height * 0.34);
      g.fillStyle(0xe8b33c).fillCircle(x, height * 0.16, 10);
    }
    // 火把光
    for (const x of [width * 0.3, width * 0.7]) {
      const l = this.add.circle(x, height * 0.2, 30, 0xffb040, 0.25);
      this.tweens.add({ targets: l, alpha: 0.12, scale: 1.2, duration: 400 + Math.random() * 300, yoyo: true, repeat: -1 });
      g.fillStyle(0x6b4220).fillRect(x - 4, height * 0.2, 8, 30);
      g.fillStyle(0xffb040).fillCircle(x, height * 0.2, 7);
    }
    this.glow = this.add.ellipse(width / 2, height * 0.34, 200, 46, 0xffe08a, 0.25);
    this.current = '';
    this.show(data?.heroId ?? 'erin');
    this.game.events.on('hero.select', this.show, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.game.events.off('hero.select', this.show, this));
  }

  show(id: string) {
    if (id === this.current || !SHEET[id]) return;
    this.current = id;
    const width = this.W, height = this.H;
    this.hero?.destroy();
    const info = SHEET[id];
    const baseY = height * 0.34;
    const scale = Math.min(3.2, (height * 0.26) / info.frameHeight * 1.5) / 1.5;
    const s = this.add.sprite(width / 2, baseY, `hero_${id}`, 0).setOrigin(info.ox, info.oy).setScale(scale);
    this.hero = s;
    s.setAlpha(0);
    this.tweens.add({ targets: s, alpha: 1, duration: 200 });
    this.tweens.add({ targets: s, scaleY: scale * 1.025, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    const color = Phaser.Display.Color.HexStringToColor(HERO_BY_ID[id].color).color;
    this.glow.setFillStyle(color, 0.35);
    // 偶尔做出攻击动作
    this.time.addEvent({ delay: 2600, loop: true, callback: () => { if (this.hero === s && s.active) { s.setFrame(4); this.time.delayedCall(300, () => s.active && s.setFrame(0)); } } });
  }
}
