import { test, expect, type Page } from '@playwright/test';
import { waitTitle, waitCity, newGame } from './helpers';

const errors = new WeakMap<object, string[]>();
test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  page.on('pageerror', (e) => list.push(e.message));
  errors.set(page, list);
});
test.afterEach(async ({ page }) => { expect(errors.get(page)).toEqual([]); });

/** 格子中心的屏幕坐标 */
const cellXY = (page: Page, col: number, row: number) =>
  page.evaluate(([c, r]) => (window as any).__PK_CITY__.cellToScreen(c, r), [col, row]);
const buildings = (page: Page) => page.evaluate(() => JSON.parse(JSON.stringify((window as any).__PK_GM__.state.buildings)));
const find = async (page: Page, id: string) => (await buildings(page)).find((b: any) => b.buildingId === id);
/** 先把相机对准某格再点击（保证在屏幕内） */
async function tapCell(page: Page, col: number, row: number) {
  await page.evaluate(([c, r]) => (window as any).__PK_CITY__.centerOnCell(c, r), [col, row]);
  await page.waitForTimeout(100);
  const p = await cellXY(page, col, row);
  await page.touchscreen.tap(p.x, p.y);
}
/** 找一块足够大的空地 */
const freeSpot = (page: Page, w: number, h: number, nc: number, nr: number) =>
  page.evaluate(([w, h, c, r]) => (window as any).__PK_GM__.buildings.map.findFreeSpot(w, h, c, r), [w, h, nc, nr]);

test('点击建筑弹出操作面板；城堡不可拆除', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '领主');
  const castle = await find(page, 'castle');
  await tapCell(page, castle.col + 1, castle.row + 1);
  await expect(page.locator('#pk-building-sheet')).toBeVisible();
  await expect(page.locator('#pk-building-sheet .t')).toHaveText('城堡');
  await expect(page.locator('#pk-b-remove')).toHaveCount(0);
  await page.click('#pk-b-info');
  await expect(page.locator('#pk-building-info')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape'); // 再按返回关闭操作面板
  await expect(page.locator('#pk-building-sheet')).toHaveCount(0);
});

test('从建造列表放置民居 → 建造中 → 完成 → 刷新后仍在', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '建设者');
  const before = (await buildings(page)).length;
  await page.click('[data-nav="build"]');
  await page.click('[data-build="house"]');
  await expect(page.locator('#pk-movebar')).toBeVisible();
  await page.waitForTimeout(500); // 等待相机平移到新建筑
  // 点一块确定的空地
  const spot = await freeSpot(page, 1, 1, 6, 16);
  await tapCell(page, spot.col, spot.row);
  await expect(page.locator('#pk-move-ok')).toBeEnabled();
  await page.click('#pk-move-ok');
  await expect(page.locator('#pk-movebar')).toHaveCount(0);
  const list = await buildings(page);
  expect(list.length).toBe(before + 1);
  const nb = list.find((b: any) => b.col === spot.col && b.row === spot.row);
  expect(nb.buildingId).toBe('house');
  expect(nb.busyType).toBe('build');

  // 让建造立即到期，验证完成流程
  await page.evaluate((id) => { const b = (window as any).__PK_GM__.buildings.get(id); b.busyUntil = Date.now() - 1; }, nb.instanceId);
  await expect.poll(async () => (await buildings(page)).find((b: any) => b.instanceId === nb.instanceId).busyType, { timeout: 4000 }).toBeNull();

  await page.waitForTimeout(1500); // 等待合并保存
  await page.reload(); await waitTitle(page);
  await page.click('#pk-continue'); await waitCity(page);
  const after = (await buildings(page)).find((b: any) => b.instanceId === nb.instanceId);
  expect(after).toMatchObject({ col: spot.col, row: spot.row, busyType: null });
});

test('移动农场：非法位置不能确认，合法位置确认后保存；翻转', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '搬家');
  const farm = await find(page, 'farm');
  await tapCell(page, farm.col, farm.row);
  await expect(page.locator('#pk-building-sheet .t')).toHaveText('农场');
  await page.click('#pk-b-move');
  await expect(page.locator('#pk-movebar')).toBeVisible();
  // 移到湖里：不可确认
  await tapCell(page, 18, 5);
  await expect(page.locator('#pk-move-ok')).toBeDisabled();
  await expect(page.locator('#pk-movebar .hint')).toHaveClass(/bad/);
  // 移到空地
  const spot = await freeSpot(page, 2, 2, 5, 17);
  await tapCell(page, spot.col + 0.8, spot.row + 0.8); // 避开格子正中心（2×2 建筑的取整边界）
  await expect(page.locator('#pk-move-ok')).toBeEnabled();
  await page.click('#pk-move-flip');
  await page.click('#pk-move-ok');
  const moved = await find(page, 'farm');
  expect([moved.col, moved.row, moved.flipped]).toEqual([spot.col, spot.row, true]);
  await page.waitForTimeout(1500);
  await page.reload(); await waitTitle(page); await page.click('#pk-continue'); await waitCity(page);
  const again = await find(page, 'farm');
  expect([again.col, again.row, again.flipped]).toEqual([spot.col, spot.row, true]);
});

