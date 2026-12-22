import Phaser from 'phaser';
import { attachCameraControls } from '@/game/utils/CameraControls';
import { GameManager } from '@/game/managers/GameManager';

/** 关卡节点在世界地图上的位置（世界坐标） */
const NODES: Record<string, [number, number]> = {
  L1: [1180, 1560], L2: [980, 1440], L3: [1180, 1300],
  L4: [1420, 1180], L5: [1580, 1020], L6: [1380, 900], L7: [1160, 800],
  L8: [940, 700], L9: [1120, 560], L10: [1200, 400],
};
/** [名称, 底色中心 x, y, 颜色, 标签 x, y]（标签放在路线旁边，不遮挡关卡节点） */
const REGIONS: Array<[string, number, number, number, number, number]> = [
  ['翡翠平原', 1060, 1500, 0x8fbf5d, 800, 1560], ['暗影森林', 1460, 960, 0x3f7a3a, 1700, 1180], ['赤岩峡谷', 980, 600, 0xc8784a, 760, 470],
];

/**
 * 世界地图：战役关卡路线（Phase 4）。资源点、野怪营地与派遣在 Phase 7 加入。
 */
export class WorldMapScene extends Phaser.Scene {
  constructor() { super('WorldMap'); }

  create() {
    const W = 2400, H = 2000;
    this.cameras.main.setBackgroundColor('#2a5d8a');
    const g = this.add.graphics();
    const rnd = new Phaser.Math.RandomDataGenerator(['kingdom']);
    // 大陆
    const pts: Phaser.Math.Vector2[] = [];
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const r = 760 + rnd.between(-90, 90);
      pts.push(new Phaser.Math.Vector2(W / 2 + Math.cos(a) * r * 0.85, H / 2 + Math.sin(a) * r));
    }
    g.fillStyle(0xd9c48f).fillPoints(pts, true);
    g.fillStyle(0x8fbf5d).fillPoints(pts.map((p) => new Phaser.Math.Vector2(W / 2 + (p.x - W / 2) * 0.93, H / 2 + (p.y - H / 2) * 0.93)), true);
    // 区域底色
    for (const [, x, y, c] of REGIONS) {
      for (let i = 0; i < 6; i++) g.fillStyle(c, 0.35).fillEllipse(x + rnd.between(-90, 90), y + rnd.between(-60, 60), rnd.between(260, 380), rnd.between(160, 240));
    }
    // 山、树
    for (let i = 0; i < 70; i++) {
      const x = W / 2 + rnd.between(-560, 560), y = H / 2 + rnd.between(-640, 640);
      if (y < 760) { g.fillStyle(0xa8643a).fillTriangle(x - 34, y + 18, x + 34, y + 18, x, y - 40); g.fillStyle(0xd88a5a).fillTriangle(x - 4, y + 18, x + 34, y + 18, x, y - 40); }
      else if (y < 1250) { g.fillStyle(0x2f6a2f).fillCircle(x, y, 18).fillCircle(x + 16, y + 8, 14); }
      else if (rnd.frac() < 0.5) { g.fillStyle(0x4f9a3a).fillCircle(x, y, 12); }
    }
    // 王国（起点）
    g.fillStyle(0xc2433a).fillCircle(1200, 1720, 30).lineStyle(6, 0xffe08a).strokeCircle(1200, 1720, 30);
    this.add.text(1200, 1760, '我的王国', { fontFamily: 'sans-serif', fontSize: '26px', fontStyle: 'bold', color: '#fff4d0', stroke: '#2e1b0b', strokeThickness: 6 }).setOrigin(0.5, 0);
    for (const [name, , , , x, y] of REGIONS) {
      this.add.text(x, y, name, { fontFamily: 'sans-serif', fontSize: '30px', fontStyle: 'bold', color: '#fff4d0', stroke: '#2e1b0b', strokeThickness: 7 }).setOrigin(0.5).setAlpha(0.9);
    }

