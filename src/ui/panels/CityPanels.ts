import { h, button, progressBar } from '../components/dom';
import type { UIManager } from '../UIManager';
import type { GameManager } from '@/game/managers/GameManager';
import type { MainCityScene } from '@/game/scenes/MainCityScene';
import { getBuildingDef, allBuildingDefs, countBuildings, buildBlockReason } from '@/game/city/CityMap';
import { tierForLevel } from '@/game/managers/BuildingManager';

const CATEGORY: Record<string, string> = { core: '核心', resource: '资源', economy: '经济', military: '军事', development: '发展', defense: '防御' };
const PRODUCTION: Record<string, string> = { lumber_mill: '木材', farm: '粮食', quarry: '石料', iron_mine: '铁矿', town_hall: '金币' };

const thumb = (id: string, level = 1) => `assets/buildings/${id}_t${tierForLevel(level)}.png`;
const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

/**
 * 主城底部抽屉：建筑操作面板 / 移动工具条。挂在 HUD 层，不阻挡地图手势。
 */
export class CityPanels {
  private sheet: HTMLElement | null = null;
  private bar: HTMLElement | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private offs: Array<() => void> = [];

  constructor(private ui: UIManager, private gm: GameManager, private host: HTMLElement, private scene: () => MainCityScene | null) {
    this.offs.push(
      gm.bus.on('city.select', ({ instanceId }) => (instanceId ? this.openSheet(instanceId) : this.closeSheet())),
      gm.bus.on('city.mode', (m) => (m.active ? this.showBar(m) : this.hideBar())),
      gm.bus.on('building.built', () => this.refreshSheet()),
      gm.bus.on('building.upgraded', () => this.refreshSheet()),
    );
  }

  private currentId: string | null = null;

  private openSheet(id: string) {
    this.currentId = id;
    this.refreshSheet();
  }

  private refreshSheet() {
    const id = this.currentId;
    const b = id ? this.gm.buildings.get(id) : null;
    this.closeSheet(false);
    if (!b || this.bar) return;
    const d = getBuildingDef(b.buildingId);
    const prod = PRODUCTION[b.buildingId];
    const busy = b.busyUntil != null;
    const pb = progressBar(0);
    const stateEl = h('span', {});
    const update = () => {
      const now = Date.now();
      if (b.busyUntil != null) {
        const p = this.gm.buildings.progress(b, now) ?? 0;
        pb.set(p, `${Math.round(p * 100)}%`);
        stateEl.textContent = `${b.busyType === 'upgrade' ? '升级中' : '建造中'}，剩余 ${fmt(Math.max(0, Math.ceil((b.busyUntil - now) / 1000)))}`;
      } else stateEl.textContent = '正常';
    };
    update();

    this.sheet = h('div', { class: 'pk-sheet', id: 'pk-building-sheet' },
      h('div', { class: 'pk-sheet-inner' },
        h('div', { class: 'pk-sheet-title' },
          h('img', { src: thumb(b.buildingId, b.level), style: 'width:44px;height:44px;object-fit:contain', alt: '' }),
          h('span', { class: 't' }, d.building_name), h('span', { class: 'lv' }, `Lv.${b.level}`),
          button('✕', () => this.scene()?.select(null), { variant: 'wood' })),
        h('div', { class: 'pk-sheet-grid' },
          h('span', { class: 'k' }, '状态'), stateEl,
          h('span', { class: 'k' }, '生产'), h('span', {}, prod ? `${prod}（产量与居民在 Phase 3 开放）` : '—'),
          h('span', { class: 'k' }, '升级费用'), h('span', {}, 'Phase 3 开放'),
          h('span', { class: 'k' }, '升级时间'), h('span', {}, 'Phase 3 开放')),
        busy ? pb.el : null,
        h('div', { class: 'pk-sheet-btns' },
          button('升级', () => {}, { variant: 'green', disabled: true, id: 'pk-b-upgrade' }),
          button('移动', () => this.scene()?.startMove(b.instanceId), { variant: 'blue', id: 'pk-b-move' }),
          button('信息', () => this.info(b.buildingId), { variant: 'wood', id: 'pk-b-info' }),
          d.removable ? button('拆除', () => void this.remove(), { variant: 'red', id: 'pk-b-remove' }) : null)));
    this.sheet.querySelector('.pk-sheet-title .pk-btn')?.classList.add('pk-round', 'x');
    this.stop(this.sheet);
    this.host.append(this.sheet);
    if (busy) this.timer = setInterval(update, 500);
  }

  private closeSheet(clearId = true) {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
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
    const town = this.gm.townLevel;
    const list = this.gm.buildings.buildings;
    const grid = h('div', { class: 'pk-grid' });
    let dlg: { close: () => void } | null = null;
    for (const d of allBuildingDefs) {
      const block = buildBlockReason(list, d.building_id, town);
      const n = countBuildings(list, d.building_id);
      const card = h('div', { class: 'pk-card' + (block === 'locked' ? ' locked' : '') + (block === 'max_count' ? ' full' : ''), 'data-build': d.building_id },
        h('img', { class: 'thumb', src: thumb(d.building_id), alt: '' }),
        h('div', { class: 't' }, d.building_name),
        h('div', { class: 'd' }, `${CATEGORY[d.category]} · ${d.footprint[0]}×${d.footprint[1]} · ${d.build_time}秒`),
        block === 'locked' ? h('div', { class: 'lock' }, `城镇${d.unlock_town_level}级解锁`) : h('div', { class: 'cnt' }, `已建 ${n}/${d.max_count}`));
      card.addEventListener('click', () => {
        if (block === 'locked') return this.ui.toast(`需要城镇 ${d.unlock_town_level} 级`, 'error');
        if (block === 'max_count') return this.ui.toast(`${d.building_name}已达数量上限`, 'error');
        dlg?.close();
        this.scene()?.startPlace(d.building_id);
      });
      grid.append(card);
    }
    dlg = this.ui.dialog({
      title: '建造', id: 'pk-build',
      body: h('div', {}, h('div', { class: 'pk-note', style: 'margin-bottom:10px' }, '选择建筑后拖动到空地放置。资源消耗将在 Phase 3 加入，目前建造免费。'), grid),
    });
  }

  destroy() {
    this.offs.forEach((f) => f());
    this.closeSheet(); this.bar?.remove(); this.bar = null;
  }
}
