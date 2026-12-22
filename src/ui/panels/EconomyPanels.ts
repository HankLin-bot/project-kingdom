import { h, button, icon } from '../components/dom';
import type { UIManager } from '../UIManager';
import type { GameManager } from '@/game/managers/GameManager';
import type { Cost } from '@/game/config/buildingData';
import type { Resident, ResourceType } from '@/game/config/GameState';
import { RESOURCE_NAME, RESOURCE_TYPES } from '@/game/managers/ResourceManager';
import { PROFESSION_NAME, STATUS_NAME } from '@/game/managers/PopulationManager';
import type { AdvanceResult } from '@/game/managers/TimeManager';
import { buildingOutput, rates, jobSlots, workersOf, efficiency, prefers, ECON, healSlots } from '@/game/systems/EconomySystem';
import { getBuildingDef } from '@/game/config/buildingData';
import { formatNum, formatDateTime } from '@/game/utils/format';

/** 费用显示：资源图标 + 数量，不足的标红 */
export function costChips(gm: GameManager, cost: Cost): HTMLElement {
  const el = h('span', { class: 'pk-cost' });
  for (const [k, v] of Object.entries(cost) as Array<[ResourceType, number]>) {
    if (!v) continue;
    const lack = gm.resources.amount(k) < v;
    el.append(h('span', { class: lack ? 'lack' : '', title: RESOURCE_NAME[k] }, icon(`res_${k}`, RESOURCE_NAME[k]), formatNum(v)));
  }
  if (!el.childElementCount) el.append('免费');
  return el;
}

export const fmtDur = (sec: number) => {
  sec = Math.max(0, Math.ceil(sec));
  const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
  return hh ? `${hh}时${String(mm).padStart(2, '0')}分` : mm ? `${mm}分${String(ss).padStart(2, '0')}秒` : `${ss}秒`;
};

const bar = (v: number, color: string) => h('span', { class: 'pk-bar' }, h('i', { style: `width:${Math.max(0, Math.min(100, v))}%;background:${color}` }));
const AVATAR_COLOR: Record<Resident['profession'], string> = { farmer: '#7a9a3a', worker: '#8a5a2b', blacksmith: '#4a4650', doctor: '#4a7aa8', cook: '#c2433a', soldier: '#3e6fb0' };

function residentRow(gm: GameManager, r: Resident, actions: HTMLElement[]): HTMLElement {
  const wp = r.workplace ? gm.buildings.get(r.workplace) : null;
  const statusCls = r.status === 'working' ? 'green' : r.status === 'sick' ? 'red' : r.status === 'healing' || r.status === 'resting' ? 'blue' : '';
  const eff = wp ? efficiency(r, wp.buildingId) : 0;
  return h('div', { class: 'pk-res-row', 'data-resident': r.id },
    h('div', { class: 'avatar', style: `background:${AVATAR_COLOR[r.profession]}` }, r.name.slice(0, 1)),
    h('div', { class: 'info' },
      h('div', { class: 'n' }, r.name, ' ', h('span', { class: 'pk-mini' }, PROFESSION_NAME[r.profession]), ' ', h('span', { class: `pk-mini ${statusCls}` }, STATUS_NAME[r.status])),
      h('div', { class: 'm' },
        h('span', {}, '健康 ', bar(r.health, r.health < 40 ? '#c2433a' : '#4f9a32')),
        h('span', {}, '心情 ', bar(r.happiness, r.happiness < 40 ? '#c2433a' : '#e8b33c')),
        wp ? h('span', {}, `${getBuildingDef(wp.buildingId).building_name} · 效率 ${Math.round(eff * 100)}%${prefers(r, wp.buildingId) ? '（对口）' : ''}`) : null)),
    h('div', { class: 'acts' }, ...actions));
}

/* ---------------- 居民面板 ---------------- */

