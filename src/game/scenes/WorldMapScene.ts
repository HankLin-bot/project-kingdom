import Phaser from 'phaser';
import { toCss } from '@/game/utils/Resolution';
import { attachCameraControls } from '@/game/utils/CameraControls';
import { GameManager } from '@/game/managers/GameManager';
import { WORLD, isFight, type WorldNodeDef } from '@/game/world/data';
import battleArt from '@/data/art/battle_manifest.json';

/** 据点图标 */
export function nodeIcon(n: WorldNodeDef) {
  if (n.kind === 'resource') return `w_res_${n.resource}`;
  if (n.kind === 'ruins') return n.id === 's2' ? 'w_spring' : n.id === 's3' ? 'w_bones' : 'w_ruins';
  return `w_${n.kind}`;
}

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
 * 世界地图：战役关卡路线 + 区域（未解锁时被迷雾覆盖）+ 据点（资源点、野怪、叛军、精英、首领、特殊区域）+ 行军部队。
 * 据点状态以 WorldManager 为准，每秒刷新倒计时；点击据点发出 'world.node' 事件由界面层处理。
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
    this.add.image(1200, 1700, 'w_home').setScale(1.05).setDepth(1700);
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

    this.createNodes();
    this.createFog();
    this.marchLayer = this.add.graphics().setDepth(2500);
    this.refreshNodes();
    const timer = this.time.addEvent({ delay: 1000, loop: true, callback: () => this.refreshNodes() });
    const off = gm.bus.on('world.changed', () => this.refreshNodes());
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => { off(); timer.remove(); });

    const focus = nextId ? NODES[nextId] : NODES.L10;
    attachCameraControls(this, {
      bounds: new Phaser.Geom.Rectangle(200, 100, W - 400, H - 100), minZoom: 0.35, maxZoom: 1.4, startZoom: 0.7,
      center: { x: focus[0], y: focus[1] + 120 },
      onTap: (x, y) => {
        // 据点优先（图标比关卡节点大）
        let best: string | null = null, bestD = 62;
        for (const n of WORLD.nodes) {
          if (!gm.world.regionUnlocked(n.region)) continue;
          const d = Math.hypot(n.x - x, n.y - 10 - y);
          if (d < bestD) { bestD = d; best = n.id; }
        }
        if (best) { this.game.events.emit('world.node', best); return; }
        for (const s of status) {
          const [nx, ny] = NODES[s.level.id];
          if (Math.hypot(nx - x, ny - y) < 60) { this.game.events.emit('world.level', s.level.id); return; }
        }
      },
    });
    Object.assign(window as any, { __PK_WORLD__: this });
  }

  private nodeViews = new Map<string, { icon: Phaser.GameObjects.Image; label: Phaser.GameObjects.Text; sub: Phaser.GameObjects.Text; bar: Phaser.GameObjects.Graphics }>();
  private fog: Phaser.GameObjects.Container[] = [];
  private marchLayer!: Phaser.GameObjects.Graphics;
  private marchSprites = new Map<string, Phaser.GameObjects.Sprite>();

  private createNodes() {
    for (const v of this.nodeViews.values()) { v.icon.destroy(); v.label.destroy(); v.sub.destroy(); v.bar.destroy(); }
    this.nodeViews.clear();
    for (const n of WORLD.nodes) {
      const icon = this.add.image(n.x, n.y - 10, nodeIcon(n)).setScale(n.kind === 'boss' ? 0.95 : 0.75).setDepth(n.y);
      const color = isFight(n.kind) ? (n.kind === 'boss' ? '#ff8a6a' : n.kind === 'elite' ? '#ffb0ff' : '#ffd0a0') : n.kind === 'ruins' ? '#a8e8ff' : '#fff4d0';
      const label = this.add.text(n.x, n.y + 30, n.name, { fontFamily: 'sans-serif', fontSize: '26px', fontStyle: 'bold', color, stroke: '#2e1b0b', strokeThickness: 5 }).setOrigin(0.5, 0).setDepth(2000);
      const sub = this.add.text(n.x, n.y + 60, '', { fontFamily: 'sans-serif', fontSize: '22px', fontStyle: 'bold', color: '#fff4d0', stroke: '#2e1b0b', strokeThickness: 4 }).setOrigin(0.5, 0).setDepth(2000);
      const bar = this.add.graphics().setDepth(2000);
      this.nodeViews.set(n.id, { icon, label, sub, bar });
    }
  }

  /** 未解锁区域：迷雾 + 解锁条件 */
  private createFog() {
    this.fog.forEach((f) => f.destroy());
    this.fog = [];
    const gm = GameManager.instance;
    const rnd = new Phaser.Math.RandomDataGenerator(['fog']);
    for (const r of WORLD.regions) {
      if (gm.world.regionUnlocked(r.id)) continue;
      const c = this.add.container(0, 0).setDepth(3000);
      const fg = this.add.graphics();
      for (let i = 0; i < 26; i++) {
        const a = rnd.frac() * Math.PI * 2, d = Math.sqrt(rnd.frac());
        fg.fillStyle(i % 3 ? 0x2a3040 : 0x3a4252, 0.9).fillEllipse(r.x + Math.cos(a) * r.rx * d * 0.85, r.y + Math.sin(a) * r.ry * d * 0.85, rnd.between(220, 360), rnd.between(130, 200));
      }
      const t = this.add.text(r.x, r.y, `🔒 ${r.name}\n${gm.world.regionLockReason(r.id)}`, { fontFamily: 'sans-serif', fontSize: '28px', fontStyle: 'bold', color: '#e8e0d0', stroke: '#1a1a22', strokeThickness: 6, align: 'center' }).setOrigin(0.5);
      c.add([fg, t]);
      c.setData('region', r.id);
      this.fog.push(c);
    }
  }

  private regionsSig = '';
  /** 刷新据点状态文字、倒计时与行军部队 */
  refreshNodes() {
    const gm = GameManager.instance;
    if (!gm.world) return;
    const sig = gm.world.w.unlockedRegions.join(',');
    if (sig !== this.regionsSig) { this.regionsSig = sig; this.createFog(); }
    const now = Date.now();
    for (const n of WORLD.nodes) {
      const v = this.nodeViews.get(n.id)!;
      const st = gm.world.status(n.id, now);
      const visible = !st.locked;
      v.icon.setVisible(visible); v.label.setVisible(visible); v.sub.setVisible(visible); v.bar.clear();
      if (!visible) continue;
      const gone = !st.available && !st.marching;
      v.icon.setAlpha(gone ? 0.45 : 1).setTint(gone ? 0x9a9a9a : 0xffffff);
      let sub = '';
      if (st.marching) sub = '⚑ 部队前往中';
      else if (st.respawnIn != null) sub = `${n.kind === 'resource' ? '恢复' : '集结'} ${fmtShort(st.respawnIn)}`;
      else if (!st.available) sub = st.reason ?? '';
      else if (isFight(n.kind)) sub = `战力 ${n.power}`;
      else if (n.kind === 'ruins') sub = '可探索';
      v.sub.setText(sub);
      if (n.kind === 'resource' && st.available && n.amount) {
        const k = (st.remaining ?? 0) / n.amount;
        v.bar.fillStyle(0x1a0f06, 0.85).fillRect(n.x - 40, n.y + 62, 80, 11);
        v.bar.fillStyle(0x8fd16a).fillRect(n.x - 39, n.y + 63, 78 * k, 9);
        v.sub.setText('');
      }
    }
    this.drawMarches(now);
  }

  private drawMarches(now: number) {
    const gm = GameManager.instance;
    const g = this.marchLayer;
    g.clear();
    const alive = new Set<string>();
    for (const m of gm.world.marches) {
      const n = WORLD.nodes.find((x) => x.id === m.target)!;
      // 虚线路径
      const L = Math.hypot(n.x - WORLD.home.x, n.y - WORLD.home.y), steps = Math.floor(L / 24);
      for (let i = 0; i < steps; i += 2) {
        const a = i / steps, b = (i + 1) / steps;
        g.lineStyle(5, m.kind === 'attack' ? 0xff7a5a : m.kind === 'explore' ? 0x8ec5ff : 0xffe08a, 0.85)
          .lineBetween(WORLD.home.x + (n.x - WORLD.home.x) * a, WORLD.home.y + (n.y - WORLD.home.y) * a, WORLD.home.x + (n.x - WORLD.home.x) * b, WORLD.home.y + (n.y - WORLD.home.y) * b);
      }
      const p = gm.world.phase(m, now);
      alive.add(m.id);
      let sp = this.marchSprites.get(m.id);
      if (!sp) {
        const hero = m.heroes[0];
        const type = (['cavalry', 'infantry', 'archer'] as const).find((t) => m.troops[t] > 0) ?? 'infantry';
        const key = hero ? `hero_${hero}` : `soldier_${type}`;
        const info = hero ? (battleArt as any).heroes[hero] : (battleArt as any).soldiers[type];
        sp = this.add.sprite(p.x, p.y, key, 0).setOrigin(info.ox, info.oy).setScale(1.2).setDepth(2600);
        this.marchSprites.set(m.id, sp);
      }
      sp.setPosition(p.x, p.y).setFlipX(p.phase === 'returning' ? n.x > WORLD.home.x : n.x < WORLD.home.x);
      sp.setFrame(p.phase === 'working' ? (Math.floor(now / 400) % 2 ? 4 : 0) : Math.floor(now / 200) % 4);
    }
    for (const [id, sp] of [...this.marchSprites]) if (!alive.has(id)) { sp.destroy(); this.marchSprites.delete(id); }
  }

  /** 测试辅助：据点的屏幕坐标 */
  pointToScreen(x: number, y: number) {
    const cam = this.cameras.main;
    const vx = cam.scrollX + cam.width / 2 - cam.width / (2 * cam.zoom);
    const vy = cam.scrollY + cam.height / 2 - cam.height / (2 * cam.zoom);
    return toCss({ x: (x - vx) * cam.zoom, y: (y - vy) * cam.zoom });
  }
  centerOnPoint(x: number, y: number) { this.cameras.main.centerOn(x, y); }

  /** 测试辅助：关卡节点的屏幕坐标 */
  nodeToScreen(id: string) {
    const [x, y] = NODES[id];
    const cam = this.cameras.main;
    const vx = cam.scrollX + cam.width / 2 - cam.width / (2 * cam.zoom);
    const vy = cam.scrollY + cam.height / 2 - cam.height / (2 * cam.zoom);
    return toCss({ x: (x - vx) * cam.zoom, y: (y - vy) * cam.zoom });
  }
  centerOnNode(id: string) { const [x, y] = NODES[id]; this.cameras.main.centerOn(x, y); }
}

function fmtShort(sec: number) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}时${m % 60}分` : m ? `${m}分${s % 60}秒` : `${s}秒`;
}
