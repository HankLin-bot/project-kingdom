import { test, expect, type Page } from '@playwright/test';
import { waitTitle, waitCity, newGame } from './helpers';

const errors = new WeakMap<object, string[]>();
test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  page.on('pageerror', (e) => list.push(e.message));
  errors.set(page, list);
});
test.afterEach(async ({ page }) => { expect(errors.get(page)).toEqual([]); });

const openWorld = async (page: Page) => {
  await page.click('[data-nav="world"]');
  await page.waitForFunction(() => (window as any).__PK_WORLD__?.sys.isActive());
  await page.waitForTimeout(300);
};
/** 在地图上点击据点（先把镜头移过去） */
const tapNode = async (page: Page, id: string) => {
  const p = await page.evaluate((id) => {
    const w = (window as any).__PK_WORLD__;
    const n = (window as any).__PK_GM__.world.visibleNodes().find((x: any) => x.id === id);
    w.cameras.main.setZoom(0.8); w.centerOnPoint(n.x, n.y);
    return [n.x, n.y - 10];
  }, id);
  await page.waitForTimeout(150);
  const s = await page.evaluate(([x, y]) => (window as any).__PK_WORLD__.pointToScreen(x, y), p);
  await page.touchscreen.tap(s.x, s.y);
};
/** 让所有行军立刻到达并返回 */
const finishMarches = (page: Page) => page.evaluate(() => {
  const gm = (window as any).__PK_GM__;
  const now = Date.now();
  for (const m of gm.world.marches) { const d = m.end - m.start; m.start = now - d - 2000; m.arrive = now - 1500 - (m.end - m.arrive); m.end = now - 1000; }
});

test('完整循环：主城 → 世界地图（迷雾）→ 派英雄采集 → 返回入库 → 战报 → 任务进度 → 回主城', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '开拓者');
  await openWorld(page);
  // 新档：只有王国领地，平原被迷雾覆盖
  expect(await page.evaluate(() => (window as any).__PK_GM__.world.w.unlockedRegions)).toEqual(['home']);
  await expect(page.locator('#pk-world-bar')).toBeVisible();
  await expect(page.locator('#pk-marches-btn')).toHaveText('行军 0/2');
  await tapNode(page, 'r_wood1');
  await expect(page.locator('#pk-node-info')).toContainText('林场');
  await page.click('#pk-node-go');
  await expect(page.locator('#pk-dispatch [data-pick="erin"]')).toHaveClass(/on/);
  await page.click('#pk-dispatch-go');
  await expect(page.locator('#pk-marches-btn')).toHaveText('行军 1/2');
  // 英雄出征中不能参加塔防
  expect(await page.evaluate(() => (window as any).__PK_GM__.heroes.battleInput().length)).toBe(0);
  const wood0 = await page.evaluate(() => (window as any).__PK_GM__.state.resources.wood);
  await finishMarches(page);
  await expect.poll(() => page.evaluate(() => (window as any).__PK_GM__.world.marches.length), { timeout: 5000 }).toBe(0);
  expect(await page.evaluate(() => (window as any).__PK_GM__.state.resources.wood)).toBeGreaterThanOrEqual(wood0 + 100);
  expect(await page.evaluate(() => (window as any).__PK_GM__.quests.counter('gathers'))).toBe(1);
  await page.click('#pk-marches-btn');
  await expect(page.locator('#pk-marches [data-report]')).toHaveCount(1);
  await page.click('#pk-marches [data-report]');
  await expect(page.locator('#pk-report')).toContainText('采集完成');
  await page.click('#pk-report-ok');
  await page.keyboard.press('Escape');
  // 返回主城
  await page.keyboard.press('Escape');
  await waitCity(page);
  await expect(page.locator('#pk-world-bar')).toBeHidden();
});

