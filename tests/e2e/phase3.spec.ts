import { test, expect, type Page } from '@playwright/test';
import { waitTitle, waitCity, newGame } from './helpers';

const errors = new WeakMap<object, string[]>();
test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  page.on('pageerror', (e) => list.push(e.message));
  errors.set(page, list);
});
test.afterEach(async ({ page }) => { expect(errors.get(page)).toEqual([]); });

const state = (page: Page) => page.evaluate(() => JSON.parse(JSON.stringify((window as any).__PK_GM__.state)));
const find = async (page: Page, id: string) => (await state(page)).buildings.find((b: any) => b.buildingId === id);
async function tapCell(page: Page, col: number, row: number) {
  await page.evaluate(([c, r]) => (window as any).__PK_CITY__.centerOnCell(c, r), [col, row]);
  await page.waitForTimeout(120);
  const p = await page.evaluate(([c, r]) => (window as any).__PK_CITY__.cellToScreen(c, r), [col, row]);
  await page.touchscreen.tap(p.x, p.y);
}
const setRes = (page: Page, r: Record<string, number>) => page.evaluate((r) => Object.assign((window as any).__PK_GM__.state.resources, r), r);

test('建造市政厅 → 宝石加速 → 城堡升级（资源不足时禁用并说明原因）→ 刷新后等级保留', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '升级者');
  const wood0 = (await state(page)).resources.wood;
  // 城堡：缺市政厅
  const castle = await find(page, 'castle');
  await tapCell(page, castle.col + 1, castle.row + 1);
  await expect(page.locator('#pk-b-upgrade')).toBeDisabled();
  await expect(page.locator('#pk-b-reason')).toContainText('市政厅');
  await page.keyboard.press('Escape');

  // 建市政厅（扣费）
  await page.click('[data-nav="build"]');
  await page.click('[data-build="town_hall"]');
  await page.waitForTimeout(500);
  await page.click('#pk-move-ok');
  const s1 = await state(page);
  expect(s1.resources.wood).toBeLessThanOrEqual(wood0 - 200 + 5);
  const th = s1.buildings.find((b: any) => b.buildingId === 'town_hall');
  expect(th.busyType).toBe('build');
  await tapCell(page, th.col, th.row);
  await expect(page.locator('#pk-b-speedup')).toBeVisible();
  await page.click('#pk-b-speedup');
  await page.click('#pk-confirm-ok');
  await expect.poll(async () => (await find(page, 'town_hall')).busyType).toBeNull();
  expect((await state(page)).resources.gem).toBeLessThan(20);
  await page.keyboard.press('Escape');

  // 城堡：资源不足
  await setRes(page, { wood: 100, stone: 50 });
  await tapCell(page, castle.col + 1, castle.row + 1);
  await expect(page.locator('#pk-b-reason')).toContainText('资源不足');
  await expect(page.locator('#pk-b-upgrade')).toBeDisabled();
  await expect(page.locator('.pk-cost .lack').first()).toBeVisible();
  // 资源足够后自动变为可点击
  await setRes(page, { wood: 1000, stone: 1000, gold: 1000 });
  await expect(page.locator('#pk-b-upgrade')).toBeEnabled({ timeout: 3000 });
  await page.click('#pk-b-upgrade');
  expect((await find(page, 'castle')).busyType).toBe('upgrade');
  await page.evaluate(() => { const b = (window as any).__PK_GM__.state.buildings.find((x: any) => x.buildingId === 'castle'); b.busyUntil = Date.now() - 1; });
  await expect(page.locator('#pk-b-level')).toHaveText('Lv.2', { timeout: 4000 });
  await expect(page.locator('#pk-hud-player')).toContainText('城镇 Lv.2');

  await page.waitForTimeout(1500);
  await page.reload(); await waitTitle(page); await page.click('#pk-continue'); await waitCity(page);
  expect((await find(page, 'castle')).level).toBe(2);
});

test('在线生产：几秒后木材增加；资源详情显示产量来源', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '生产');
  const w0 = (await state(page)).resources.wood;
  await page.waitForTimeout(4000);
  expect((await state(page)).resources.wood).toBeGreaterThan(w0);
  await page.click('[data-res="wood"]');
  await expect(page.locator('#pk-resource-detail')).toBeVisible();
  await expect(page.locator('#pk-resource-detail')).toContainText('伐木场');
  await expect(page.locator('#pk-resource-detail')).toContainText('/ 小时');
});

test('工人管理：撤下工人后产能下降，再安排回去', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '工头');
  const farm = await find(page, 'farm');
  await tapCell(page, farm.col, farm.row);
  await page.click('#pk-b-workers');
  await expect(page.locator('#pk-workers-count')).toHaveText('2/2');
  await page.locator('#pk-workers .pk-res-row').first().locator('button', { hasText: '撤下' }).click();
  await expect(page.locator('#pk-workers-count')).toHaveText('1/2');
  await page.locator('#pk-workers .pk-res-row button', { hasText: '安排' }).first().click();
  await expect(page.locator('#pk-workers-count')).toHaveText('2/2');
});

test('居民面板：休息、一键安排', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '村长');
  // 体力满的居民不能休息；让第一位居民累一些
  await page.evaluate(() => { (window as any).__PK_GM__.state.residents[0].health = 60; });
  await page.click('#pk-residents-btn');
  await expect(page.locator('#pk-pop')).toHaveText(/^4\/12$/);
  await expect(page.locator('#pk-residents .pk-res-row').nth(1).locator('button', { hasText: '体力满' })).toBeDisabled();
  const row = page.locator('#pk-residents .pk-res-row').first();
  await row.locator('button', { hasText: '休息' }).click();
  await expect(page.locator('#pk-residents .pk-res-row').first()).toContainText('休息中');
  const s = await state(page);
  expect(s.residents.filter((r: any) => r.status === 'resting')).toHaveLength(1);
  await page.evaluate(() => { const r = (window as any).__PK_GM__.state.residents.find((x: any) => x.status === 'resting'); r.status = 'idle'; });
  await page.click('#pk-auto-assign');
  await expect.poll(async () => (await state(page)).residents.filter((r: any) => r.status === 'working').length).toBe(4);
});

test('离线收益：离开 2 小时后回来弹出收益并增加资源', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '旅行者');
  await page.evaluate(async () => {
    const gm = (window as any).__PK_GM__;
    gm.stopTimers();
    gm.state.resources.wood = 100;
    gm.state.last_tick_time = Date.now() - 2 * 3600_000;
    await gm.saveNow();
  });
  await page.reload(); await waitTitle(page); await page.click('#pk-continue'); await waitCity(page);
  await expect(page.locator('#pk-offline')).toBeVisible({ timeout: 3000 });
  await expect(page.locator('#pk-offline')).toContainText('你离开了 2时');
  await expect(page.locator('#pk-offline .big')).toBeVisible();
  const s = await state(page);
  expect(s.resources.wood).toBeGreaterThan(300);
  expect(s.residents.length).toBeGreaterThan(4); // 两小时内有新居民到来
  await page.click('#pk-offline-ok');
});
