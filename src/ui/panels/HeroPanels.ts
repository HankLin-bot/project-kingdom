import { h, button, icon } from '../components/dom';
import { spriteThumb } from '../components/sprites';
import type { UIManager } from '../UIManager';
import type { GameManager } from '@/game/managers/GameManager';
import { HEROES, HERO_BY_ID, ITEMS, ITEM_BY_ID, CLASS_NAME, SLOT_NAME, MAX_STAR, type Slot } from '@/game/heroes/data';
import { xpNeed } from '@/game/heroes/stats';
import { costChips } from './EconomyPanels';
import { sfx } from '@/game/audio/AudioManager';
import { formatNum } from '@/game/utils/format';

const face = (id: string, hgt = 60) => spriteThumb('heroes', id, hgt);
const itemIcon = (itemId: string) => h('img', { src: `assets/icons/eq_${itemId}.png`, alt: '' });

/**
 * 英雄大厅界面：顶部返回与资源；底部抽屉 = 英雄标签 + 详情（等级经验、属性、装备、技能、操作）。
 */
export class HeroUI {
  readonly el: HTMLElement;
  private tabs: HTMLElement;
  private body: HTMLElement;
  private goldEl = h('b', {});
  private gemEl = h('b', {});
  private selected: string;
  private offs: Array<() => void> = [];

  constructor(private ui: UIManager, private gm: GameManager, onBack: () => void, private game: Phaser.Game) {
    this.selected = gm.heroes.formation[0] ?? gm.heroes.list[0]?.hero_id ?? HEROES[0].hero_id;
    const back = button('← 返回', onBack, { variant: 'wood', id: 'pk-hero-back' });
    this.tabs = h('div', { class: 'pk-hero-tabs', id: 'pk-hero-tabs' });
    this.body = h('div', { class: 'pk-hero-body', id: 'pk-hero-body' });
    this.el = h('div', { class: 'pk-hero-ui', id: 'pk-hero-ui' },
      h('div', { class: 'pk-hero-top' }, back, h('div', { class: 'ttl' }, '英雄'),
        h('div', { class: 'pk-bt-chip' }, icon('res_gold'), this.goldEl), h('div', { class: 'pk-bt-chip' }, icon('res_gem'), this.gemEl)),
      h('div', { class: 'pk-hero-sheet' }, this.tabs, this.body));
    for (const ev of ['pointerdown', 'wheel', 'touchstart']) this.el.addEventListener(ev, (e) => e.stopPropagation());
    this.offs.push(gm.bus.on('hero.changed', () => this.render()), gm.bus.on('resource.changed', () => this.renderRes()));
    this.render();
  }

  private renderRes() {
    this.goldEl.textContent = formatNum(this.gm.resources.amount('gold'));
    this.gemEl.textContent = formatNum(this.gm.resources.amount('gem'));
  }

  select(id: string) {
    this.selected = id;
    this.game.events.emit('hero.select', id);
    this.render();
  }

  render() {
    this.renderRes();
    const hm = this.gm.heroes;
    // 标签：已拥有在前
    const order = [...HEROES].sort((a, b) => Number(hm.owned(b.hero_id)) - Number(hm.owned(a.hero_id)) || a.order - b.order);
    this.tabs.replaceChildren(...order.map((d) => {
      const own = hm.get(d.hero_id);
      const t = h('button', { type: 'button', class: `pk-hero-tab${d.hero_id === this.selected ? ' on' : ''}${own ? '' : ' locked'}`, 'data-hero': d.hero_id, style: `background:${d.color}` },
        face(d.hero_id, 60),
        own ? h('span', { class: 'lv' }, `Lv.${own.level}`) : null,
        h('span', { class: 'r', style: `color:${d.rarity === 'SSR' ? '#ffd84a' : d.rarity === 'SR' ? '#8ec5ff' : '#cfe8b0'}` }, d.rarity),
        hm.formation.includes(d.hero_id) ? h('span', { class: 'team', title: '已上阵' }) : null);
      t.addEventListener('click', () => this.select(d.hero_id));
      return t;
    }));
    this.renderBody();
  }

  private act(fn: () => unknown, ok?: string) {
    try { fn(); sfx('coin'); if (ok) this.ui.toast(ok, 'ok'); } catch (e) { this.ui.toast((e as Error).message, 'error'); }
    this.render();
  }

