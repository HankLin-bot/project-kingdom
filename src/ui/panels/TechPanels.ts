import { h, button, icon, progressBar } from '../components/dom';
import type { UIManager } from '../UIManager';
import type { GameManager } from '@/game/managers/GameManager';
import { TECHS, TREES, TECH_BY_ID, techDesc, techAcademyNeed, type TechTree } from '@/game/tech/data';
import { costChips, fmtDur } from './EconomyPanels';

const TREE_ICON: Record<TechTree, string> = { economy: '💰', military: '⚔', defense: '🛡', development: '🏛' };
const TREE_COLOR: Record<TechTree, string> = { economy: '#6a9a3a', military: '#b8433a', defense: '#3e6fb0', development: '#a8743e' };

/** 科技树：四棵树分页，按层级排列；点节点看详情并研究 */
export function openTech(ui: UIManager, gm: GameManager, tree: TechTree = 'economy') {
  const tm = gm.tech;
  let cur = tree;
  const head = h('div', {});
  const tabs = h('div', { class: 'pk-tabs', id: 'pk-tech-tabs' });
  const grid = h('div', { class: 'pk-techtree', id: 'pk-techtree' });
  let live: (() => void) | null = null;

  const renderHead = () => {
    const r = tm.research;
    if (!r) {
      head.replaceChildren(h('div', { class: 'pk-note', id: 'pk-research-idle' }, tm.academyLevel
        ? `学院 ${tm.academyLevel} 级 · 研究速度 +${Math.round((1 - tm.speedFactor) * 100)}%。选择一项科技开始研究（一次一项）。`
        : '还没有学院。在建造列表中建造学院（城镇 3 级解锁）后才能研究科技。'));
      live = null; return;
    }
    const t = TECH_BY_ID[r.tech_id];
    const pb = progressBar(0);
    const left = h('span', {});
    const sp = button('', () => { try { tm.speedUp(); ui.toast(`${t.name}研究完成`, 'ok'); } catch (e) { ui.toast((e as Error).message, 'error'); } render(); }, { variant: 'blue', id: 'pk-research-speedup' });
    head.replaceChildren(h('div', { class: 'pk-trainbox', id: 'pk-research' },
      h('div', { class: 'pk-row', style: 'border:0' }, h('div', { class: 'grow' }, h('b', {}, `正在研究：${t.name} ${r.level} 级`), h('div', { class: 'sub' }, left)), sp), pb.el));
    live = () => {
      const now = Date.now();
      const p = tm.progress(now) ?? 1;
      pb.set(p, `${Math.round(p * 100)}%`);
      left.textContent = `剩余 ${fmtDur(Math.max(0, (r.end - now) / 1000))}`;
      sp.replaceChildren(icon('res_gem'), `${tm.speedUpCost(now)} 立即完成`);
    };
    live();
  };

  const render = () => {
    renderHead();
    tabs.replaceChildren(...(Object.keys(TREES) as TechTree[]).map((k) => {
      const b = h('button', { type: 'button', class: `pk-tab${k === cur ? ' on' : ''}`, 'data-tree': k }, `${TREE_ICON[k]} ${TREES[k]}`);
      b.addEventListener('click', () => { cur = k; render(); });
      return b;
    }));
    const list = TECHS.filter((t) => t.tree === cur);
    grid.replaceChildren(...[1, 2, 3].map((tier) => h('div', { class: 'tier' },
      h('div', { class: 'tl' }, `第 ${tier} 层`),
      h('div', { class: 'nodes' }, ...list.filter((t) => t.tier === tier).map((t) => {
        const st = tm.nodeState(t.tech_id);
        const lv = tm.level(t.tech_id);
        const n = h('button', { type: 'button', class: `pk-technode ${st}`, 'data-tech': t.tech_id, style: `--c:${TREE_COLOR[cur]}` },
          h('b', {}, t.name),
          h('span', { class: 'lv' }, `${lv}/${t.max_level}`),
          h('span', { class: 'pips' }, ...Array.from({ length: t.max_level }, (_, i) => h('i', { class: i < lv ? 'on' : '' }))),
          t.requires.length ? h('span', { class: 'req' }, '← ' + t.requires.map((r) => TECH_BY_ID[r.tech_id].name).join('、')) : null,
          st === 'researching' ? h('span', { class: 'tag' }, '研究中') : st === 'maxed' ? h('span', { class: 'tag' }, '已满级') : null);
        n.addEventListener('click', () => openTechDetail(ui, gm, t.tech_id, render));
        return n;
      })))));
  };
  render();
  const offs = [gm.bus.on('tech.changed', render), gm.bus.on('building.upgraded', render), gm.bus.on('building.built', render)];
  const timer = setInterval(() => live?.(), 500);
  ui.dialog({ title: '科技', body: h('div', {}, head, tabs, grid), id: 'pk-tech', onClose: () => { offs.forEach((f) => f()); clearInterval(timer); } });
}

function openTechDetail(ui: UIManager, gm: GameManager, id: string, done: () => void) {
  const tm = gm.tech;
  const t = TECH_BY_ID[id];
  const lv = tm.level(id);
  const info = tm.info(id);
  let dlg: { close: () => void } | null = null;
  const body = h('div', { class: 'pk-node-info' },
    h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, '等级'), h('b', { id: 'pk-tech-level' }, `${lv} / ${t.max_level}`)),
    h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, '当前效果'), lv ? techDesc(t, lv) : '未研究'),
    !info.maxed ? h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, `${info.nextLevel} 级效果`), h('span', { class: 'up' }, techDesc(t, info.nextLevel))) : null,
    t.requires.length ? h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, '前置科技'),
      h('span', {}, ...t.requires.map((r) => h('div', { style: `color:${tm.level(r.tech_id) >= r.level ? '#3a7a2a' : '#b8433a'}` }, `${tm.level(r.tech_id) >= r.level ? '✓' : '✗'} ${TECH_BY_ID[r.tech_id].name} ${r.level} 级`)))) : null,
    !info.maxed ? h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, '学院要求'), h('span', { style: `color:${tm.academyLevel >= techAcademyNeed(t, info.nextLevel) ? '#3a7a2a' : '#b8433a'}` }, `${techAcademyNeed(t, info.nextLevel)} 级（当前 ${tm.academyLevel}）`)) : null,
    !info.maxed ? h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, '费用'), costChips(gm, info.cost)) : null,
    !info.maxed ? h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, '研究时间'), fmtDur(info.duration)) : null,
    info.block && !info.maxed ? h('div', { class: 'pk-sheet-reason', id: 'pk-tech-reason' }, info.block) : null,
  );
  dlg = ui.dialog({
    title: `${t.name}（${TREES[t.tree]}）`, id: 'pk-tech-detail', body, onClose: done,
    buttons: info.maxed ? [] : [{
      label: '开始研究', variant: 'green', id: 'pk-research-start', disabled: !!info.block,
      onClick: () => { try { tm.start(id); ui.toast(`开始研究 ${t.name} ${info.nextLevel} 级`, 'ok'); } catch (e) { ui.toast((e as Error).message, 'error'); return false; } },
    }],
  });
  void dlg;
}
