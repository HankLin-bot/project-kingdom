import { h, button, icon, progressBar } from '../components/dom';
import { spriteThumb } from '../components/sprites';
import type { UIManager } from '../UIManager';
import type { GameManager } from '@/game/managers/GameManager';
import type { SoldierType } from '@/game/config/GameState';
import { SOLDIERS, SOLDIER_BY_ID } from '@/game/military/data';
import { costChips, fmtDur } from './EconomyPanels';

/** 兵营：训练、兵种升级、伤兵、编组入口 */
export function openMilitary(ui: UIManager, gm: GameManager) {
  const mm = gm.military;
  const counts: Record<string, number> = { infantry: 5, archer: 5, cavalry: 3 };
  const body = h('div', { id: 'pk-military-body' });
  const trainBox = h('div', {});
  let live: (() => void) | null = null;

  const renderTraining = () => {
    const tr = mm.m.training;
    if (!tr) { trainBox.replaceChildren(h('div', { class: 'pk-note', id: 'pk-train-idle' }, mm.barracksLevel ? '兵营空闲，可以训练新兵。' : '还没有兵营。在建造列表中建造兵营（城镇 2 级解锁）。')); live = null; return; }
    const pb = progressBar(0);
    const left = h('span', {});
    const speed = button('', () => {
      try { mm.speedUp(); ui.toast('训练完成', 'ok'); } catch (e) { ui.toast((e as Error).message, 'error'); }
    }, { variant: 'blue', id: 'pk-train-speedup' });
    trainBox.replaceChildren(h('div', { class: 'pk-trainbox', id: 'pk-training' },
      h('div', { class: 'pk-row' }, spriteThumb('soldiers', tr.soldier_id, 40), h('div', { class: 'grow' }, h('b', {}, `正在训练 ${SOLDIER_BY_ID[tr.soldier_id].name} ×${tr.count}`), h('div', { class: 'sub' }, left)), speed),
      pb.el));
    live = () => {
      const now = Date.now();
      const p = mm.progress(now) ?? 1;
      pb.set(p, `${Math.round(p * 100)}%`);
      left.textContent = `剩余 ${fmtDur(Math.max(0, (tr.end - now) / 1000))}`;
      speed.replaceChildren(icon('res_gem'), `${mm.speedUpCost(now)} 立即完成`);
    };
    live();
  };

  const unitCard = (t: SoldierType) => {
    const d = SOLDIER_BY_ID[t];
    const st = mm.stats(t);
    const lv = mm.m.levels[t];
    const locked = mm.barracksLevel < d.barracks_level;
    const n = Math.max(1, Math.min(counts[t], Math.max(1, mm.maxTrainable(t))));
    counts[t] = n;
    const ti = mm.trainInfo(t, n);
    const up = mm.upgradeInfo(t);
    const step = (dv: number) => { counts[t] = Math.max(1, counts[t] + dv); render(); };
    return h('div', { class: `pk-unit${locked ? ' locked' : ''}`, 'data-unit': t },
      h('div', { class: 'pk-row', style: 'border:0;padding:0' },
        h('div', { class: 'pic' }, spriteThumb('soldiers', t, 58)),
        h('div', { class: 'grow' },
          h('div', {}, h('b', {}, d.name), h('span', { class: 'pk-mini blue', style: 'margin-left:6px' }, `Lv.${lv}`), h('span', { class: 'pk-mini', style: 'margin-left:4px' }, `战力 ${Math.round(mm.unitPower(t))}`)),
          h('div', { class: 'sub' }, d.desc),
          h('div', { class: 'sub' }, `生命 ${st.hp} · 攻击 ${st.attack} · 护甲 ${st.defense} · ${st.range > 1.2 ? `射程 ${st.range}` : '近战'}${st.block ? ' · 可拦截' : ''}`),
          h('div', { class: 'cnt', id: `pk-unit-count-${t}` }, `健康 ${mm.m.soldiers[t]} · 伤兵 ${mm.m.wounded[t]} · 出战 ${mm.battleSquad()[t]}`))),
      locked ? h('div', { class: 'pk-sheet-reason' }, `需要兵营 ${d.barracks_level} 级`) : h('div', {},
        h('div', { class: 'pk-train-row' },
          button('−', () => step(-1), { variant: 'wood', id: `pk-train-minus-${t}` }),
          h('b', { class: 'num', id: `pk-train-n-${t}` }, String(n)),
          button('+', () => step(1), { variant: 'wood', id: `pk-train-plus-${t}` }),
          button('最大', () => { counts[t] = Math.max(1, mm.maxTrainable(t)); render(); }, { variant: 'wood' }),
          h('span', { class: 'grow' }),
          button('训练', () => {
            try { mm.train(t, counts[t]); ui.toast(`开始训练${d.name} ×${counts[t]}`, 'ok'); } catch (e) { ui.toast((e as Error).message, 'error'); }
          }, { variant: 'green', disabled: !!ti.block, id: `pk-train-${t}` })),
        h('div', { class: 'pk-row', style: 'border:0;padding:2px 0;font-size:12px' }, h('span', { class: 'grow' }, `费用 · 用时 ${fmtDur(ti.duration)}`), costChips(gm, ti.cost)),
        ti.block && !mm.m.training ? h('div', { class: 'pk-sheet-reason' }, ti.block) : null,
        h('div', { class: 'pk-row', style: 'border:0;padding:2px 0;font-size:12px' },
          h('span', { class: 'grow' }, lv >= d.upgrade.max_level ? '兵种已满级' : `升到 Lv.${lv + 1}（属性 +12%）`),
          lv < d.upgrade.max_level ? costChips(gm, up.cost) : null,
          lv < d.upgrade.max_level ? button('升级', () => { try { mm.upgrade(t); ui.toast(`${d.name}升到 ${mm.m.levels[t]} 级`, 'ok'); } catch (e) { ui.toast((e as Error).message, 'error'); } }, { variant: 'blue', disabled: !!up.block, id: `pk-unit-up-${t}` }) : null),
        up.block && lv < d.upgrade.max_level && up.block !== '已达最高等级' ? h('div', { class: 'pk-sheet-reason' }, `升级：${up.block}`) : null));
  };

  const render = () => {
    renderTraining();
    body.replaceChildren(h('div', {},
      h('div', { class: 'pk-statgrid', id: 'pk-army-summary' },
        h('div', {}, h('b', {}, `Lv.${mm.barracksLevel}`), '兵营'),
        h('div', {}, h('b', { id: 'pk-army-total' }, `${mm.totalArmy}/${mm.armyCap}`), '军队'),
        h('div', {}, h('b', {}, String(mm.totalWounded)), '伤兵'),
        h('div', {}, h('b', { id: 'pk-army-power' }, String(mm.power)), '战力')),
      mm.totalWounded ? h('div', { class: 'pk-note', style: 'margin-top:6px' }, `伤兵每小时恢复 ${Math.round(mm.healPerHour * 10) / 10} 名（升级医务室更快）。士兵每人每小时吃 0.5 粮食。`) : null,
      trainBox,
      ...SOLDIERS.map((d) => unitCard(d.soldier_id)),
      button(`出战编组（${Object.values(mm.battleSquad()).reduce((a, b) => a + b, 0)}/${mm.squadCap}）`, () => openSquad(ui, gm, render), { variant: 'gold', block: true, id: 'pk-open-squad' }),
      h('div', { class: 'sub', style: 'margin-top:6px' }, '战斗中点击下方兵种按钮，再点道路，就能派出一队士兵（每次 3 名）。阵亡士兵一半变为伤兵，“战地医术”科技可提高比例。')));
  };
  render();
  const offs = [gm.bus.on('military.changed', render), gm.bus.on('resource.changed', () => { if (!mm.m.training) render(); })];
  const timer = setInterval(() => live?.(), 500);
  ui.dialog({ title: '兵营 · 军队', body, id: 'pk-military', onClose: () => { offs.forEach((f) => f()); clearInterval(timer); } });
}