  private renderBody() {
    const hm = this.gm.heroes;
    const id = this.selected;
    const d = HERO_BY_ID[id];
    const hs = hm.get(id);
    const head = h('div', { class: 'pk-hero-name' }, h('b', {}, d.name), h('span', {}, d.title), h('span', { class: `pk-rar ${d.rarity}` }, d.rarity), h('span', { class: 'pk-mini' }, CLASS_NAME[d.hero_class]),
      hs ? h('span', { class: 'pk-hero-stars' }, '★'.repeat(hs.star_level) + '☆'.repeat(MAX_STAR - hs.star_level)) : null);

    if (!hs) {
      const rc = hm.recruitInfo(id);
      this.body.replaceChildren(h('div', {}, head,
        h('div', { class: 'sub', style: 'margin:6px 0' }, d.lore),
        this.statGrid(d.base),
        h('div', { class: 'pk-section' }, '技能'), ...d.skills.map((_, i) => this.skillRow(d.hero_id, i as 0 | 1 | 2, null)),
        h('div', { class: 'pk-section' }, '招募'),
        h('div', { class: 'pk-row' }, h('span', { class: 'grow' }, costChips(this.gm, rc.cost)),
          button('招募', () => this.act(() => hm.recruit(id), `${d.name}加入了你的队伍！`), { variant: 'green', disabled: !!rc.block, id: 'pk-hero-recruit' })),
        rc.block ? h('div', { class: 'pk-sheet-reason' }, rc.block) : null));
      return;
    }

    const st = hm.stats(id);
    const need = xpNeed(hs.level);
    const capped = hs.level >= hm.levelCap;
    const tr = hm.trainInfo(id);
    const sr = hm.starInfo(id);
    const inTeam = hm.formation.includes(id);
    this.body.replaceChildren(h('div', {}, head,
      h('div', { style: 'display:flex;align-items:center;gap:8px;margin-top:4px' },
        h('b', { id: 'pk-hero-level' }, `Lv.${hs.level}`), h('span', { class: 'sub' }, `/ ${hm.levelCap}`),
        h('div', { class: 'pk-xpbar', style: 'flex:1' }, h('i', { style: `width:${capped ? 100 : (hs.experience / need) * 100}%` }), h('span', {}, capped ? '已达上限' : `${hs.experience}/${need}`)),
        h('b', {}, `战力 ${hm.power(id)}`)),
      this.statGrid(st),
      h('div', { class: 'pk-section' }, '装备'),
      h('div', { class: 'pk-slots' }, ...(['weapon', 'armor', 'accessory'] as Slot[]).map((slot) => {
        const uid = hs.equipment[slot];
        const it = uid ? this.gm.state!.items.find((x) => x.uid === uid) : null;
        const idef = it ? ITEM_BY_ID[it.item_id] : null;
        const el = h('div', { class: `pk-slot${idef ? ' has' : ''}`, 'data-slot': slot },
          idef ? itemIcon(idef.item_id) : h('div', { style: 'font-size:28px;line-height:40px;color:#b08a52' }, '+'),
          h('div', { style: 'font-weight:800' }, idef ? idef.name : SLOT_NAME[slot]),
          idef ? h('div', { class: 'sub' }, statText(idef.stats)) : null);
        el.addEventListener('click', () => this.pickItem(id, slot));
        return el;
      })),
      h('div', { class: 'pk-section' }, '技能'),
      ...d.skills.map((_, i) => this.skillRow(id, i as 0 | 1 | 2, hs.skills[i] ?? null)),
      h('div', { class: 'pk-hero-acts' },
        button(inTeam ? '下阵' : '上阵', () => this.act(() => hm.toggleFormation(id)), { variant: inTeam ? 'wood' : 'blue', id: 'pk-hero-team' }),
        button(`训练 +${tr.xp}经验`, () => this.act(() => hm.train(id)), { variant: 'green', disabled: !!tr.block, id: 'pk-hero-train' }),
        button(hs.star_level >= MAX_STAR ? '已满星' : '升星', () => this.act(() => hm.starUp(id), `${d.name}升到 ${hm.get(id)!.star_level} 星！`), { variant: 'gold', disabled: !!sr.block, id: 'pk-hero-star' })),
      h('div', { class: 'pk-row', style: 'font-size:12px' }, h('span', { class: 'grow' }, '训练费用'), costChips(this.gm, tr.cost)),
      tr.block ? h('div', { class: 'pk-sheet-reason' }, `训练：${tr.block}`) : null,
      hs.star_level < MAX_STAR ? h('div', { class: 'pk-row', style: 'font-size:12px' }, h('span', { class: 'grow' }, `升到 ${hs.star_level + 1} 星（全属性 +15%）`), costChips(this.gm, sr.cost)) : null,
      sr.block && hs.star_level < MAX_STAR ? h('div', { class: 'pk-sheet-reason' }, `升星：${sr.block}`) : null,
      h('div', { class: 'sub', style: 'margin-top:6px' }, d.lore),
    ));
  }

  private statGrid(s: { hp: number; attack: number; defense: number; speed: number; interval?: number; range?: number; magic?: boolean }) {
    return h('div', { class: 'pk-statgrid', id: 'pk-hero-stats' },
      h('div', {}, h('b', { 'data-stat': 'hp' }, String(s.hp)), '生命'),
      h('div', {}, h('b', { 'data-stat': 'attack' }, String(s.attack)), s.magic ? '魔攻' : '攻击'),
      h('div', {}, h('b', { 'data-stat': 'defense' }, String(s.defense)), '护甲'),
      h('div', {}, h('b', {}, s.range && s.range > 1.2 ? `${s.range}` : '近战'), '射程'));
  }

