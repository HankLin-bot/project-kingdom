import { h, button, icon } from '../components/dom';
import { spriteThumb } from '../components/sprites';
import type { UIManager } from '../UIManager';
import type { GameManager } from '@/game/managers/GameManager';
import type { ArmyCount, ResourceType, WorldReport } from '@/game/config/GameState';
import { NODE_BY_ID, REGION_BY_ID, WORLD, isFight } from '@/game/world/data';
import { nodeIcon } from '@/game/scenes/WorldMapScene';
import { SOLDIERS } from '@/game/military/data';
import { HERO_BY_ID, ITEM_BY_ID } from '@/game/heroes/data';
import { RESOURCE_NAME } from '@/game/managers/ResourceManager';
import { costChips, fmtDur } from './EconomyPanels';
import { sfx } from '@/game/audio/AudioManager';

const nodeImg = (id: string) => h('img', { src: `assets/world/${nodeIcon(NODE_BY_ID[id]).slice(2)}.png`, style: 'width:72px;height:72px', alt: '' });
const chips = (c: Partial<Record<string, number>>) => h('span', { class: 'pk-cost' }, ...Object.entries(c).map(([k, v]) => h('span', {}, icon(`res_${k}`), String(v))));

/** 胜算评估（只是提示，实际结果有 ±15% 浮动） */
export function winChance(ours: number, enemy: number): { text: string; cls: string } {
  const r = ours / Math.max(1, enemy);
  if (r >= 1.18) return { text: '胜算很大', cls: 'green' };
  if (r >= 1) return { text: '胜算较大', cls: 'green' };
  if (r >= 0.86) return { text: '胜负难料', cls: 'gold' };
  return { text: '胜算很小', cls: 'red' };
}

/** 据点信息 */
export function openNodeInfo(ui: UIManager, gm: GameManager, id: string) {
  const n = NODE_BY_ID[id];
  const st = gm.world.status(id);
  const rows: Array<[string, Node | string]> = [['类型', `${WORLD.kind_names[n.kind]} · ${REGION_BY_ID[n.region].name}`]];
  if (n.kind === 'resource') {
    rows.push(['资源', `${RESOURCE_NAME[n.resource!]}  剩余 ${st.remaining}/${n.amount}`]);
    rows.push(['采集用时', fmtDur(n.work_sec ?? 0) + '（另加往返行军）']);
    rows.push(['说明', '派出的部队越多，一次能带回的资源越多（骑兵 70、步兵 40、弓箭手 30、英雄 100）。']);
  } else if (isFight(n.kind)) {
    rows.push(['敌方战力', h('b', { id: 'pk-node-power' }, String(n.power))]);
    rows.push(['胜利奖励', chips(n.reward ?? {})]);
    if (n.drop) rows.push(['首次击败掉落', ITEM_BY_ID[n.drop].name]);
    rows.push(['刷新', n.respawn_min == null ? '只能击败一次' : `击败后 ${n.respawn_min} 分钟重新集结`]);
  } else {
    rows.push(['说明', n.desc ?? '']);
    rows.push(['探索奖励', chips(n.reward ?? {})]);
    rows.push(['探索用时', `${fmtDur(n.work_sec ?? 0)}（需要英雄带队）`]);
  }
  if (st.respawnIn != null) rows.push(['状态', `${st.reason}，还需 ${fmtDur(st.respawnIn)}`]);
  else if (!st.available) rows.push(['状态', st.reason ?? '']);
  const grid = h('div', { class: 'pk-sheet-grid' });
  for (const [k, v] of rows) grid.append(h('span', { class: 'k' }, k), typeof v === 'string' ? h('span', {}, v) : v);
  const body = h('div', {}, h('div', { style: 'text-align:center' }, nodeImg(id)), grid);
  const label = n.kind === 'resource' ? '派遣采集' : n.kind === 'ruins' ? '派遣探索' : '派兵进攻';
  ui.dialog({
    title: n.name, id: 'pk-node-info', body,
    buttons: [{ label, variant: isFight(n.kind) ? 'red' : 'green', id: 'pk-node-go', disabled: !st.available, onClick: () => { openDispatch(ui, gm, id); } }],
  });
}

