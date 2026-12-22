import { h, button, icon } from '../components/dom';
import type { UIManager } from '../UIManager';
import type { GameManager } from '@/game/managers/GameManager';
import type { BattleScene } from '@/game/scenes/BattleScene';
import type { BattleEvent } from '@/game/battle/BattleSim';
import { TOWERS, TOWER_BY_ID, ENEMIES, MAPS, LEVELS, levelEnemies, type LevelDef } from '@/game/battle/data';
import type { BattleResult } from '@/game/managers/BattleManager';
import { RESOURCE_NAME } from '@/game/managers/ResourceManager';
import type { ResourceType } from '@/game/config/GameState';
import battleArt from '@/data/art/battle_manifest.json';

const towerThumb = (id: string, lv = 1) => id === 'arrow' ? `assets/buildings/arrow_tower_t${lv}.png` : id === 'wall' ? `assets/buildings/wall_t${Math.max(2, lv)}.png` : `assets/towers/${id}_t${lv}.png`;

export function enemyThumb(id: string, height = 54) {
  const info = (battleArt.enemies as Record<string, { frameWidth: number; frameHeight: number; frames: number }>)[id];
  const k = height / info.frameHeight;
  return h('span', { class: 'pk-enemy-thumb', style: `width:${Math.round(info.frameWidth * k)}px;height:${height}px;background-image:url(assets/enemies/${id}.png);background-size:${Math.round(info.frameWidth * info.frames * k)}px ${height}px` });
}

export interface BattleUIActions {
  onExit: () => void;
  onRetry: () => void;
  onNext: (levelId: string) => void;
}

/**
 * 战斗界面（DOM）：顶部状态栏、底部防御设施列表 / 选中面板 / 波次按钮、暂停与结算弹窗。
 */
export class BattleUI {
  readonly el: HTMLElement;
  private chips: Record<string, HTMLElement> = {};
  private tray: HTMLElement;
  private trayBtns = new Map<string, HTMLButtonElement>();
  private selPanel: HTMLElement;
  private actions: HTMLElement;
  private hint: HTMLElement;
  private waveBtn: HTMLButtonElement;
  private speedBtn: HTMLButtonElement;
  private timer: ReturnType<typeof setInterval>;
  private spot: string | null = null;
  private type: string | null = null;
  private finished = false;
  private pauseDlg: { close: () => void } | null = null;

  constructor(private ui: UIManager, private gm: GameManager, private scene: BattleScene, private a: BattleUIActions) {
    const sim = scene.sim;
    const chip = (k: string, ...kids: Array<Node | string>) => (this.chips[k] = h('div', { class: `pk-bt-chip ${k}`, id: `pk-bt-${k}` }, ...kids));
    const pauseBtn = button('⏸', () => this.pause(), { variant: 'wood', id: 'pk-bt-pause' });
    pauseBtn.classList.add('pk-round');
    this.speedBtn = button('×1', () => this.toggleSpeed(), { variant: 'wood', id: 'pk-bt-speed' });
    this.speedBtn.classList.add('pk-round');
    const top = h('div', { class: 'pk-bt-top' },
      h('div', { class: 'pk-bt-row' },
        h('div', { class: 'pk-bt-title' }, `${sim.level.index}. ${sim.level.name}`, h('small', { id: 'pk-bt-wave' }, '')),
        pauseBtn, this.speedBtn),
      h('div', { class: 'pk-bt-row' },
        chip('lives', '❤ ', h('b', {}, '')), chip('gold', icon('res_gold'), h('b', {}, '')), chip('enemies', '敌人 ', h('b', {}, ''))),
    );
    this.tray = h('div', { class: 'pk-tray', id: 'pk-tray' });
    for (const t of TOWERS) {
      const b = h('button', { type: 'button', 'data-tower': t.tower_id, title: t.desc },
        h('img', { src: towerThumb(t.tower_id), alt: '' }), h('span', {}, t.name),
        h('span', { class: 'c' }, h('img', { src: 'assets/icons/res_gold.png', alt: '' }), String(t.levels[0].cost))) as HTMLButtonElement;
      b.addEventListener('click', () => this.pickType(t.tower_id));
      this.trayBtns.set(t.tower_id, b);
      this.tray.append(b);
    }
    this.selPanel = h('div', { class: 'pk-bt-sel pk-hidden', id: 'pk-bt-sel' });
    this.hint = h('div', { class: 'pk-bt-hint', id: 'pk-bt-hint' }, '点击空地或下方的防御设施开始建造');
    this.waveBtn = button('开始战斗', () => this.callWave(), { variant: 'green', big: true, id: 'pk-bt-wave-btn' });
    this.actions = h('div', { class: 'pk-bt-actions' }, this.waveBtn);
    const bottom = h('div', { class: 'pk-bt-bottom' }, this.hint, this.selPanel, this.tray, this.actions);
    this.el = h('div', { class: 'pk-layer', id: 'pk-battle-ui' }, top, bottom);
    for (const ev of ['pointerdown', 'wheel', 'touchstart']) [top, bottom].forEach((n) => n.addEventListener(ev, (e) => e.stopPropagation()));

    scene.events.on('battle.tap', (id: string | null) => this.onTap(id));
    scene.events.on('battle.event', (e: BattleEvent) => this.onEvent(e));
    scene.events.on('battle.autopause', () => { if (!this.finished && !scene.paused) this.pause(); });
    this.timer = setInterval(() => this.refresh(), 150);
    this.refresh();
  }

