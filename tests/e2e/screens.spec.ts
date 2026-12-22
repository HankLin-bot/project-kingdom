import { test } from '@playwright/test';
import { waitTitle, newGame } from './helpers';

// 需求中的测试分辨率，截图供人工检查布局
for (const [w, h] of [[360, 800], [390, 844], [412, 915], [432, 960]]) {
  test(`布局截图 ${w}x${h}`, async ({ page }) => {
    test.setTimeout(150_000);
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
    await page.keyboard.press('Escape');
    // Phase 5–7 的界面
    await page.evaluate(() => { const gm = (window as any).__PK_GM__; const s = gm.state;
      for (const [id, c, r] of [['barracks', 4, 17], ['academy', 8, 19], ['hero_hall', 13, 18]] as Array<[string, number, number]>) s.buildings.push({ instanceId: 'x' + id, buildingId: id, col: c, row: r, level: 4, busyUntil: null, flipped: false });
      Object.assign(s.resources, { gold: 9000, gem: 500, food: 3000, wood: 3000, stone: 3000, iron: 900 });
      for (const id of ['L1', 'L2', 'L3']) s.battle_progress.levels[id] = { stars: 3, clears: 1, best_lives: 20 };
      gm.heroes.recruit('garon'); gm.heroes.recruit('lia');
      Object.assign(s.military.soldiers, { infantry: 12, archer: 6, cavalry: 3 }); Object.assign(s.military.squad, { infantry: 6, archer: 3, cavalry: 3 });
      gm.world.refreshRegions(); gm.bus.emit('military.changed', {}); });
    const shot = (n: string) => page.screenshot({ path: `test-results/shots/${w}x${h}-${n}.png` });
    await page.click('[data-nav="hero"]'); await page.waitForTimeout(900); await shot('8-hero');
    await page.click('#pk-hero-back'); await page.waitForTimeout(700);
    await page.click('[data-nav="tech"]'); await page.waitForTimeout(300); await shot('9-tech');
    await page.keyboard.press('Escape');
    await page.click('[data-nav="quest"]'); await page.waitForTimeout(300); await shot('10-quest');
    await page.keyboard.press('Escape');
    await page.evaluate(() => (window as any).__PK_GM__.bus.emit('city.select', { instanceId: 'xbarracks' }));
    await page.click('#pk-b-military'); await page.waitForTimeout(300); await shot('11-military');
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await page.click('[data-nav="world"]'); await page.waitForTimeout(1200); await shot('12-world');
    await page.evaluate(() => (window as any).__PK_GAME__.events.emit('world.node', 'm1'));
    await page.click('#pk-node-go'); await page.waitForTimeout(300); await shot('13-dispatch');
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await page.evaluate(() => (window as any).__PK_APP__.startBattle('L3'));
    await page.waitForFunction(() => !!(window as any).__PK_BATTLE__?.sim);
    await page.waitForTimeout(800); await shot('14-battle');
  });
}