test('取消移动会恢复原位；返回键退出移动模式', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '后悔');
  const farm = await find(page, 'farm');
  await tapCell(page, farm.col, farm.row);
  await page.click('#pk-b-move');
  const spot = await freeSpot(page, 2, 2, 5, 17);
  await tapCell(page, spot.col + 0.8, spot.row + 0.8); // 避开格子正中心（2×2 建筑的取整边界）
  await page.keyboard.press('Escape');
  await expect(page.locator('#pk-movebar')).toHaveCount(0);
  expect(await find(page, 'farm')).toMatchObject({ col: farm.col, row: farm.row });
});

test('长按建筑直接进入移动模式', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '长按');
  const lm = await find(page, 'lumber_mill');
  await tapCell(page, lm.col, lm.row); // 先居中
  await page.keyboard.press('Escape');
  const p = await cellXY(page, lm.col, lm.row);
  // 触摸按住 700ms（Playwright 的 touchscreen 没有按住操作，用 CDP 发送原始触摸事件）
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
  await page.waitForTimeout(700);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('#pk-movebar')).toBeVisible();
  await page.click('#pk-move-cancel');
  await expect(page.locator('#pk-movebar')).toHaveCount(0);
});

test('长按后同一根手指直接拖动：建筑移动，地图不动', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '长按拖动');
  const lm = await find(page, 'lumber_mill');
  await page.evaluate(([c, r]) => (window as any).__PK_CITY__.centerOnCell(c, r), [lm.col, lm.row]);
  await page.waitForTimeout(100);
  const cam = () => page.evaluate(() => { const c = (window as any).__PK_CITY__.cameras.main; return [c.scrollX, c.scrollY]; });
  const p = await cellXY(page, lm.col, lm.row);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
  await page.waitForTimeout(650);
  const before = await cam();
  // 向左下拖动约 2 格（不放开手指）
  for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x - i * 12, y: p.y + i * 6 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(200);
  expect(await cam()).toEqual(before);
  const mode = await page.evaluate(() => { const m = (window as any).__PK_CITY__.mode; return m && { col: m.col, row: m.row }; });
  expect(mode).not.toBeNull();
  expect(mode!.row).toBeGreaterThan(lm.row);
  await expect(page.locator('#pk-movebar')).toBeVisible();
});

test('拆除民居；数量上限与锁定在建造列表中生效', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '拆迁');
  const house = await find(page, 'house');
  const n = (await buildings(page)).length;
  await tapCell(page, house.col, house.row);
  await expect(page.locator('#pk-building-sheet .t')).toHaveText('民居');
  await page.click('#pk-b-remove');
  await page.click('#pk-confirm-ok');
  await expect(page.locator('#pk-building-sheet')).toHaveCount(0);
  expect((await buildings(page)).length).toBe(n - 1);

  await page.click('[data-nav="build"]');
  await expect(page.locator('[data-build="iron_mine"]')).toHaveClass(/locked/);
  await expect(page.locator('[data-build="castle"]')).toHaveClass(/full/);
  await page.click('[data-build="castle"]');
  await expect(page.locator('#pk-build')).toBeVisible(); // 满额时不关闭列表
});

test('单指拖动地图、双指缩放（HUD 不拦截地图手势）', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '拖动');
  const cam = () => page.evaluate(() => { const c = (window as any).__PK_CITY__.cameras.main; return { x: c.scrollX, y: c.scrollY, z: c.zoom }; });
  const c0 = await cam();
  const cdp = await page.context().newCDPSession(page);
  const vp = page.viewportSize()!;
  const x = vp.width / 2, y = vp.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + i * 15, y: y + i * 10 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(300);
  const c1 = await cam();
  expect(c1.x).toBeLessThan(c0.x - 50);
  expect(c1.y).toBeLessThan(c0.y - 30);
  // 双指张开 → 放大
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x - 30, y, id: 1 }, { x: x + 30, y, id: 2 }] });
  for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 30 - i * 12, y, id: 1 }, { x: x + 30 + i * 12, y, id: 2 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(200);
  expect((await cam()).z).toBeGreaterThan(c1.z * 1.3);
});