  private get sim() { return this.scene.sim; }

  private refresh() {
    const s = this.sim;
    (this.chips.lives.lastChild as HTMLElement).textContent = `${s.lives}/${s.maxLives}`;
    (this.chips.gold.lastChild as HTMLElement).textContent = String(Math.floor(s.gold));
    (this.chips.enemies.lastChild as HTMLElement).textContent = String(s.enemiesLeft);
    const waveEl = this.el.querySelector('#pk-bt-wave')!;
    waveEl.textContent = s.wave < 0 ? `准备阶段 · 共 ${s.totalWaves} 波` : `第 ${s.wave + 1} / ${s.totalWaves} 波`;
    for (const [id, b] of this.trayBtns) {
      const def = TOWER_BY_ID[id];
      b.classList.toggle('dim', s.gold < def.levels[0].cost);
      b.classList.toggle('on', this.type === id);
      // 选中了空地时，只显示能放在该处的设施
      const sp = this.spot ? s.spot(this.spot) : null;
      b.classList.toggle('hidden', !!sp && !s.towers.has(sp.id) && sp.kind !== def.placement);
    }
    // 波次按钮
    if (s.phase === 'prep') { this.waveBtn.textContent = '开始战斗'; this.waveBtn.disabled = false; this.waveBtn.classList.remove('pk-hidden'); }
    else if (s.phase === 'between' && s.nextWaveAt != null) {
      const left = Math.max(0, s.nextWaveAt - s.t);
      this.waveBtn.textContent = `提前召唤 +${Math.ceil(left * 2)}金 · ${Math.ceil(left)}s`;
      this.waveBtn.disabled = false; this.waveBtn.classList.remove('pk-hidden');
    } else this.waveBtn.classList.add('pk-hidden');
    if (this.spot && this.sim.towers.has(this.spot)) this.renderSel();
  }

  private onTap(id: string | null) {
    if (this.finished) return;
    const s = this.sim;
    if (!id) { this.clearSel(); return; }
    const sp = s.spot(id)!;
    if (s.towers.has(id)) { this.type = null; this.spot = id; this.scene.highlight(null); this.scene.select(id); this.renderSel(); return; }
    if (this.type) {
      // 已选设施类型：在这里建造
      if (TOWER_BY_ID[this.type].placement !== sp.kind) { this.ui.toast(`${TOWER_BY_ID[this.type].name}${sp.kind === 'path' ? '不能放在道路上' : '只能放在道路上'}`, 'error'); return; }
      this.build(id, this.type);
      return;
    }
    this.spot = id;
    this.scene.select(id);
    this.scene.highlight(null);
    this.selPanel.classList.add('pk-hidden');
    this.tray.classList.remove('pk-hidden');
    this.hint.textContent = sp.kind === 'path' ? '道路位置：选择路障或城墙' : '空地：选择要建造的防御塔';
    this.refresh();
  }

