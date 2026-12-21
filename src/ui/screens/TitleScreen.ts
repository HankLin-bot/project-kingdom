import { h, button } from '../components/dom';
import type { UIManager } from '../UIManager';
import type { GameManager } from '@/game/managers/GameManager';
import { formatDateTime } from '@/game/utils/format';

export interface TitleActions {
  onContinue: () => void;
  onNewGame: () => void;
  onImport: () => void;
}

export const APP_VERSION = __APP_VERSION__;

/** 开始画面菜单（背景由 TitleScene 绘制） */
export function buildTitleScreen(ui: UIManager, gm: GameManager, a: TitleActions): HTMLElement {
  const load = gm.lastLoad;
  const menu = h('div', { class: 'pk-menu' });

  if (load.status === 'ok' || load.status === 'recovered') {
    const s = load.state;
    menu.append(
      button('继续游戏', a.onContinue, { variant: 'green', big: true, block: true, id: 'pk-continue' }),
      h('div', { class: 'info' }, `${s.player.name} · 上次保存 ${formatDateTime(s.last_save_time)}`),
    );
  }
  menu.append(
    button('新游戏', a.onNewGame, { big: true, block: true, id: 'pk-new' }),
    button('导入存档', a.onImport, { variant: 'wood', block: true, id: 'pk-import' }),
  );

  const el = h('div', { class: 'pk-title-screen', id: 'pk-title' },
    h('div', { class: 'pk-logo' },
      h('div', { class: 'main pk-title-text' }, '王国物语'),
      h('div', { class: 'sub' }, 'PROJECT KINGDOM')),
    menu,
    h('div', { class: 'pk-version' }, `v${APP_VERSION} · ${gm.platform.platform === 'android' ? 'Android' : 'Web'}`),
  );

  // 存档异常提示
  if (load.status === 'recovered') {
    queueMicrotask(() => ui.alert('存档已恢复', `主存档读取失败（${load.error}），已自动使用最近一次备份。可能会丢失最后几十秒的进度。`));
  } else if (load.status === 'corrupt') {
    queueMicrotask(() => ui.alert('存档无法读取',
      `存档和备份都已损坏（${load.error}）。\n\n你可以导入之前导出的存档，或开始新游戏。开始新游戏前，损坏的数据会另外保留一份，不会被删除。`));
  }
  return el;
}

/** 新游戏：输入领主名称 */
export function askLordName(ui: UIManager, hasSave: boolean): Promise<string | null> {
  return new Promise((resolve) => {
    let result: string | null = null;
    const input = h('input', { class: 'pk-input', id: 'pk-name-input', maxlength: '12', value: '领主', enterkeyhint: 'done' }) as HTMLInputElement;
    const body = h('div', {},
      h('div', { style: 'margin-bottom:8px' }, '领主大人，请留下您的名号：'),
      input,
      hasSave ? h('div', { class: 'pk-note warn', style: 'margin-top:12px' }, '开始新游戏会覆盖当前存档。如需保留，请先在游戏内「设置 → 导出存档」。') : null,
    );
    ui.dialog({
      title: '新的王国', body, id: 'pk-newgame',
      onClose: () => resolve(result),
      buttons: [
        { label: '取消', variant: 'wood' },
        { label: '建立王国', variant: 'green', id: 'pk-newgame-ok', onClick: () => { result = input.value; } },
      ],
    });
    setTimeout(() => input.select(), 50);
  });
}