export function openResidents(ui: UIManager, gm: GameManager) {
  let tab: 'all' | 'idle' | 'working' | 'sick' = 'all';
  const body = h('div', { id: 'pk-residents-body' });
  const render = () => {
    const s = gm.state!;
    const pop = gm.population;
    const rt = rates(s);
    const avgH = s.residents.length ? Math.round(s.residents.reduce((a, r) => a + r.happiness, 0) / s.residents.length) : 0;
    const list = s.residents.filter((r) => tab === 'all' || (tab === 'sick' ? r.status === 'sick' || r.status === 'healing' : tab === 'idle' ? r.status === 'idle' || r.status === 'resting' : r.status === tab));
    const tabs = h('div', { class: 'pk-tabs' });
    for (const [k, label] of [['all', '全部'], ['idle', '空闲'], ['working', '工作'], ['sick', '生病']] as const) {
      const n = k === 'all' ? s.residents.length : s.residents.filter((r) => (k === 'sick' ? r.status === 'sick' || r.status === 'healing' : k === 'idle' ? r.status === 'idle' || r.status === 'resting' : r.status === k)).length;
      tabs.append(h('button', { type: 'button', class: tab === k ? 'on' : '', onClick: () => { tab = k; render(); } }, `${label} ${n}`));
    }
    const rows = list.map((r) => residentRow(gm, r, residentActions(ui, gm, r, render)));
    body.replaceChildren(
      h('div', { class: 'pk-stats' },
        h('div', {}, h('b', { id: 'pk-pop' }, `${s.residents.length}/${pop.capacity}`), h('small', {}, '人口')),
        h('div', {}, h('b', {}, `−${Math.round(rt.consumption.food)}`), h('small', {}, '粮食/小时')),
        h('div', {}, h('b', {}, `${avgH}`), h('small', {}, '平均心情'))),
      s.residents.length < pop.capacity ? h('div', { class: 'pk-note', style: 'margin-bottom:8px' }, `有空房时每 ${ECON.resident_arrival_sec / 60} 分钟会来一位新居民（需要有粮食、平均心情 ≥ ${ECON.arrival_min_happiness}）。`)
        : h('div', { class: 'pk-note', style: 'margin-bottom:8px' }, '房子住满了。建造或升级民居可以吸引更多居民。'),
      button('一键安排空闲居民', () => { const n = gm.population.autoAssignIdle(); ui.toast(n ? `已安排 ${n} 位居民工作` : '没有空闲居民或空余岗位'); render(); }, { variant: 'green', block: true, id: 'pk-auto-assign' }),
      tabs,
      ...(rows.length ? rows : [h('div', { style: 'text-align:center;color:var(--ink-soft);padding:16px' }, '没有居民')]),
    );
  };
  render();
  const off = gm.bus.on('resident.changed', () => render());
  const timer = setInterval(render, 5000);
  ui.dialog({ title: '居民', body, id: 'pk-residents', onClose: () => { off(); clearInterval(timer); } });
}

function residentActions(ui: UIManager, gm: GameManager, r: Resident, rerender: () => void): HTMLElement[] {
  const act = (fn: () => void) => () => { try { fn(); } catch (e) { ui.toast((e as Error).message, 'error'); } rerender(); };
  const out: HTMLElement[] = [];
  if (r.status === 'sick') out.push(button('治疗', act(() => gm.population.heal(r.id)), { variant: 'red' }));
  if (r.status === 'idle' || r.status === 'working' || r.status === 'resting') out.push(button(r.workplace ? '调岗' : '分配', () => pickWorkplace(ui, gm, r, rerender), { variant: 'blue' }));
  if (r.status === 'working' || r.status === 'idle') out.push(button(r.health >= 100 ? '体力满' : '休息', act(() => gm.population.rest(r.id)), { variant: 'wood', disabled: r.health >= 100 }));
  return out;
}

/** 选择工作地点（显示空余岗位和对口加成） */
function pickWorkplace(ui: UIManager, gm: GameManager, r: Resident, done: () => void) {
  const s = gm.state!;
  const list = h('div', {});
  const options = s.buildings.filter((b) => jobSlots(b) > 0 && b.instanceId !== r.workplace)
    .map((b) => ({ b, free: jobSlots(b) - workersOf(s, b.instanceId).length, pref: prefers(r, b.buildingId) }))
    .sort((a, b) => Number(b.pref) - Number(a.pref) || b.free - a.free);
  let dlg: { close: () => void } | null = null;
  for (const o of options) {
    const name = getBuildingDef(o.b.buildingId).building_name;
    list.append(h('div', { class: 'pk-row' },
      h('div', { class: 'grow' }, h('div', { class: 'label' }, `${name} Lv.${o.b.level}`, o.pref ? h('span', { class: 'pk-mini green', style: 'margin-left:6px' }, `${PROFESSION_NAME[r.profession]}对口 +${Math.round((ECON.profession_bonus - 1) * 100)}%`) : null),
        h('div', { class: 'sub' }, `岗位 ${jobSlots(o.b) - o.free}/${jobSlots(o.b)}`)),
      button(o.free > 0 ? '去这里' : '已满', () => {
        try { gm.population.assign(r.id, o.b.instanceId); ui.toast(`${r.name} 去了${name}`, 'ok'); dlg?.close(); done(); }
        catch (e) { ui.toast((e as Error).message, 'error'); }
      }, { variant: 'green', disabled: o.free <= 0 })));
  }
  if (!options.length) list.append(h('div', {}, '没有需要工人的建筑。建造伐木场、农场等生产建筑后可以安排工作。'));
  dlg = ui.dialog({ title: `安排 ${r.name}`, body: list, id: 'pk-pick-workplace' });
}