  private pickType(id: string) {
    if (this.finished) return;
    const def = TOWER_BY_ID[id];
    if (this.spot && !this.sim.towers.has(this.spot)) { this.build(this.spot, id); return; }
    if (this.sim.gold < def.levels[0].cost) { this.ui.toast('金币不足', 'error'); return; }
    this.type = this.type === id ? null : id;
    this.spot = null;
    this.scene.select(null);
    this.scene.highlight(this.type ? def.placement : null);
    this.hint.textContent = this.type ? `点击闪烁的${def.placement === 'path' ? '道路' : '空地'}放置${def.name}（${def.desc}）` : '点击空地或下方的防御设施开始建造';
    this.refresh();
  }

  private build(spot: string, type: string) {
    const err = this.sim.canBuild(spot, type);
    if (err) { this.ui.toast(err, 'error'); return; }
    this.sim.build(spot, type);
    this.clearSel();
  }

  private clearSel() {
    this.spot = null; this.type = null;
    this.scene.select(null); this.scene.highlight(null);
    this.selPanel.classList.add('pk-hidden');
    this.tray.classList.remove('pk-hidden');
    this.hint.textContent = '点击空地或下方的防御设施开始建造';
    this.refresh();
  }

  private renderSel() {
    const s = this.sim, t = s.towers.get(this.spot!);
    if (!t) { this.clearSel(); return; }
    const lv = t.def.levels[t.level];
    const up = s.upgradeCost(t.spot);
    const next = up != null ? t.def.levels[t.level + 1] : null;
    const stats: string[] = [];
    if (lv.damage) stats.push(`伤害 ${Math.round(lv.damage * s.bonus.towerDamage)}${next?.damage ? `→${Math.round(next.damage * s.bonus.towerDamage)}` : ''}`);
    if (lv.interval) stats.push(`每 ${lv.interval}s`);
    if (lv.range) stats.push(`射程 ${lv.range}${next?.range ? `→${next.range}` : ''}`);
    if (lv.splash) stats.push(`范围 ${lv.splash}`);
    if (lv.slow) stats.push(`减速 ${Math.round(lv.slow * 100)}%${next?.slow ? `→${Math.round(next.slow * 100)}%` : ''}`);
    if (t.def.tower_id !== 'barricade') stats.push(`耐久 ${Math.max(0, Math.round(t.hp))}/${t.maxHp}`);
    if (t.kills) stats.push(`击杀 ${t.kills}`);
    const sig = `${t.spot}|${t.level}|${stats.join()}|${Math.floor(s.gold)}`;
    if (this.selPanel.dataset.sig === sig && !this.selPanel.classList.contains('pk-hidden')) return;
    this.selPanel.dataset.sig = sig;
    const upBtn = button(up != null ? `升级 ${up}` : '已满级', () => { try { s.upgrade(t.spot); } catch (e) { this.ui.toast((e as Error).message, 'error'); } this.renderSel(); }, { variant: 'green', disabled: up == null || s.gold < up, id: 'pk-bt-upgrade' });
    this.selPanel.replaceChildren(
      h('div', { class: 't' }, h('img', { src: towerThumb(t.def.tower_id, t.level + 1), style: 'width:34px;height:34px;object-fit:contain', alt: '' }), `${t.def.name} Lv.${t.level + 1}`,
        h('span', { style: 'margin-left:auto' }, button('✕', () => this.clearSel(), { variant: 'wood' }))),
      h('div', { class: 'st' }, ...stats.map((x) => h('span', {}, x))),
      h('div', { class: 'row' }, upBtn, button(`出售 +${s.sellValue(t.spot)}`, () => { s.sell(t.spot); this.clearSel(); }, { variant: 'red', id: 'pk-bt-sell' })),
    );
    this.selPanel.querySelector('.t .pk-btn')?.classList.add('pk-round');
    this.selPanel.classList.remove('pk-hidden');
    this.tray.classList.add('pk-hidden');
    this.hint.textContent = '';
  }

