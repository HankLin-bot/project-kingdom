import { test, expect, type Page } from '@playwright/test';

async function ready(page: Page) {
  await page.waitForFunction(() => (window as any).__PK_READY__ === true, null, { timeout: 20_000 });
}
const gold = (page: Page) => page.evaluate(() => {
  const g = (window as any).__PK_GAME__;
  return g.scene.getScene('MainCity').children.list.find((o: any) => o.type === 'Text').text as string;
});

test('启动 → 点击地块 → 刷新后存档保留 → 断网后仍能启动', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/');
  await ready(page);
  const before = await gold(page);
  expect(before).toContain('平台: web');
  const g0 = Number(/金 (\d+)/.exec(before)![1]);

  // 点击屏幕中心（地图上），金币 +1 并自动存档
  const vp = page.viewportSize()!;
  await page.touchscreen.tap(vp.width / 2, vp.height / 2);
  await page.waitForTimeout(500);
  await page.touchscreen.tap(vp.width / 2 + 30, vp.height / 2 + 20);
  await page.waitForTimeout(500);
  const g1 = Number(/金 (\d+)/.exec(await gold(page))![1]);
  expect(g1).toBe(g0 + 2);

  // 刷新：从 IndexedDB 恢复
  await page.reload();
  await ready(page);
  const afterReload = await gold(page);
  expect(afterReload).toContain('存档: ok');
  expect(Number(/金 (\d+)/.exec(afterReload)![1])).toBe(g1);

  // 等待 Service Worker 接管后断网刷新
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.ready).active, null, { timeout: 20_000 });
  await page.reload(); await ready(page); // 确保页面受 SW 控制
  await context.setOffline(true);
  await page.reload();
  await ready(page);
  expect(await gold(page)).toContain('平台: web');
  await page.screenshot({ path: 'tests/e2e/phase0-offline.png' });

  expect(errors).toEqual([]);
});
