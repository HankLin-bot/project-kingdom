import { h, button, toggle, icon } from '../components/dom';
import type { UIManager } from '../UIManager';
import type { GameManager } from '@/game/managers/GameManager';
import { formatDateTime, sanitizeName } from '@/game/utils/format';

export interface SettingsActions {
  onRestore: (key: string) => void;
  onExport: () => void;
  onImport: () => void;
  onNewGame: () => void;
  onTitle: () => void;
}

export function openSettings(ui: UIManager, gm: GameManager, a: SettingsActions) {
  const s = gm.state!;
  const lastSave = h('span', { id: 'pk-last-save' }, formatDateTime(s.last_save_time));
  const off = gm.bus.on('save.completed', ({ at }) => { lastSave.textContent = formatDateTime(at); });

  // 自动备份列表（每 6 小时一份，保留 3 份）
  const backups = h('div', { id: 'pk-backups' }, h('div', { class: 'sub' }, '读取中…'));
  const renderBackups = async () => {
    const list = await gm.saves.snapshots();
    backups.replaceChildren(h('div', {},
      h('div', { class: 'pk-note', style: 'margin-bottom:6px' }, '游戏每 6 小时自动保留一份备份（最多 3 份），误操作时可以回到之前的进度。'),
      ...(list.length ? list.map((b) => h('div', { class: 'pk-row', 'data-backup': b.key },
        h('div', { class: 'grow' }, h('div', { class: 'label' }, formatDateTime(b.at)), h('div', { class: 'sub' }, `${b.name} · 城镇 ${b.town} 级`)),
        button('恢复', () => a.onRestore(b.key), { variant: 'wood', id: `pk-restore-${b.at}` })))
        : [h('div', { class: 'sub' }, '还没有备份')]),
      button('立即备份', async () => {
        try { await gm.saveNow(); await gm.saves.snapshot(gm.state!, Date.now(), 0); ui.toast('已备份', 'ok'); void renderBackups(); } catch (e) { ui.toast((e as Error).message, 'error'); }
      }, { variant: 'blue', block: true, id: 'pk-backup-now' })));
  };
  void renderBackups();

  const body = h('div', {},
    h('div', { class: 'pk-section' }, '声音'),
    h('div', { class: 'pk-row' }, h('div', { class: 'grow label' }, '音效'), toggle(gm.settings.sfx, (v) => gm.setSetting('sfx', v), 'pk-toggle-sfx')),
    h('div', { class: 'pk-row' }, h('div', { class: 'grow label' }, '音乐'), toggle(gm.settings.music, (v) => gm.setSetting('music', v), 'pk-toggle-music')),
    h('div', { class: 'pk-row' }, h('div', { class: 'grow label' }, '震动反馈'), toggle(gm.settings.vibrate, (v) => gm.setSetting('vibrate', v), 'pk-toggle-vibrate')),

    h('div', { class: 'pk-section' }, '画面'),
    h('div', { class: 'pk-row' },
      h('div', { class: 'grow' }, h('div', { class: 'label' }, '省电模式'), h('div', { class: 'sub' }, '降低分辨率并限制 30 帧，更省电、发热更少（重启游戏后生效）')),
      toggle(gm.settings.quality === 'saver', (v) => { void gm.setSetting('quality', v ? 'saver' : 'high'); ui.toast('重启游戏后生效', 'info'); }, 'pk-toggle-saver')),
    h('div', { class: 'pk-row' },
      h('div', { class: 'grow' }, h('div', { class: 'label' }, '高刷新率'), h('div', { class: 'sub' }, '不限制帧率（120Hz 屏幕可达 120 帧），画面更顺但更耗电；关闭时最高 60 帧（重启游戏后生效）')),
      toggle(gm.settings.highFps, (v) => { void gm.setSetting('highFps', v); ui.toast('重启游戏后生效', 'info'); }, 'pk-toggle-highfps')),
    h('div', { class: 'pk-row' }, h('div', { class: 'grow label' }, '显示帧率'), toggle(gm.settings.showFps, (v) => gm.setSetting('showFps', v), 'pk-toggle-fps')),

    h('div', { class: 'pk-section' }, '存档'),
    h('div', { class: 'pk-row' }, h('div', { class: 'grow' }, h('div', { class: 'label' }, '自动存档'), h('div', { class: 'sub' }, '上次保存：', lastSave))),
    h('div', { class: 'pk-row' },
      h('div', { class: 'grow' }, h('div', { class: 'label' }, '导出存档'), h('div', { class: 'sub' }, '保存为文件，可在手机与网页版之间迁移')),
      button('导出', a.onExport, { variant: 'blue', id: 'pk-export' })),
    h('div', { class: 'pk-row' },
      h('div', { class: 'grow' }, h('div', { class: 'label' }, '导入存档'), h('div', { class: 'sub' }, '用存档文件替换当前进度')),
      button('导入', a.onImport, { variant: 'wood', id: 'pk-settings-import' })),

    h('div', { class: 'pk-section' }, '自动备份'),
    backups,

    h('div', { class: 'pk-section' }, '其他'),
    h('div', { class: 'pk-row' }, h('div', { class: 'grow label' }, '返回开始画面'), button('返回', a.onTitle, { variant: 'wood', id: 'pk-to-title' })),
    h('div', { class: 'pk-row' }, h('div', { class: 'grow label' }, '开始新游戏'), button('新游戏', a.onNewGame, { variant: 'red', id: 'pk-settings-new' })),
    h('div', { class: 'pk-row' }, h('div', { class: 'grow sub', id: 'pk-version' }, `版本 ${__APP_VERSION__} · 存储：${gm.storage.name} · 平台：${gm.platform.platform}`)),
  );
  ui.dialog({ title: '设置', body, id: 'pk-settings', onClose: off });
}