  private callWave() {
    const bonus = this.sim.callNextWave();
    if (bonus > 0) this.ui.toast(`提前召唤 +${bonus} 金币`, 'ok');
    this.refresh();
  }

  private toggleSpeed() {
    this.scene.speed = this.scene.speed === 1 ? 2 : 1;
    this.speedBtn.textContent = `×${this.scene.speed}`;
  }

  private onEvent(e: BattleEvent) {
    if (e.type === 'wave_start') this.ui.toast(`第 ${e.wave + 1} 波来袭！${this.sim.level.waves[e.wave].groups.some((g) => g.enemy === 'boss') ? '首领出现！' : ''}`);
    if (e.type === 'tower_destroyed') this.ui.toast(`${e.tower.def.name}被摧毁了`, 'error');
    if (e.type === 'won' || e.type === 'lost') this.finish();
  }

  pause() {
    if (this.finished || this.pauseDlg) return;
    this.scene.paused = true;
    const close = () => { this.pauseDlg = null; this.scene.paused = false; };
    this.pauseDlg = this.ui.dialog({
      title: '暂停', id: 'pk-bt-paused', onClose: close,
      body: h('div', { style: 'text-align:center' }, `${this.sim.level.name} · 第 ${Math.max(1, this.sim.wave + 1)} / ${this.sim.totalWaves} 波`),
      buttons: [
        { label: '退出战斗', variant: 'red', id: 'pk-bt-quit', onClick: async () => { this.pauseDlg = null; if (await this.ui.confirm('退出战斗', '退出后本场战斗不会获得奖励，确定吗？', '退出', 'red')) { this.destroy(); this.a.onExit(); } else this.pause(); } },
        { label: '重新开始', variant: 'wood', id: 'pk-bt-restart', onClick: () => { this.pauseDlg = null; this.destroy(); this.a.onRetry(); } },
        { label: '继续', variant: 'green', id: 'pk-bt-resume' },
      ],
    });
  }

  /** 返回键 */
  handleBack(): boolean {
    if (this.finished) return false;
    if (this.spot || this.type) { this.clearSel(); return true; }
    this.pause();
    return true;
  }

  private finish() {
    if (this.finished) return;
    this.finished = true;
    const result = this.gm.battle.finish(this.sim);
    setTimeout(() => showBattleResult(this.ui, result, this.sim.level, this.a, () => this.destroy()), 700);
  }

  destroy() {
    clearInterval(this.timer);
    this.scene.events.off('battle.tap'); this.scene.events.off('battle.event'); this.scene.events.off('battle.autopause');
    this.el.remove();
  }
}