test('进攻野怪：通关第 1 关后平原解锁 → 派兵 → 胜利战报 → 营地重新集结', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '猎手');
  await page.evaluate(() => {
    const gm = (window as any).__PK_GM__; const s = gm.state;
    s.buildings.push({ instanceId: 'bk', buildingId: 'barracks', col: 9, row: 15, level: 2, busyUntil: null, flipped: false });
    Object.assign(s.military.soldiers, { infantry: 10, archer: 4, cavalry: 0 }); Object.assign(s.military.squad, { infantry: 6, archer: 2 });
    s.battle_progress.levels.L1 = { stars: 3, clears: 1, best_lives: 20 };
    gm.world.refreshRegions();
  });
  await openWorld(page);
  await tapNode(page, 'm1');
  await expect(page.locator('#pk-node-power')).toHaveText('140');
  await page.click('#pk-node-go');
  await expect(page.locator('#pk-disp-n-infantry')).toHaveText('6');
  await expect(page.locator('#pk-disp-chance')).toContainText('胜算');
  await page.click('#pk-dispatch-go');
  expect(await page.evaluate(() => (window as any).__PK_GM__.state.military.soldiers.infantry)).toBe(4);
  await finishMarches(page);
  await expect(page.locator('#pk-report')).toContainText('胜利', { timeout: 5000 });
  await page.click('#pk-report-ok');
  const st = await page.evaluate(() => { const gm = (window as any).__PK_GM__; return { m: gm.quests.counter('monsters'), s: gm.world.status('m1'), inf: gm.state.military.soldiers.infantry + gm.state.military.wounded.infantry }; });
  expect(st.m).toBe(1);
  expect(st.s.available).toBe(false);
  expect(st.s.reason).toContain('重新集结');
  expect(st.inf).toBeGreaterThanOrEqual(9);
});

test('任务：完成主线 → 卡片提示可领取 → 领取奖励 → 下一个主线；每日登录；刷新后保留', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '勤政');
  await expect(page.locator('#pk-quest-card')).toContainText('建造一座采石场');
  await expect(page.locator('#pk-quest-dot')).toHaveText('1'); // 每日登录
  // 通过真实的建造流程完成主线 1（宝石加速）
  await page.evaluate(() => { const gm = (window as any).__PK_GM__; for (let c = 2; c < 22; c++) for (let r = 2; r < 22; r++) { try { const b = gm.buildings.placeNew('quarry', c, r); gm.buildings.speedUp(b.instanceId); return; } catch { /* 换个位置 */ } } });
  await expect(page.locator('#pk-quest-card')).toContainText('可领取', { timeout: 3000 });
  await expect(page.locator('#pk-quest-dot')).toHaveText('2');
  await page.click('#pk-quest-card');
  await expect(page.locator('#pk-quests')).toBeVisible();
  const stone0 = await page.evaluate(() => (window as any).__PK_GM__.state.resources.stone);
  await page.click('#pk-claim-main_01');
  expect(await page.evaluate(() => (window as any).__PK_GM__.state.resources.stone)).toBeCloseTo(stone0 + 120, 1);
  await expect(page.locator('[data-quest="main_02"]')).toContainText('建造第 3 座民居');
  await page.click('[data-qtab="daily"]');
  await expect(page.locator('#pk-quest-list [data-quest]')).toHaveCount(5);
  await page.click('#pk-claim-daily_01');
  await expect(page.locator('[data-quest="daily_01"]')).toContainText('已领取');
  await page.click('[data-qtab="achievement"]');
  await expect(page.locator('#pk-quest-list [data-quest]')).toHaveCount(20);
  await page.keyboard.press('Escape');
  await expect(page.locator('#pk-quest-dot')).toBeHidden();
  await expect(page.locator('#pk-quest-card')).toContainText('建造第 3 座民居');
  await page.waitForTimeout(1500);
  await page.reload(); await waitTitle(page); await page.click('#pk-continue'); await waitCity(page);
  const q = await page.evaluate(() => (window as any).__PK_GM__.state.quests);
  expect(q.claimed).toEqual(['main_01']);
  expect(q.daily.claimed).toEqual(['daily_01']);
  await expect(page.locator('#pk-quest-card')).toContainText('建造第 3 座民居');
});