export function openProfile(ui: UIManager, gm: GameManager) {
  const s = gm.state!;
  const input = h('input', { class: 'pk-input', id: 'pk-rename-input', maxlength: '12', value: s.player.name }) as HTMLInputElement;
  const body = h('div', {},
    h('div', { class: 'pk-row' }, h('div', { class: 'grow' }, h('div', { class: 'label' }, '领主等级'), h('div', { class: 'sub' }, `Lv.${s.player.level} · 经验 ${s.player.exp}`))),
    h('div', { class: 'pk-row' }, h('div', { class: 'grow' }, h('div', { class: 'label' }, '城镇等级'), h('div', { class: 'sub' }, `Lv.${gm.townLevel}（等于城堡等级）`))),
    h('div', { class: 'pk-row' }, h('div', { class: 'grow' }, h('div', { class: 'label' }, '建国时间'), h('div', { class: 'sub' }, formatDateTime(s.created_at)))),
    h('div', { class: 'pk-section' }, '领主名称'),
    input,
  );
  ui.dialog({
    title: '领主信息', body, id: 'pk-profile',
    buttons: [{
      label: '保存名称', variant: 'green', id: 'pk-rename-ok', onClick: () => {
        if (!sanitizeName(input.value)) { ui.toast('名称需为 1–12 个字', 'error'); return false; }
        gm.rename(input.value);
        ui.toast('名称已保存', 'ok');
      },
    }],
  });
}

export function openComingSoon(ui: UIManager, title: string, iconName: string, phase: string, lines: string[]) {
  ui.dialog({
    title, id: 'pk-coming',
    body: h('div', { style: 'text-align:center' },
      h('img', { src: `assets/icons/${iconName}.png`, style: 'width:88px;height:88px', alt: '' }),
      h('div', { style: 'font-weight:900;margin:6px 0' }, `${phase} 开放`),
      h('div', { style: 'text-align:left' }, ...lines.map((l) => h('div', { class: 'pk-row' }, l)))),
  });
}

export function openEvents(ui: UIManager) {
  ui.dialog({
    title: '事件与奖励', id: 'pk-events',
    body: h('div', { style: 'text-align:center' }, icon('ui_gift'), h('div', { style: 'margin-top:8px' }, '暂时没有新的事件。\n完成任务、战斗胜利和成就达成的奖励会在这里领取。')),
  });
}