export function showBattleResult(ui: UIManager, r: BattleResult, level: LevelDef, a: BattleUIActions, cleanup: () => void) {
  const stars = h('div', { class: 'pk-stars', id: 'pk-result-stars' }, ...[1, 2, 3].map((i) => h('span', { class: i <= r.stars ? 'on' : '' }, '★')));
  const rewards = Object.entries(r.rewards) as Array<[ResourceType, number]>;
  const body = r.won
    ? h('div', { style: 'text-align:center' }, stars,
      h('div', {}, `剩余耐久 ${r.livesLeft} · 击败 ${r.kills} 个敌人`),
      rewards.length ? h('div', { class: 'pk-section', style: 'margin-top:10px' }, r.firstClear ? '首次通关奖励' : '通关奖励') : null,
      h('div', { class: 'pk-offline' }, h('div', { class: 'big' }, ...rewards.map(([k, v]) => h('div', {}, icon(`res_${k}`), `+${v}`)))),
      Object.keys(r.overflow).length ? h('div', { class: 'pk-note warn' }, `仓库已满，损失：${Object.entries(r.overflow).map(([k, v]) => `${RESOURCE_NAME[k as ResourceType]} ${v}`).join('、')}`) : null)
    : h('div', { style: 'text-align:center' }, h('div', { style: 'font-size:48px' }, '🛡'), h('div', { style: 'margin:6px 0' }, `城门失守……击败了 ${r.kills} 个敌人。`),
      h('div', { class: 'pk-note' }, '小提示：弩塔和魔法塔克制重甲；黑铁骑士的盾牌挡不住魔法；城墙和路障放在道路上能拖住敌人。'));
  const next = r.won ? nextLevelId(level) : null;
  ui.dialog({
    title: r.won ? '胜利！' : '失败', id: 'pk-result', closable: false,
    body,
    buttons: [
      { label: '返回地图', variant: 'wood', id: 'pk-result-exit', onClick: () => { cleanup(); a.onExit(); } },
      { label: '再来一次', variant: r.won ? 'blue' : 'green', id: 'pk-result-retry', onClick: () => { cleanup(); a.onRetry(); } },
      ...(next ? [{ label: '下一关', variant: 'green' as const, id: 'pk-result-next', onClick: () => { cleanup(); a.onNext(next); } }] : []),
    ],
  });
}

function nextLevelId(l: LevelDef): string | null {
  return LEVELS.find((x) => x.index === l.index + 1)?.id ?? null;
}

/** 关卡介绍弹窗（世界地图点击关卡） */
export function openLevelInfo(ui: UIManager, gm: GameManager, levelId: string, onStart: () => void) {
  const st = gm.battle.status(levelId);
  const l = st.level;
  const b = gm.battle.bonuses();
  const rewards = (t: Record<string, number>) => h('div', { class: 'row2' }, ...Object.entries(t).map(([k, v]) => h('span', { class: 'pk-mini', style: 'display:inline-flex;align-items:center;gap:2px;padding:2px 6px' }, h('img', { src: `assets/icons/res_${k}.png`, style: 'width:18px;height:18px', alt: '' }), String(v))));
  const body = h('div', { class: 'pk-node-info' },
    h('div', { class: 'pk-stars', style: 'font-size:30px' }, ...[1, 2, 3].map((i) => h('span', { class: i <= st.stars ? 'on' : '' }, '★'))),
    h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, '地图'), MAPS[l.map].name),
    h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, '波次'), `${l.waves.length} 波`),
    h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, '城镇耐久'), `${l.lives}${b.extraLives ? ` + ${b.extraLives}（城堡加成）` : ''}`),
    h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, '初始金币'), `${l.start_gold}${b.extraGold ? ` + ${b.extraGold}（市政厅加成）` : ''}`),
    b.towerDamage > 1 ? h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, '防御伤害'), `+${Math.round((b.towerDamage - 1) * 100)}%（主城防御塔加成）`) : null,
    h('div', { class: 'pk-section' }, '敌人'),
    h('div', { class: 'pk-enemy-list' }, ...levelEnemies(l).map((id) => h('div', { title: ENEMIES[id].desc }, enemyThumb(id), h('div', {}, ENEMIES[id].name)))),
    h('div', { class: 'pk-section' }, st.stars ? '重复通关奖励' : '首次通关奖励'),
    rewards(st.stars ? l.repeat : l.first),
    !st.unlocked ? h('div', { class: 'pk-note warn', style: 'margin-top:8px' }, `未解锁：${st.reason}`) : null,
    h('div', { class: 'pk-note', style: 'margin-top:8px' }, '星级：剩余耐久 ≥ 90% 三星，≥ 50% 两星。'),
  );
  ui.dialog({
    title: `${l.index}. ${l.name}`, id: 'pk-level-info', body,
    buttons: [{ label: st.unlocked ? '出战' : '未解锁', variant: 'green', id: 'pk-level-start', onClick: () => { if (!st.unlocked) return false; onStart(); } }],
  });
}