/** 出战编组：每种兵带多少人 */
export function openSquad(ui: UIManager, gm: GameManager, done?: () => void) {
  const mm = gm.military;
  const body = h('div', {});
  const render = () => {
    const sq = mm.battleSquad();
    const total = Object.values(sq).reduce((a, b) => a + b, 0);
    body.replaceChildren(
      h('div', { class: 'pk-note', style: 'margin-bottom:6px' }, `已选 ${total}/${mm.squadCap} 名 · 编组战力 ${mm.squadPower}。兵营每升 1 级可多带 2 名。`),
      ...SOLDIERS.map((d) => {
        const t = d.soldier_id;
        return h('div', { class: 'pk-row', 'data-squad': t }, spriteThumb('soldiers', t, 40),
          h('div', { class: 'grow' }, h('div', { class: 'label' }, d.name), h('div', { class: 'sub' }, `可用 ${mm.m.soldiers[t]} 名`)),
          button('−', () => { mm.setSquad(t, mm.m.squad[t] - 1); render(); }, { variant: 'wood', id: `pk-squad-minus-${t}` }),
          h('b', { class: 'num', style: 'min-width:30px;text-align:center', id: `pk-squad-n-${t}` }, String(sq[t])),
          button('+', () => { mm.setSquad(t, Math.min(mm.m.squad[t], mm.m.soldiers[t]) + 1); render(); }, { variant: 'wood', id: `pk-squad-plus-${t}` }));
      }));
  };
  render();
  ui.dialog({ title: '出战编组', body, id: 'pk-squad-dlg', onClose: done });
}