    // 路线
    const gm = GameManager.instance;
    const status = gm.battle.all();
    const route = [[1200, 1720] as [number, number], ...status.map((s) => NODES[s.level.id])];
    const line = this.add.graphics();
    for (let i = 1; i < route.length; i++) {
      const [x0, y0] = route[i - 1], [x1, y1] = route[i];
      const done = i === 1 || status[i - 2]?.stars > 0;
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 22);
      for (let k = 0; k < n; k += 2) {
        const a = k / n, b = Math.min(1, (k + 1) / n);
        line.lineStyle(7, done ? 0xffe08a : 0x6b5a40, done ? 1 : 0.7).lineBetween(x0 + (x1 - x0) * a, y0 + (y1 - y0) * a, x0 + (x1 - x0) * b, y0 + (y1 - y0) * b);
      }
    }
    // 节点
    const nextId = status.find((s) => s.unlocked && s.stars === 0)?.level.id;
    for (const s of status) {
      const [x, y] = NODES[s.level.id];
      const boss = s.level.waves.some((w) => w.groups.some((gr) => gr.enemy === 'boss'));
      const c = this.add.container(x, y);
      const r = boss ? 40 : 32;
      const base = this.add.circle(0, 0, r + 6, 0x2e1b0b);
      const fill = this.add.circle(0, 0, r, !s.unlocked ? 0x7a7268 : s.stars > 0 ? 0xe8b33c : 0xc2433a);
      const txt = this.add.text(0, -2, boss ? '☠' : String(s.level.index), { fontFamily: 'sans-serif', fontSize: boss ? '34px' : '28px', fontStyle: 'bold', color: '#fff', stroke: '#2e1b0b', strokeThickness: 5 }).setOrigin(0.5);
      c.add([base, fill, txt]);
      if (s.unlocked || s.stars) {
        const st = this.add.text(0, r + 14, '★'.repeat(s.stars) + '☆'.repeat(3 - s.stars), { fontFamily: 'sans-serif', fontSize: '22px', color: '#ffd84a', stroke: '#2e1b0b', strokeThickness: 4 }).setOrigin(0.5);
        c.add(st);
      } else {
        c.add(this.add.text(0, r + 14, '🔒', { fontSize: '20px' }).setOrigin(0.5));
      }
      if (s.level.id === nextId) {
        this.tweens.add({ targets: c, scale: 1.12, duration: 600, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
        const flag = this.add.text(0, -r - 26, '▼', { fontSize: '28px', color: '#fff4d0', stroke: '#2e1b0b', strokeThickness: 5 }).setOrigin(0.5);
        c.add(flag);
        this.tweens.add({ targets: flag, y: -r - 36, duration: 500, yoyo: true, repeat: -1 });
      }
      c.setSize((r + 6) * 2, (r + 6) * 2);
      c.setData('levelId', s.level.id);
    }

    const focus = nextId ? NODES[nextId] : NODES.L10;
    attachCameraControls(this, {
      bounds: new Phaser.Geom.Rectangle(200, 100, W - 400, H - 100), minZoom: 0.35, maxZoom: 1.4, startZoom: 0.7,
      center: { x: focus[0], y: focus[1] + 120 },
      onTap: (x, y) => {
        for (const s of status) {
          const [nx, ny] = NODES[s.level.id];
          if (Math.hypot(nx - x, ny - y) < 60) { this.game.events.emit('world.level', s.level.id); return; }
        }
      },
    });
    Object.assign(window as any, { __PK_WORLD__: this });
  }

  /** 测试辅助：关卡节点的屏幕坐标 */
  nodeToScreen(id: string) {
    const [x, y] = NODES[id];
    const cam = this.cameras.main;
    const vx = cam.scrollX + cam.width / 2 - cam.width / (2 * cam.zoom);
    const vy = cam.scrollY + cam.height / 2 - cam.height / (2 * cam.zoom);
    return { x: (x - vx) * cam.zoom, y: (y - vy) * cam.zoom };
  }
  centerOnNode(id: string) { const [x, y] = NODES[id]; this.cameras.main.centerOn(x, y); }
}