/* ---------------- 建筑工人管理 ---------------- */

export function openWorkers(ui: UIManager, gm: GameManager, instanceId: string) {
  const body = h('div', {});
  const render = () => {
    const s = gm.state!;
    const b = gm.buildings.get(instanceId);
    if (!b) return;
    const name = getBuildingDef(b.buildingId).building_name;
    const slots = jobSlots(b);
    const ws = workersOf(s, instanceId);
    const out = buildingOutput(s, b);
    const candidates = s.residents.filter((r) => r.workplace !== instanceId && (r.status === 'idle' || r.status === 'working' || r.status === 'resting'))
      .sort((a, c) => Number(prefers(c, b.buildingId)) - Number(prefers(a, b.buildingId)) || Number(a.status !== 'idle') - Number(c.status !== 'idle'));
    body.replaceChildren(
      h('div', { class: 'pk-stats' },
        h('div', {}, h('b', { id: 'pk-workers-count' }, `${ws.length}/${slots}`), h('small', {}, '工人')),
        h('div', {}, h('b', {}, `${Math.round(out.factor * 100)}%`), h('small', {}, '产能')),
        h('div', {}, h('b', {}, out.type ? `+${Math.round(out.perHour)}` : '—'), h('small', {}, out.type ? `${RESOURCE_NAME[out.type]}/小时` : ''))),
      h('div', { class: 'pk-section' }, `${name}的工人`),
      ...(ws.length ? ws.map((r) => residentRow(gm, r, [button('撤下', () => { gm.population.unassign(r.id); render(); }, { variant: 'wood' })]))
        : [h('div', { class: 'pk-note' }, `还没有工人，只有 ${Math.round(ECON.output_without_workers * 100)}% 产能。`)]),
      h('div', { class: 'pk-section' }, '可以安排的居民'),
      ...(candidates.length ? candidates.map((r) => residentRow(gm, r, [button(r.status === 'working' ? '调来' : '安排', () => {
        try { gm.population.assign(r.id, instanceId); } catch (e) { ui.toast((e as Error).message, 'error'); }
        render();
      }, { variant: 'green', disabled: ws.length >= slots })]))
        : [h('div', { style: 'color:var(--ink-soft);padding:8px' }, '没有可安排的居民')]),
    );
  };
  render();
  const off = gm.bus.on('resident.changed', render);
  ui.dialog({ title: '工人', body, id: 'pk-workers', onClose: off });
}

/* ---------------- 资源详情 ---------------- */

