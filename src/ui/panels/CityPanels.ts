import { h, button, progressBar } from '../components/dom';
import type { UIManager } from '../UIManager';
import type { GameManager } from '@/game/managers/GameManager';
import type { MainCityScene } from '@/game/scenes/MainCityScene';
import { getBuildingDef, allBuildingDefs, countBuildings } from '@/game/city/CityMap';
import { tierForLevel } from '@/game/managers/BuildingManager';
import { levelData } from '@/game/config/buildingData';
import { buildingOutput, populationCap } from '@/game/systems/EconomySystem';
import { RESOURCE_NAME } from '@/game/managers/ResourceManager';
import { costChips, fmtDur, openWorkers } from './EconomyPanels';
import { openMilitary } from './MilitaryPanels';
import { openTech } from './TechPanels';

const CATEGORY: Record<string, string> = { core: '核心', resource: '资源', economy: '经济', military: '军事', development: '发展', defense: '防御' };

const thumb = (id: string, level = 1) => `assets/buildings/${id}_t${tierForLevel(level)}.png`;

/**
 * 主城底部抽屉：建筑操作面板 / 移动工具条。挂在 HUD 层，不阻挡地图手势。
 */
export class CityPanels {
  private sheet: HTMLElement | null = null;
  private bar: HTMLElement | null = null;
  private offs: Array<() => void> = [];

  constructor(private ui: UIManager, private gm: GameManager, private host: HTMLElement, private scene: () => MainCityScene | null) {
    this.offs.push(
      gm.bus.on('city.select', ({ instanceId }) => (instanceId ? this.openSheet(instanceId) : this.closeSheet())),
      gm.bus.on('city.mode', (m) => (m.active ? this.showBar(m) : this.hideBar())),
      gm.bus.on('building.built', () => this.refreshSheet()),
      gm.bus.on('building.upgraded', () => this.refreshSheet()),
      gm.bus.on('economy.tick', () => this.tickSheet()),
      gm.bus.on('resident.changed', () => this.refreshSheet()),
    );
  }

  private currentId: string | null = null;

  private openSheet(id: string) {
    this.currentId = id;
    this.refreshSheet();
  }

  private sig = '';
  private live: (() => void) | null = null;

  /** 面板内容的“签名”：变化时重建，否则只刷新倒计时等文字（避免每秒重建导致按钮闪烁） */
  private signature(id: string) {
    const b = this.gm.buildings.get(id);
    if (!b) return '';
    const up = this.gm.buildings.upgradeInfo(id);
    const out = buildingOutput(this.gm.state!, b);
    return [b.level, b.busyType, out.workers, Math.round(out.perHour), up?.block?.code, up?.block?.msg, this.gm.resources.amount('gem') >= this.gm.buildings.speedUpCost(b)].join('|');
  }

  private tickSheet() {
    if (!this.sheet || !this.currentId) return;
    if (this.signature(this.currentId) !== this.sig) this.refreshSheet();
    else this.live?.();
  }

