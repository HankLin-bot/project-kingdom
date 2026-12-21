import { test } from '@playwright/test';
import { waitTitle, newGame } from './helpers';

// 需求中的测试分辨率，截图供人工检查布局
for (const [w, h] of [[360, 800], [390, 844], [412, 915], [432, 960]]) {
  test(`布局截图 ${w}x${h}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/');
    await waitTitle(page);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `test-results/shots/${w}x${h}-1-title.png` });
    await newGame(page, '领主大人');
    await page.waitForTimeout(2600);
    await page.screenshot({ path: `test-results/shots/${w}x${h}-2-city.png` });
    // 选中城堡
    const castle = await page.evaluate(() => (window as any).__PK_GM__.state.buildings.find((b: any) => b.buildingId === 'castle'));
    const p = await page.evaluate(([c, r]) => (window as any).__PK_CITY__.cellToScreen(c, r), [castle.col + 1, castle.row + 1]);
    await page.touchscreen.tap(p.x, p.y);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/shots/${w}x${h}-3-sheet.png` });
    await page.keyboard.press('Escape');
    await page.click('[data-nav="build"]');
    await page.waitForTimeout(300);
    await page.screenshot({ path: `test-results/shots/${w}x${h}-4-build.png` });
    await page.click('[data-build="warehouse"]');
    await page.waitForTimeout(600);
    await page.screenshot({ path: `test-results/shots/${w}x${h}-5-place.png` });
    await page.click('#pk-move-ok').catch(() => {});
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `test-results/shots/${w}x${h}-6-building.png` });
    await page.click('#pk-settings-btn');
    await page.screenshot({ path: `test-results/shots/${w}x${h}-7-settings.png` });
  });
}