/** 派遣：选择士兵与英雄 */
export function openDispatch(ui: UIManager, gm: GameManager, id: string) {
  const n = NODE_BY_ID[id];
  const mm = gm.military;
  const troops: ArmyCount = { infantry: 0, archer: 0, cavalry: 0 };
  const busy = gm.world.busyHeroes();
  const heroes = new Set<string>();
  // 默认：进攻带上编组里的士兵和第一名空闲英雄；采集带 5 名步兵；探索带 1 名英雄
  const firstHero = gm.heroes.list.map((x) => x.hero_id).find((x) => !busy.has(x));
  if (isFight(n.kind)) {
    const sq = mm.battleSquad();
    for (const s of SOLDIERS) troops[s.soldier_id] = Math.min(sq[s.soldier_id], mm.m.soldiers[s.soldier_id]);
    if (firstHero) heroes.add(firstHero);
  } else if (n.kind === 'resource') {
    troops.infantry = Math.min(5, mm.m.soldiers.infantry);
    if (!troops.infantry && firstHero) heroes.add(firstHero);
  } else if (firstHero) heroes.add(firstHero);

  const body = h('div', {});
  let dlg: { close: () => void } | null = null;
  const render = () => {
    const pv = gm.world.preview(id, { troops, heroes: [...heroes] });
    const ch = isFight(n.kind) ? winChance(pv.power, n.power ?? 1) : null;
    body.replaceChildren(h('div', {},
      h('div', { class: 'pk-section' }, '士兵'),
      ...SOLDIERS.map((d) => {
        const t = d.soldier_id;
        const avail = mm.m.soldiers[t];
        return h('div', { class: 'pk-row', 'data-dispatch': t }, spriteThumb('soldiers', t, 36),
          h('div', { class: 'grow' }, h('div', { class: 'label' }, d.name), h('div', { class: 'sub' }, `可用 ${avail} 名`)),
          button('−', () => { troops[t] = Math.max(0, troops[t] - 1); render(); }, { variant: 'wood', id: `pk-disp-minus-${t}` }),
          h('b', { class: 'num', style: 'min-width:30px;text-align:center', id: `pk-disp-n-${t}` }, String(troops[t])),
          button('+', () => { troops[t] = Math.min(avail, troops[t] + 1); render(); }, { variant: 'wood', id: `pk-disp-plus-${t}` }),
          button('全部', () => { troops[t] = avail; render(); }, { variant: 'wood' }));
      }),
      h('div', { class: 'pk-section' }, '英雄'),
      gm.heroes.list.length ? h('div', { class: 'pk-team' }, ...gm.heroes.list.map((x) => {
        const isBusy = busy.has(x.hero_id);
        const on = heroes.has(x.hero_id);
        const b = h('button', { type: 'button', class: `pk-hero-pick${on ? ' on' : ''}${isBusy ? ' busy' : ''}`, 'data-pick': x.hero_id, disabled: isBusy },
          spriteThumb('heroes', x.hero_id, 34), h('span', {}, `${HERO_BY_ID[x.hero_id].name}${isBusy ? '（出征中）' : ''}`));
        b.addEventListener('click', () => { if (on) heroes.delete(x.hero_id); else heroes.add(x.hero_id); render(); });
        return b;
      })) : h('div', { class: 'sub' }, '还没有英雄'),
      h('div', { class: 'pk-sheet-grid', style: 'margin-top:8px' },
        h('span', { class: 'k' }, '我方战力'), h('b', { id: 'pk-disp-power' }, String(pv.power)),
        ...(ch ? [h('span', { class: 'k' }, '敌方战力'), h('span', {}, String(n.power), ' ', h('span', { class: `pk-mini ${ch.cls}`, id: 'pk-disp-chance' }, ch.text))] : []),
        ...(n.kind === 'resource' ? [h('span', { class: 'k' }, '可携带'), h('span', { id: 'pk-disp-carry' }, `${pv.carry}（剩余 ${gm.world.status(id).remaining}）`)] : []),
        h('span', { class: 'k' }, '行军'), h('span', {}, `单程 ${fmtDur(pv.travelSec)}${pv.workSec ? ` · ${n.kind === 'ruins' ? '探索' : '采集'} ${fmtDur(pv.workSec)}` : ''} · 共 ${fmtDur(pv.totalSec)}`),
        h('span', { class: 'k' }, '出征队伍'), h('span', {}, `${gm.world.activeMarches}/${gm.world.maxMarches}`)),
      pv.block ? h('div', { class: 'pk-sheet-reason', id: 'pk-disp-reason' }, pv.block) : null,
      isFight(n.kind) ? h('div', { class: 'pk-note', style: 'margin-top:6px' }, '野外战斗自动进行，结果有 ±15% 浮动。阵亡士兵一半变为伤兵。出征中的英雄不能参加塔防战斗。') : null,
      button('出发', () => {
        try {
          gm.world.dispatch(id, { troops, heroes: [...heroes] });
          sfx('deploy');
          ui.toast(`部队出发前往${n.name}`, 'ok');
          dlg?.close();
          ui.dialogs.closeAll();
        } catch (e) { ui.toast((e as Error).message, 'error'); }
      }, { variant: 'green', big: true, block: true, disabled: !!pv.block, id: 'pk-dispatch-go' })));
  };
  render();
  dlg = ui.dialog({ title: `派遣 → ${n.name}`, id: 'pk-dispatch', body });
}

