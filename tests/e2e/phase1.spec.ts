import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitTitle, waitCity, newGame, idbPut } from './helpers';

const errors = new WeakMap<object, string[]>();
test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  page.on('pageerror', (e) => list.push(e.message));
  errors.set(page, list);
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
});

test('新游戏 → 改名 → 刷新 → 继续，进度一致', async ({ page }) => {
  await page.goto('/');
  await waitTitle(page);
  await expect(page.locator('#pk-continue')).toHaveCount(0);
  await newGame(page, '亚瑟');

  await page.click('#pk-hud-player');
  await page.fill('#pk-rename-input', '圆桌之王');
  await page.click('#pk-rename-ok');
  await expect(page.locator('#pk-hud-name')).toHaveText('圆桌之王');

  await page.reload();
  await waitTitle(page);
  await expect(page.locator('#pk-title .info')).toContainText('圆桌之王');
  await page.click('#pk-continue');
  await waitCity(page);
  await expect(page.locator('#pk-hud-name')).toHaveText('圆桌之王');
  await expect(page.locator('[data-res="gold"]')).toContainText('300');
});

test('返回键：关闭弹窗、世界地图回主城；所有导航按钮有效', async ({ page }) => {
  await page.goto('/');
  await waitTitle(page);
  await newGame(page, '测试');
  await page.click('#pk-settings-btn');
  await expect(page.locator('#pk-settings')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#pk-settings')).toHaveCount(0);

  await page.click('[data-nav="world"]');
  await expect(page.locator('[data-nav="world"]')).toContainText('主城');
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => (window as any).__PK_APP__.router.current)).toBe('WorldMap');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-nav="world"]')).toContainText('世界');
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => (window as any).__PK_APP__.router.current)).toBe('MainCity');

  await page.click('[data-nav="hero"]');
  await expect(page.locator('#pk-hero-ui')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#pk-hero-ui')).toHaveCount(0);
  await expect(page.locator('#pk-hud')).toBeVisible();
  for (const k of ['build', 'tech', 'quest']) {
    await page.click(`[data-nav="${k}"]`);
    await expect(page.locator('.pk-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.pk-dialog')).toHaveCount(0);
  }
  await page.click('#pk-events-btn');
  await expect(page.locator('#pk-events')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.click('#pk-quest-card');
  await expect(page.locator('.pk-dialog')).toBeVisible();
});

test('导出存档 → 在全新设备上导入', async ({ page, browser }) => {
  await page.goto('/');
  await waitTitle(page);
  await newGame(page, '迁移者');
  await page.click('#pk-settings-btn');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#pk-export')]);
  expect(dl.suggestedFilename()).toMatch(/^project-kingdom-\d{8}-\d{4}\.json$/);
  const file = await dl.path();
  const json = JSON.parse(readFileSync(file, 'utf8'));
  expect(json.format).toBe('project-kingdom-save');

  const ctx2 = await browser.newContext({ ...test.info().project.use });
  const p2 = await ctx2.newPage();
  await p2.goto('/');
  await waitTitle(p2);
  const [chooser] = await Promise.all([p2.waitForEvent('filechooser'), p2.click('#pk-import')]);
  await chooser.setFiles(file);
  await waitCity(p2);
  await expect(p2.locator('#pk-hud-name')).toHaveText('迁移者');
  await ctx2.close();
});

test('导入损坏的文件：提示错误且不影响当前存档', async ({ page }) => {
  await page.goto('/');
  await waitTitle(page);
  await newGame(page, '原领主');
  // 浏览器文件选择器对含中文/全角字符的路径支持不稳定，测试文件放在 ASCII 临时目录
  const bad = join(mkdtempSync(join(tmpdir(), 'pk-')), 'bad.json');
  writeFileSync(bad, '{"format":"project-kingdom-save","state":{},"checksum":"0"}');
  await page.click('#pk-settings-btn');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#pk-settings-import')]);
  await chooser.setFiles(bad);
  await page.click('#pk-confirm-ok');
  await expect(page.locator('.pk-dialog-head', { hasText: '导入失败' })).toBeVisible();
  await page.click('#pk-alert-ok');
  await expect(page.locator('#pk-hud-name')).toHaveText('原领主');
});

test('主存档损坏 → 自动从备份恢复', async ({ page }) => {
  await page.goto('/');
  await waitTitle(page);
  await newGame(page, '备份测试');
  await page.click('#pk-hud-player');
  await page.fill('#pk-rename-input', '备份测试2');
  await page.click('#pk-rename-ok');
  await page.waitForTimeout(300);
  await idbPut(page, 'save.main', '{"format":"project-kingdom-save","trunc');
  await page.reload();
  await waitTitle(page);
  await expect(page.locator('.pk-dialog-head', { hasText: '存档已恢复' })).toBeVisible();
  await page.click('#pk-alert-ok');
  await page.click('#pk-continue');
  await waitCity(page);
  await expect(page.locator('#pk-hud-name')).toHaveText(/备份测试/);
});

test('断网后仍能启动并继续游戏', async ({ page, context }) => {
  await page.goto('/');
  await waitTitle(page);
  await newGame(page, '离线');
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.ready).active, null, { timeout: 20_000 });
  await page.reload(); await waitTitle(page);
  await context.setOffline(true);
  await page.reload();
  await waitTitle(page);
  await page.click('#pk-continue');
  await waitCity(page);
  await expect(page.locator('#pk-hud-name')).toHaveText('离线');
  // 后续阶段加入的素材（音效、音乐、世界地图图标、士兵）离线也能取到
  const ok = await page.evaluate(async () => {
    const urls = ['assets/audio/click.ogg', 'assets/audio/music_city.ogg', 'assets/world/boss.png', 'assets/soldiers/cavalry.png', 'assets/heroes/mel.png'];
    return Promise.all(urls.map(async (u) => (await fetch(u)).ok));
  });
  expect(ok).toEqual([true, true, true, true, true]);
  // 离线进入世界地图与战斗
  await page.click('[data-nav="world"]');
  await page.waitForFunction(() => (window as any).__PK_WORLD__?.sys.isActive());
});
