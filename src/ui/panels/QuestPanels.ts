import { h, button, icon } from '../components/dom';
import type { UIManager } from '../UIManager';
import type { GameManager } from '@/game/managers/GameManager';
import { CATEGORY_NAME, type QuestType } from '@/game/quests/data';
import { sfx } from '@/game/audio/AudioManager';
import type { QuestStatus } from '@/game/managers/QuestManager';

const TABS: Array<[QuestType, string]> = [['main', '主线'], ['side', '支线'], ['daily', '每日'], ['achievement', '成就']];

/** 任务面板：主线 / 支线 / 每日 / 成就，完成后领取奖励 */
export function openQuests(ui: UIManager, gm: GameManager, tab: QuestType = 'main') {
  const qm = gm.quests;
  let cur = tab;
  const tabs = h('div', { class: 'pk-tabs', id: 'pk-quest-tabs' });
  const list = h('div', { id: 'pk-quest-list' });

  const row = (s: QuestStatus) => {
    const p = s.target ? s.value / s.target : 0;
    return h('div', { class: `pk-quest${s.done ? ' done' : ''}${s.claimed ? ' claimed' : ''}`, 'data-quest': s.def.id },
      h('div', { class: 'top' }, h('span', { class: 'pk-mini' }, CATEGORY_NAME[s.def.category] ?? ''), h('b', {}, s.def.title)),
      h('div', { class: 'pk-xpbar' }, h('i', { style: `width:${Math.min(100, p * 100)}%` }), h('span', {}, s.target > 1 ? `${s.value}/${s.target}` : s.done ? '已完成' : '未完成')),
      h('div', { class: 'bot' },
        h('span', { class: 'pk-cost' }, ...Object.entries(s.def.reward).map(([k, v]) => h('span', {}, icon(`res_${k}`), String(v)))),
        s.claimed ? h('span', { class: 'pk-mini' }, '已领取')
          : button(s.done ? '领取' : '未完成', () => {
            try { qm.claim(s.def.id); sfx('coin'); ui.toast(`领取了「${s.def.title}」的奖励`, 'ok'); } catch (e) { ui.toast((e as Error).message, 'error'); }
            render();
          }, { variant: 'green', disabled: !s.done, id: `pk-claim-${s.def.id}` })));
  };

  const render = () => {
    tabs.replaceChildren(...TABS.map(([k, name]) => {
      const n = qm.claimable(k);
      const b = h('button', { type: 'button', class: k === cur ? 'on' : '', 'data-qtab': k }, name, n ? h('span', { class: 'pk-dot' }, String(n)) : null);
      b.addEventListener('click', () => { cur = k; render(); });
      return b;
    }));
    const items = qm.list(cur);
    const head = cur === 'main' ? h('div', { class: 'pk-note', style: 'margin-bottom:6px' }, `主线进度 ${qm.mainIndex}/30。完成并领取后出现下一个主线任务。`)
      : cur === 'daily' ? h('div', { class: 'pk-note', style: 'margin-bottom:6px' }, '每天零点刷新 5 个每日任务。')
        : cur === 'side' && !items.length ? h('div', { class: 'pk-note' }, '推进主线后会陆续出现支线任务。') : null;
    list.replaceChildren(h('div', {}, head, ...(items.length ? items.map(row) : cur === 'main' ? [h('div', { class: 'pk-note' }, '恭喜！全部主线任务已完成。')] : [])));
  };
  render();
  const off = gm.bus.on('quest.changed', render);
  ui.dialog({ title: '任务', id: 'pk-quests', body: h('div', {}, tabs, list), onClose: off });
}