  private refreshSheet() {
    const id = this.currentId;
    const b = id ? this.gm.buildings.get(id) : null;
    this.closeSheet(false);
    if (!b || this.bar) return;
    this.sig = this.signature(b.instanceId);
    const gm = this.gm;
    const d = getBuildingDef(b.buildingId);
    const cur = levelData(b.buildingId, b.level);
    const out = buildingOutput(gm.state!, b);
    const up = gm.buildings.upgradeInfo(b.instanceId)!;
    const nxt = b.level < d.max_level ? levelData(b.buildingId, b.level + 1) : null;
    const busy = b.busyUntil != null;
    const pb = progressBar(0);
    const stateEl = h('span', {});
    const speedBtn = busy ? button('', () => this.speedUp(b.instanceId), { variant: 'blue', id: 'pk-b-speedup' }) : null;
    const update = () => {
      const now = Date.now();
      if (b.busyUntil != null) {
        const p = gm.buildings.progress(b, now) ?? 0;
        pb.set(p, `${Math.round(p * 100)}%`);
        stateEl.textContent = `${b.busyType === 'upgrade' ? `升级到 Lv.${b.level + 1}` : '建造中'}，剩余 ${fmtDur((b.busyUntil - now) / 1000)}`;
        if (speedBtn) speedBtn.replaceChildren(h('img', { src: 'assets/icons/res_gem.png', alt: '' }), `${gm.buildings.speedUpCost(b, now)} 立即完成`);
      } else stateEl.textContent = '正常';
    };
    this.live = update;
    update();

    // 生产 / 功能说明
    const rows: Array<[string, Node | string]> = [['状态', stateEl]];
    if (out.type) {
      rows.push(['生产', h('span', {}, `+${Math.round(out.perHour)} ${RESOURCE_NAME[out.type]}/小时`, out.paused ? '（施工中暂停）' : '',
        nxt && nxt.production_rate > cur.production_rate ? h('span', { class: 'up' }, `  → ${nxt.production_rate}`) : '')]);
    }
    if (out.slots) rows.push(['工人', h('span', {}, `${out.workers}/${out.slots}`, out.workers < out.slots ? h('span', { class: 'pk-mini red', style: 'margin-left:6px' }, '缺人') : '')]);
    if (cur.storage) rows.push(['存储', h('span', {}, `+${cur.storage.wood} 每种资源`, nxt?.storage ? h('span', { class: 'up' }, `  → ${nxt.storage.wood}`) : '')]);
    if (cur.population) rows.push(['居住', h('span', {}, `${cur.population} 人（全城 ${gm.state!.residents.length}/${populationCap(gm.state!)}）`, nxt?.population ? h('span', { class: 'up' }, `  → ${nxt.population}`) : '')]);
    if (cur.heal_slots) rows.push(['床位', `${cur.heal_slots}`]);
    if (b.buildingId === 'barracks' && b.busyType !== 'build') rows.push(['军队', `${gm.military.totalArmy}/${gm.military.armyCap} · 出战上限 ${gm.military.squadCap}`]);
    if (b.buildingId === 'academy' && b.busyType !== 'build') rows.push(['研究', gm.tech.research ? `进行中` : '空闲']);
    if (!busy && up.block?.code !== 'max_level') {
      rows.push([`升到 Lv.${up.nextLevel}`, costChips(gm, up.cost)]);
      rows.push(['所需时间', fmtDur(up.duration)]);
    }
    const grid = h('div', { class: 'pk-sheet-grid' });
    for (const [k, v] of rows) grid.append(h('span', { class: 'k' }, k), typeof v === 'string' ? h('span', {}, v) : v);

    const upBtn = button(busy ? '施工中' : up.block?.code === 'max_level' ? '已满级' : '升级', () => this.upgrade(b.instanceId), { variant: 'green', disabled: !!up.block, id: 'pk-b-upgrade' });
    this.sheet = h('div', { class: 'pk-sheet', id: 'pk-building-sheet' },
      h('div', { class: 'pk-sheet-inner' },
        h('div', { class: 'pk-sheet-title' },
          h('img', { src: thumb(b.buildingId, b.level), style: 'width:44px;height:44px;object-fit:contain', alt: '' }),
          h('span', { class: 't' }, d.building_name), h('span', { class: 'lv', id: 'pk-b-level' }, `Lv.${b.level}`),
          button('✕', () => this.scene()?.select(null), { variant: 'wood' })),
        grid,
        busy ? pb.el : null,
        up.block && !busy && up.block.code !== 'max_level' ? h('div', { class: 'pk-sheet-reason', id: 'pk-b-reason' }, up.block.msg) : null,
        h('div', { class: 'pk-sheet-btns' },
          busy ? speedBtn : upBtn,
          out.slots ? button('工人', () => openWorkers(this.ui, gm, b.instanceId), { variant: 'blue', id: 'pk-b-workers' }) : null,
          b.buildingId === 'barracks' && b.busyType !== 'build' ? button('军队', () => openMilitary(this.ui, gm), { variant: 'gold', id: 'pk-b-military' }) : null,
          b.buildingId === 'academy' && b.busyType !== 'build' ? button('研究', () => openTech(this.ui, gm), { variant: 'gold', id: 'pk-b-research' }) : null,
          button('移动', () => this.scene()?.startMove(b.instanceId), { variant: 'blue', id: 'pk-b-move' }),
          button('信息', () => this.info(b.buildingId), { variant: 'wood', id: 'pk-b-info' }),
          d.removable ? button('拆除', () => void this.remove(), { variant: 'red', id: 'pk-b-remove' }) : null)));
    this.sheet.querySelector('.pk-sheet-title .pk-btn')?.classList.add('pk-round', 'x');
    this.stop(this.sheet);
    this.host.append(this.sheet);
  }

