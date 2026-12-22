import './styles/ui.css';
import { sfx } from '@/game/audio/AudioManager';
import { h, button, type ButtonOpts } from './components/dom';
import { DialogStack } from './components/DialogStack';

export interface DialogButton { label: string; variant?: ButtonOpts['variant']; onClick?: () => void | boolean | Promise<void | boolean>; id?: string; disabled?: boolean }
export interface DialogOpts {
  title: string;
  body: HTMLElement | string;
  buttons?: DialogButton[];
  closable?: boolean;      // 右上角 ✕ 和返回键是否可关闭
  onClose?: () => void;
  id?: string;
}
export interface DialogHandle { el: HTMLElement; body: HTMLElement; close: () => void }

/**
 * DOM UI 层：开始画面、HUD、弹窗、Toast。Phaser 负责世界渲染，文字类界面用 DOM 保证中文清晰、
 * 自动适配安全区域。DOM 只在状态变化时更新（事件驱动），不随帧刷新。
 */
export class UIManager {
  readonly root: HTMLElement;
  readonly screenLayer: HTMLElement;   // 开始画面 / HUD
  readonly dialogLayer: HTMLElement;
  private toastLayer: HTMLElement;
  readonly dialogs = new DialogStack();

  constructor(root = document.getElementById('ui-root')!) {
    this.root = root;
    this.screenLayer = h('div', { class: 'pk-layer', id: 'pk-screen' });
    this.dialogLayer = h('div', { class: 'pk-layer', id: 'pk-dialogs' });
    this.toastLayer = h('div', { class: 'pk-toasts' });
    root.append(this.screenLayer, this.dialogLayer, this.toastLayer);
    // 阻止 UI 上的触摸穿透到 Phaser 画布
    for (const ev of ['pointerdown', 'wheel', 'touchstart']) {
      this.dialogLayer.addEventListener(ev, (e) => e.stopPropagation());
    }
  }

  dialog(o: DialogOpts): DialogHandle {
    sfx('open');
    const closable = o.closable ?? true;
    const body = h('div', { class: 'pk-dialog-body' });
    if (typeof o.body === 'string') body.textContent = o.body; else body.append(o.body);

    let closed = false;
    let stackId = 0;
    const close = () => {
      if (closed) return;
      closed = true;
      this.dialogs.remove(stackId);
      backdrop.remove();
      o.onClose?.();
    };

    const head = h('div', { class: 'pk-dialog-head pk-title-text' }, o.title);
    if (closable) head.append(button('✕', close, { variant: 'red' }));
    head.querySelector('.pk-btn')?.classList.add('pk-close');

    const foot = h('div', { class: 'pk-dialog-foot' });
    for (const b of o.buttons ?? []) {
      foot.append(button(b.label, async () => {
        const r = await b.onClick?.();
        if (r !== false) close();
      }, { variant: b.variant, id: b.id, disabled: b.disabled }));
    }

    const dlg = h('div', { class: 'pk-dialog', role: 'dialog', id: o.id }, head, body, (o.buttons?.length ? foot : null));
    const backdrop = h('div', { class: 'pk-backdrop' }, dlg);
    if (closable) backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    this.dialogLayer.append(backdrop);
    stackId = this.dialogs.push(close, closable);
    return { el: dlg, body, close };
  }

  confirm(title: string, message: string, okLabel = '确定', variant: ButtonOpts['variant'] = 'green'): Promise<boolean> {
    return new Promise((resolve) => {
      let result = false;
      this.dialog({
        title, body: message, closable: true, id: 'pk-confirm',
        onClose: () => resolve(result),
        buttons: [
          { label: '取消', variant: 'wood', id: 'pk-confirm-cancel' },
          { label: okLabel, variant, id: 'pk-confirm-ok', onClick: () => { result = true; } },
        ],
      });
    });
  }

  alert(title: string, message: string | HTMLElement): Promise<void> {
    return new Promise((resolve) => {
      this.dialog({ title, body: message, onClose: resolve, buttons: [{ label: '知道了', variant: 'gold', id: 'pk-alert-ok' }] });
    });
  }

  toast(msg: string, kind: 'info' | 'ok' | 'error' = 'info') {
    if (kind === 'error') sfx('error');
    const t = h('div', { class: `pk-toast ${kind === 'info' ? '' : kind}` }, msg);
    this.toastLayer.append(t);
    while (this.toastLayer.children.length > 3) this.toastLayer.firstElementChild!.remove();
    setTimeout(() => t.remove(), 2500);
  }

  /** 返回键 / Esc：先关弹窗 */
  handleBack(): boolean { return this.dialogs.back(); }

  setScreen(el: HTMLElement | null) {
    this.screenLayer.replaceChildren(...(el ? [el] : []));
  }
}

/** 选择本地文件并读取为文本（Web 与 Android WebView 通用） */
export function pickTextFile(accept = '.json,application/json'): Promise<string | null> {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, style: 'display:none' });
    let settled = false;
    const finish = (v: string | null) => { if (settled) return; settled = true; input.remove(); resolve(v); };
    input.addEventListener('change', async () => {
      const f = input.files?.[0];
      if (!f || f.size > 5 * 1024 * 1024) return finish(null);
      try { finish(await f.text()); } catch { finish(null); }
    });
    // 用户取消选择（Chromium / Android WebView 支持 cancel 事件；不支持时 Promise 保持挂起，不影响游戏）
    input.addEventListener('cancel', () => setTimeout(() => { if (!input.files?.length) finish(null); }, 1000));
    document.body.append(input);
    input.click();
  });
}
