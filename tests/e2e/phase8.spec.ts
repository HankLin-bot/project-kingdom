import { test, expect } from '@playwright/test';
import { waitTitle, waitCity, newGame } from './helpers';

const errors = new WeakMap<object, string[]>();
test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  page.on('pageerror', (e) => list.push(e.message));
  errors.set(page, list);
});
test.afterEach(async ({ page }) => { expect(errors.get(page)).toEqual([]); });

const played = (page: any) => page.evaluate(() => [...(window as any).__PK_AUDIO__.played]);

test('音效与音乐：真实操作触发音效、切换场景换音乐、设置中关闭后不再播放', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '乐师');
  await expect.poll(() => page.evaluate(() => (window as any).__PK_AUDIO__.currentMusic)).toBe('music_city');
  await page.click('[data-nav="build"]');
  expect(await played(page)).toEqual(expect.arrayContaining(['click', 'open']));
  await page.keyboard.press('Escape');
  // 战斗：开火、击杀、波次号角
  await page.evaluate(() => (window as any).__PK_APP__.startBattle('L1'));
  await page.waitForFunction(() => !!(window as any).__PK_BATTLE__?.sim);
  await expect.poll(() => page.evaluate(() => (window as any).__PK_AUDIO__.currentMusic)).toBe('music_battle');
  await page.evaluate(() => { const sim = (window as any).__PK_BATTLE__.sim; sim.gold += 500; sim.map.spots.filter((s: any) => s.kind === 'tower').slice(0, 4).forEach((s: any) => sim.build(s.id, 'arrow')); });
  await page.click('#pk-bt-wave-btn');
  await expect.poll(async () => { const p = await played(page); return ['build', 'horn', 'arrow', 'die'].every((k) => p.includes(k)); }, { timeout: 20000 }).toBe(true);
  // 关闭音效和音乐
  await page.click('#pk-bt-pause');
  await page.evaluate(async () => { const gm = (window as any).__PK_GM__; await gm.setSetting('sfx', false); await gm.setSetting('music', false); });
  expect(await page.evaluate(() => (window as any).__PK_AUDIO__.currentMusic)).toBeNull();
  const n = (await played(page)).length;
  await page.click('#pk-bt-resume');
  await page.waitForTimeout(1500);
  expect((await played(page)).length).toBe(n);
});

test('设置：帧率上限、震动、帧率显示、省电模式（重启后画布为 1 倍分辨率）', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '省电');
  const w2 = await page.evaluate(() => (window as any).__PK_GAME__.scale.width);
  const css = await page.evaluate(() => window.innerWidth);
  expect(w2).toBe(css * 2); // Pixel 7 像素密度 2.625 → 2 倍
  expect(await page.evaluate(() => (window as any).__PK_GAME__.loop.fpsLimit)).toBe(60); // 默认最高 60 帧
  // 建筑完成时震动（交给平台层）
  await page.evaluate(() => { const gm = (window as any).__PK_GM__; const f = gm.state.buildings.find((b: any) => b.buildingId === 'farm'); gm.state.resources.gem = 99; gm.state.buildings.find((b: any) => b.buildingId === 'castle').level = 3; gm.buildings.upgrade(f.instanceId); gm.buildings.speedUp(f.instanceId); });
  await expect.poll(() => page.evaluate(() => (window as any).__PK_AUDIO__.vibrated.length)).toBeGreaterThan(0);
  await page.click('#pk-settings-btn');
  await page.click('#pk-toggle-fps');
  await expect(page.locator('#pk-fps')).toContainText('FPS', { timeout: 2000 });
  await page.click('#pk-toggle-highfps');
  await page.click('#pk-toggle-saver');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await page.reload(); await waitTitle(page);
  expect(await page.evaluate(() => (window as any).__PK_GAME__.scale.width)).toBe(css);
  expect(await page.evaluate(() => (window as any).__PK_GAME__.loop.fpsLimit)).toBe(30); // 省电模式优先
  await page.click('#pk-continue'); await waitCity(page);
  // 1 倍分辨率下点击建筑仍然准确
  const castle = await page.evaluate(() => (window as any).__PK_GM__.state.buildings.find((b: any) => b.buildingId === 'castle'));
  const p = await page.evaluate(([c, r]) => (window as any).__PK_CITY__.cellToScreen(c, r), [castle.col + 1, castle.row + 1]);
  await page.touchscreen.tap(p.x, p.y);
  await expect(page.locator('#pk-building-sheet .t')).toHaveText('城堡');
  await expect(page.locator('#pk-fps')).toContainText('1x');
});

test('自动备份：立即备份 → 进度变化 → 从备份恢复', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '备份');
  await page.click('#pk-settings-btn');
  await expect(page.locator('#pk-backups [data-backup]')).toHaveCount(1); // 新游戏首次保存时自动备份
  await page.evaluate(() => { (window as any).__PK_GM__.state.resources.gold = 777; });
  await page.click('#pk-backup-now');
  await expect(page.locator('#pk-backups [data-backup]')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await page.evaluate(async () => { const gm = (window as any).__PK_GM__; gm.state.resources.gold = 5; gm.state.player.name = '改过了'; await gm.saveNow(); });
  await page.click('#pk-settings-btn');
  await page.locator('#pk-backups [data-backup] .pk-btn').first().click();
  await page.click('#pk-confirm-ok');
  await waitCity(page);
  await expect(page.locator('#pk-hud-name')).toHaveText('备份');
  expect(await page.evaluate(() => Math.floor((window as any).__PK_GM__.state.resources.gold))).toBeGreaterThanOrEqual(777);
});

test('高刷新率：开启后重启不限帧率', async ({ page }) => {
  await page.goto('/'); await waitTitle(page);
  await page.evaluate(async () => { await (window as any).__PK_GM__.setSetting('highFps', true); });
  await page.reload(); await waitTitle(page);
  expect(await page.evaluate(() => (window as any).__PK_GAME__.loop.fpsLimit)).toBe(0);
});