export function openResourceDetail(ui: UIManager, gm: GameManager, t: ResourceType) {
  const s = gm.state!;
  const rt = rates(s);
  const cap = gm.resources.capacity(t);
  const amount = gm.resources.amount(t);
  const net = rt.production[t] - rt.consumption[t];
  const producers = s.buildings.map((b) => ({ b, o: buildingOutput(s, b) })).filter((x) => x.o.type === t);
  let eta = '';
  if (cap !== Infinity && net > 0) eta = amount >= cap ? '仓库已满，生产暂停' : `约 ${fmtDur(((cap - amount) / net) * 3600)} 后存满`;
  else if (net < 0 && amount > 0) eta = `约 ${fmtDur((amount / -net) * 3600)} 后耗尽`;
  else if (net < 0) eta = '已经耗尽！';
  const log = s.resource_log.filter((l) => l.type === t).slice(-8).reverse();
  ui.dialog({
    title: RESOURCE_NAME[t], id: 'pk-resource-detail',
    body: h('div', {},
      h('div', { style: 'display:flex;align-items:center;gap:10px' }, h('img', { src: `assets/icons/res_${t}.png`, style: 'width:56px;height:56px', alt: '' }),
        h('div', {}, h('div', { style: 'font-size:22px;font-weight:900' }, `${formatNum(amount)}${cap !== Infinity ? ` / ${formatNum(cap)}` : ''}`),
          h('div', { class: 'sub', style: `color:${net >= 0 ? 'var(--green-3)' : 'var(--red-2)'};font-weight:800` }, `${net >= 0 ? '+' : ''}${Math.round(net)} / 小时`), eta ? h('div', { class: 'sub' }, eta) : null)),
      t === 'gem' ? h('div', { class: 'pk-note', style: 'margin-top:8px' }, '宝石通过任务、成就和战斗获得，可用于加速建造。') : null,
      producers.length ? h('div', { class: 'pk-section' }, '生产') : null,
      ...producers.map(({ b, o }) => h('div', { class: 'pk-row' }, h('span', { class: 'grow' }, `${getBuildingDef(b.buildingId).building_name} Lv.${b.level}`, o.paused ? h('span', { class: 'pk-mini blue', style: 'margin-left:6px' }, '施工中') : null,
        o.slots ? h('span', { class: 'sub' }, `  工人 ${o.workers}/${o.slots}`) : null), `+${Math.round(o.perHour)}/时`)),
      rt.consumption[t] ? h('div', { class: 'pk-section' }, '消耗') : null,
      rt.consumption[t] ? h('div', { class: 'pk-row' }, h('span', { class: 'grow' }, `居民口粮（${s.residents.length} 人 × ${ECON.food_per_resident_hour}）`), `−${Math.round(rt.consumption[t])}/时`) : null,
      log.length ? h('div', { class: 'pk-section' }, '最近记录') : null,
      ...log.map((l) => h('div', { class: 'pk-row' }, h('span', { class: 'grow sub' }, `${formatDateTime(l.t).slice(5)} ${l.reason}`), h('span', { style: `font-weight:800;color:${l.amount >= 0 ? 'var(--green-3)' : 'var(--red-2)'}` }, `${l.amount >= 0 ? '+' : ''}${l.amount}`))),
    ),
  });
}

/* ---------------- 离线收益 ---------------- */

export function showOfflineSummary(ui: UIManager, gm: GameManager, r: AdvanceResult) {
  if (r.anomaly) { ui.alert('时间异常', '检测到系统时间被调回过去，本次不发放离线收益。游戏会从现在重新计时。'); return; }
  if (r.elapsedSec < 60) return;
  const gains = RESOURCE_TYPES.filter((t) => r.gained[t] >= 1);
  const body = h('div', { class: 'pk-offline' },
    h('div', {}, `你离开了 ${fmtDur(r.elapsedSec)}。${r.capped ? `离线收益最多计算 ${Math.round(gm.time.offlineCapSec / 3600)} 小时。` : ''}`),
    gains.length ? h('div', { class: 'big' }, ...gains.map((t) => h('div', {}, icon(`res_${t}`), `+${formatNum(r.gained[t])}`))) : h('div', { class: 'pk-note', style: 'margin:10px 0' }, '这段时间没有产出（可能是仓库满了或没有工人）。'),
    r.foodEaten >= 1 ? h('div', { class: 'pk-row' }, h('span', { class: 'grow' }, '居民吃掉粮食'), `−${formatNum(r.foodEaten)}`) : null,
    r.arrived.length ? h('div', { class: 'pk-row' }, h('span', { class: 'grow' }, '新来的居民'), r.arrived.map((x) => x.name).join('、')) : null,
    r.completed.length ? h('div', { class: 'pk-row' }, h('span', { class: 'grow' }, '完成的工程'), r.completed.map((b) => getBuildingDef(b.buildingId).building_name).join('、')) : null,
    r.researched.length ? h('div', { class: 'pk-row' }, h('span', { class: 'grow' }, '完成的研究'), r.researched.join('、')) : null,
    r.trained.length ? h('div', { class: 'pk-row' }, h('span', { class: 'grow' }, '训练完成'), r.trained.join('、')) : null,
    r.healed ? h('div', { class: 'pk-row' }, h('span', { class: 'grow' }, '伤兵恢复'), `${r.healed} 名`) : null,
    r.marches ? h('div', { class: 'pk-row' }, h('span', { class: 'grow' }, '出征部队返回'), `${r.marches} 支（在世界地图“行军”查看战报）`) : null,
    r.fellSick ? h('div', { class: 'pk-note warn', style: 'margin-top:6px' }, `${r.fellSick} 位居民劳累生病了，${healSlots(gm.state!) ? '已送往医务室' : '建造医务室可以治疗他们'}。`) : null,
    r.starving ? h('div', { class: 'pk-note warn', style: 'margin-top:6px' }, '粮食不够吃，居民心情变差了！请增加农场或工人。') : null,
  );
  ui.dialog({ title: '欢迎回来', body, id: 'pk-offline', buttons: [{ label: '收下', variant: 'green', id: 'pk-offline-ok' }] });
}