/** 行军与战报 */
export function openMarches(ui: UIManager, gm: GameManager) {
  const body = h('div', {});
  const render = () => {
    const now = Date.now();
    const ms = gm.world.marches;
    const PH = { outbound: '前往中', working: '采集/探索中', returning: '返回中' } as const;
    body.replaceChildren(h('div', {},
      h('div', { class: 'pk-section' }, `出征队伍 ${ms.length}/${gm.world.maxMarches}`),
      ...(ms.length ? ms.map((m) => {
        const n = NODE_BY_ID[m.target];
        const p = gm.world.phase(m, now);
        const left = (m.end - now) / 1000;
        const who = [...SOLDIERS.filter((s) => m.troops[s.soldier_id] > 0).map((s) => `${s.name}×${m.troops[s.soldier_id]}`), ...m.heroes.map((x) => HERO_BY_ID[x].name)].join('、');
        return h('div', { class: 'pk-row', 'data-march': m.id }, nodeImg(m.target),
          h('div', { class: 'grow' }, h('div', { class: 'label' }, `${m.kind === 'gather' ? '采集' : m.kind === 'explore' ? '探索' : '进攻'} ${n.name}`),
            h('div', { class: 'sub' }, who), h('div', { class: 'sub' }, `${PH[p.phase]} · ${fmtDur(Math.max(0, left))} 后回城`)));
      }) : [h('div', { class: 'sub', style: 'padding:6px' }, '没有出征中的部队。点击地图上的据点派遣部队。')]),
      h('div', { class: 'pk-section' }, '战报'),
      ...(gm.world.reports.filter((r) => r.delivered).length ? gm.world.reports.filter((r) => r.delivered).slice(0, 10).map((r) => {
        const row = h('div', { class: 'pk-row', 'data-report': r.id, style: 'cursor:pointer' },
          h('span', { class: `pk-mini ${r.kind !== 'attack' ? 'blue' : r.victory ? 'green' : 'red'}` }, r.kind === 'gather' ? '采集' : r.kind === 'explore' ? '探索' : r.victory ? '胜利' : '失败'),
          h('span', { class: 'grow' }, NODE_BY_ID[r.target].name), chips(r.rewards));
        row.addEventListener('click', () => showReport(ui, gm, r));
        return row;
      }) : [h('div', { class: 'sub', style: 'padding:6px' }, '暂无战报')])));
  };
  render();
  const timer = setInterval(render, 1000);
  ui.dialog({ title: '行军与战报', id: 'pk-marches', body, onClose: () => clearInterval(timer) });
}

/** 战报详情 */
export function showReport(ui: UIManager, gm: GameManager, r: WorldReport) {
  const n = NODE_BY_ID[r.target];
  const rows: Node[] = [];
  if (r.kind === 'attack') {
    rows.push(h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, '战力对比'), `${r.ourPower} : ${r.enemyPower}`));
    const dead = SOLDIERS.filter((s) => r.dead[s.soldier_id] > 0);
    rows.push(h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, '阵亡'), dead.length ? dead.map((s) => `${s.name} ${r.dead[s.soldier_id]}（伤兵 ${r.wounded[s.soldier_id]}）`).join('、') : '无'));
  }
  const res = Object.entries(r.rewards) as Array<[ResourceType, number]>;
  rows.push(h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, r.kind === 'gather' ? '带回资源' : '获得'), res.length ? costChips(gm, r.rewards) : '无'));
  if (Object.keys(r.overflow).length) rows.push(h('div', { class: 'pk-note warn' }, `仓库已满，损失：${Object.entries(r.overflow).map(([k, v]) => `${RESOURCE_NAME[k as ResourceType]} ${v}`).join('、')}`));
  if (r.item) rows.push(h('div', { class: 'pk-note' }, `获得装备：${ITEM_BY_ID[r.item].name}（在英雄界面装备）`));
  if (r.heroXp.length) rows.push(h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, '英雄经验'), r.heroXp.map((x) => `${HERO_BY_ID[x.heroId].name} +${x.xp}`).join('、')));
  if (r.note) rows.push(h('div', { class: 'pk-note' }, r.note));
  ui.dialog({
    title: r.kind === 'attack' ? `${n.name} · ${r.victory ? '胜利' : '失败'}` : `${n.name} · ${r.kind === 'gather' ? '采集完成' : '探索完成'}`,
    id: 'pk-report', body: h('div', { style: 'text-align:center' }, nodeImg(r.target), h('div', { style: 'text-align:left' }, ...rows)),
    buttons: [{ label: '知道了', variant: 'green', id: 'pk-report-ok' }],
  });
}
