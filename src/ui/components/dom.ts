/** 极简 DOM 构建工具（不引入框架，减少包体积和 DOM 操作）。 */
type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, any> & { class?: string; style?: string; onClick?: (e: MouseEvent) => void };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.setAttribute('style', v);
    else if (k === 'onClick') el.addEventListener('click', v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

export const ICON = (name: string) => `assets/icons/${name}.png`;

export function icon(name: string, alt = '') {
  return h('img', { src: ICON(name), alt, draggable: 'false' });
}

export interface ButtonOpts { variant?: 'gold' | 'green' | 'red' | 'blue' | 'wood'; big?: boolean; block?: boolean; icon?: string; id?: string; disabled?: boolean }

export function button(label: string, onClick: () => void, o: ButtonOpts = {}) {
  const cls = ['pk-btn', o.variant && o.variant !== 'gold' ? o.variant : '', o.big ? 'big' : '', o.block ? 'block' : ''].filter(Boolean).join(' ');
  const b = h('button', { class: cls, id: o.id, type: 'button', disabled: o.disabled }, o.icon ? icon(o.icon) : null, label);
  b.addEventListener('click', (e) => { e.stopPropagation(); if (!b.disabled) onClick(); });
  return b;
}

export function progressBar(value: number, label = '') {
  const fill = h('i');
  const text = h('span');
  const el = h('div', { class: 'pk-progress' }, fill, text);
  const set = (v: number, l = '') => { fill.style.width = `${Math.max(0, Math.min(1, v)) * 100}%`; text.textContent = l; };
  set(value, label);
  return { el, set };
}

export function toggle(on: boolean, onChange: (v: boolean) => void, id?: string) {
  const t = h('button', { class: 'pk-toggle' + (on ? ' on' : ''), type: 'button', id, 'aria-pressed': String(on) });
  t.addEventListener('click', () => {
    on = !on; t.classList.toggle('on', on); t.setAttribute('aria-pressed', String(on)); onChange(on);
  });
  return t;
}