  private skillRow(id: string, i: 0 | 1 | 2, lv: number | null) {
    const d = HERO_BY_ID[id];
    const sk = d.skills[i];
    const hm = this.gm.heroes;
    const up = lv != null && i < 2 ? hm.skillInfo(id, i as 0 | 1) : null;
    return h('div', { class: 'pk-skillrow' },
      h('div', { class: 'ic', style: `background:${sk.type === 'passive' ? '#6b5a40' : d.color}` }, sk.name.slice(0, 2)),
      h('div', { class: 'tx' }, h('b', {}, sk.name), ' ', h('span', { class: 'pk-mini' }, sk.type === 'passive' ? '被动' : `冷却 ${sk.cooldown}s`), lv != null && i < 2 ? h('span', { class: 'pk-mini blue', style: 'margin-left:4px' }, `Lv.${lv}`) : null,
        h('div', { class: 'sub' }, sk.desc, i < 2 ? '（每级效果 +20%）' : ''),
        up?.block && up.block !== '技能已满级' ? h('div', { class: 'pk-sheet-reason', style: 'margin:2px 0 0' }, up.block) : null),
      up ? button(up.block === '技能已满级' ? '满级' : `升级 ${up.cost.gold ?? ''}`, () => this.act(() => hm.skillUp(id, i as 0 | 1)), { variant: 'green', disabled: !!up.block, id: `pk-skill-up-${i}` }) : null);
  }

  /** 选择装备：背包中该部位的装备 + 可打造的配方 */
  private pickItem(heroId: string, slot: Slot) {
    const hm = this.gm.heroes;
    const s = this.gm.state!;
    const body = h('div', {});
    let dlg: { close: () => void } | null = null;
    const render = () => {
      const cur = hm.get(heroId)!.equipment[slot];
      const owned = s.items.filter((i) => ITEM_BY_ID[i.item_id].slot === slot);
      body.replaceChildren(h('div', {},
        cur ? button('卸下当前装备', () => { hm.unequip(heroId, slot); dlg?.close(); this.render(); }, { variant: 'wood', block: true, id: 'pk-unequip' }) : null,
        h('div', { class: 'pk-section' }, '背包'),
        ...(owned.length ? owned.map((it) => {
          const d = ITEM_BY_ID[it.item_id];
          const holder = hm.holder(it.uid);
          return h('div', { class: 'pk-row' }, itemIcon(d.item_id),
            h('div', { class: 'grow' }, h('div', { class: 'label' }, d.name, ` · ${['', '普通', '精良', '传说'][d.tier]}`), h('div', { class: 'sub' }, statText(d.stats) + (holder ? ` · 装备于 ${HERO_BY_ID[holder.hero_id].name}` : ''))),
            button(it.uid === cur ? '已装备' : '装备', () => { hm.equip(heroId, it.uid); dlg?.close(); this.render(); this.ui.toast(`装备了${d.name}`, 'ok'); }, { variant: 'green', disabled: it.uid === cur, id: `pk-equip-${it.uid}` }));
        }) : [h('div', { class: 'sub', style: 'padding:6px' }, '背包里没有这类装备。通关第 2、4、6 关会掉落装备，也可以在铁匠铺打造。')]),
        h('div', { class: 'pk-section' }, '铁匠铺打造'),
        ...ITEMS.filter((d) => d.slot === slot).map((d) => {
          const c = hm.craftInfo(d.item_id);
          return h('div', {}, h('div', { class: 'pk-row' }, itemIcon(d.item_id),
            h('div', { class: 'grow' }, h('div', { class: 'label' }, d.name), h('div', { class: 'sub' }, statText(d.stats)), costChips(this.gm, d.cost)),
            button('打造', () => { try { hm.craft(d.item_id); this.ui.toast(`打造了${d.name}`, 'ok'); } catch (e) { this.ui.toast((e as Error).message, 'error'); } render(); }, { variant: 'blue', disabled: !!c.block, id: `pk-craft-${d.item_id}` })),
            c.block ? h('div', { class: 'pk-sheet-reason' }, c.block) : null);
        })));
    };
    render();
    dlg = this.ui.dialog({ title: `${HERO_BY_ID[heroId].name}的${SLOT_NAME[slot]}`, body, id: 'pk-item-picker' });
  }

  destroy() { this.offs.forEach((f) => f()); this.el.remove(); }
}

function statText(s: Partial<Record<string, number>>) {
  const N: Record<string, string> = { attack: '攻击', hp: '生命', defense: '护甲', speed: '移速' };
  return Object.entries(s).map(([k, v]) => `${N[k]} +${v}`).join(' ');
}