  private upgrade(id: string) {
    try {
      const b = this.gm.buildings.upgrade(id);
      this.ui.toast(`开始升级 ${getBuildingDef(b.buildingId).building_name}`, 'ok');
      this.scene()?.refreshBuilding(id);
    } catch (e) { this.ui.toast((e as Error).message, 'error'); }
    this.refreshSheet();
  }

  private async speedUp(id: string) {
    const b = this.gm.buildings.get(id);
    if (!b) return;
    const gems = this.gm.buildings.speedUpCost(b);
    if (!(await this.ui.confirm('立即完成', `花费 ${gems} 颗宝石立即完成这项工程？（当前 ${this.gm.resources.amount('gem')} 颗）`, '完成', 'blue'))) return;
    try { this.gm.buildings.speedUp(id); } catch (e) { this.ui.toast((e as Error).message, 'error'); }
    this.refreshSheet();
  }

  private closeSheet(clearId = true) {
    this.live = null;
    this.sheet?.remove(); this.sheet = null;
    if (clearId) this.currentId = null;
  }

  private info(buildingId: string) {
    const d = getBuildingDef(buildingId);
    this.ui.dialog({
      title: d.building_name, id: 'pk-building-info',
      body: h('div', { style: 'text-align:center' },
        h('div', { style: 'display:flex;gap:6px;justify-content:center;align-items:flex-end' },
          ...[1, 4, 8].map((lv) => h('div', {}, h('img', { src: thumb(buildingId, lv), style: 'width:84px;height:84px;object-fit:contain', alt: '' }), h('div', { style: 'font-size:11px' }, `${lv} 级起`)))),
        h('div', { style: 'margin-top:8px' }, d.desc),
        h('div', { class: 'pk-row', style: 'margin-top:8px' }, h('span', { class: 'grow label' }, '类别'), CATEGORY[d.category]),
        h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, '占地'), `${d.footprint[0]} × ${d.footprint[1]}`),
        h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, '数量上限'), String(d.max_count)),
        h('div', { class: 'pk-row' }, h('span', { class: 'grow label' }, '解锁'), `城镇 ${d.unlock_town_level} 级`)),
    });
  }

  private async remove() {
    const id = this.currentId;
    if (!id) return;
    const name = this.scene()?.buildingName(id);
    if (!(await this.ui.confirm('拆除建筑', `确定拆除「${name}」吗？拆除后不会返还资源。`, '拆除', 'red'))) return;
    const err = this.scene()?.removeSelected();
    if (err) this.ui.toast(err, 'error'); else this.ui.toast(`已拆除 ${name}`);
  }

  private showBar(m: { kind?: 'move' | 'place'; valid?: boolean; buildingId?: string }) {
    this.closeSheet(false);
    const name = m.buildingId ? getBuildingDef(m.buildingId).building_name : '';
    const hint = m.valid ? `拖动${name}到空地，点 ✓ 确认` : '红色区域不能建造，请换个位置';
    if (this.bar) {
      const hEl = this.bar.querySelector('.hint')!;
      hEl.textContent = hint; hEl.classList.toggle('bad', !m.valid);
      (this.bar.querySelector('#pk-move-ok') as HTMLButtonElement).disabled = !m.valid;
      return;
    }
    const ok = button('✓', () => {
      const err = this.scene()?.confirmMode();
      if (err) this.ui.toast(err, 'error');
      else if (m.kind === 'place') this.ui.toast(`开始建造 ${name}`, 'ok');
    }, { variant: 'green', id: 'pk-move-ok', disabled: !m.valid });
    this.bar = h('div', { class: 'pk-movebar', id: 'pk-movebar' },
      h('div', { class: 'hint' + (m.valid ? '' : ' bad') }, hint),
      h('div', { class: 'row' },
        button('✕', () => this.scene()?.cancelMode(), { variant: 'red', id: 'pk-move-cancel' }),
        button('⇋', () => this.scene()?.flipMode(), { variant: 'wood', id: 'pk-move-flip' }),
        ok));
    this.stop(this.bar);
    this.host.append(this.bar);
  }

  private hideBar() {
    this.bar?.remove(); this.bar = null;
    if (this.currentId) this.refreshSheet();
  }

  /** 返回键：先退出移动模式，再关闭操作面板 */
  handleBack(): boolean {
    const sc = this.scene();
    if (sc?.inMode) { sc.cancelMode(); return true; }
    if (this.sheet) { sc?.select(null); return true; }
    return false;
  }

  private stop(el: HTMLElement) {
    for (const ev of ['pointerdown', 'wheel', 'touchstart']) el.addEventListener(ev, (e) => e.stopPropagation());
  }

  /** 建造列表：选择建筑后进入放置模式 */
  openBuildList() {
    const list = this.gm.buildings.buildings;
    const grid = h('div', { class: 'pk-grid' });
    let dlg: { close: () => void } | null = null;
    for (const d of allBuildingDefs) {
      const block = this.gm.buildings.canBuild(d.building_id);
      const n = countBuildings(list, d.building_id);
      const card = h('div', { class: 'pk-card' + (block === 'locked' ? ' locked' : '') + (block === 'max_count' ? ' full' : ''), 'data-build': d.building_id },
        h('img', { class: 'thumb', src: thumb(d.building_id), alt: '' }),
        h('div', { class: 't' }, d.building_name),
        h('div', { class: 'd' }, `${CATEGORY[d.category]} · ${d.footprint[0]}×${d.footprint[1]} · ${fmtDur(this.gm.buildings.duration(d.build_time))}`),
        block ? null : h('div', { style: 'margin-top:3px' }, costChips(this.gm, levelData(d.building_id, 1).upgrade_cost)),
        block === 'locked' ? h('div', { class: 'lock' }, `城镇${d.unlock_town_level}级解锁`) : h('div', { class: 'cnt' }, `已建 ${n}/${this.gm.buildings.maxCount(d.building_id)}`));
      card.addEventListener('click', () => {
        if (block === 'locked') return this.ui.toast(`需要城镇 ${d.unlock_town_level} 级`, 'error');
        if (block === 'max_count') return this.ui.toast(`${d.building_name}已达数量上限`, 'error');
        const bm = this.gm.buildings;
        if (d.build_time > 0 && bm.busyCount >= bm.builderSlots) return this.ui.toast(`建造队列已满（${bm.busyCount}/${bm.builderSlots}），请等待或加速当前工程`, 'error');
        if (!this.gm.resources.canAfford(levelData(d.building_id, 1).upgrade_cost)) return this.ui.toast('资源不足', 'error');
        dlg?.close();
        this.scene()?.startPlace(d.building_id);
      });
      grid.append(card);
    }
    dlg = this.ui.dialog({
      title: '建造', id: 'pk-build',
      body: h('div', {}, h('div', { class: 'pk-note', style: 'margin-bottom:10px' }, `选择建筑后拖动到空地放置。建造队列 ${this.gm.buildings.busyCount}/${this.gm.buildings.builderSlots}。`), grid),
    });
  }

  destroy() {
    this.offs.forEach((f) => f());
    this.closeSheet(); this.bar?.remove(); this.bar = null;
  }
}
