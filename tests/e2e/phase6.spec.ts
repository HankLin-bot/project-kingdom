import { test, expect, type Page } from '@playwright/test';
import { waitTitle, waitCity, newGame } from './helpers';

const errors = new WeakMap<object, string[]>();
test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  page.on('pageerror', (e) => list.push(e.message));
  errors.set(page, list);
});
test.afterEach(async ({ page }) => { expect(errors.get(page)).toEqual([]); });

const addBuilding = (page: Page, id: string, level: number, col: number, row: number) => page.evaluate(([id, level, col, row]) => {
  const gm = (window as any).__PK_GM__;
  gm.state.buildings.push({ instanceId: `t_${id}`, buildingId: id, col, row, level, busyUntil: null, flipped: false });
  Object.assign(gm.state.resources, { wood: 3000, food: 3000, stone: 2000, iron: 600, gold: 3000, gem: 100 });
  gm.bus.emit('military.changed', {});
}, [id, level, col, row] as [string, number, number, number]);

test('科技：没有学院时提示；研究伐木技术 → 刷新后仍在研究 → 完成后升级', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '学者');
  await page.click('[data-nav="tech"]');
  await expect(page.locator('#pk-research-idle')).toContainText('还没有学院');
  await page.click('[data-tech="eco_wood"]');
  await expect(page.locator('#pk-research-start')).toBeDisabled();
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await addBuilding(page, 'academy', 1, 14, 15);
  await page.click('[data-nav="tech"]');
  await page.click('[data-tree="military"]');
  await expect(page.locator('[data-tech="mil_atk"]')).toHaveClass(/available/);
  await expect(page.locator('[data-tech="mil_def"]')).toHaveClass(/locked/);
  await page.click('[data-tree="economy"]');
  await page.click('[data-tech="eco_wood"]');
  await page.click('#pk-research-start');
  await expect(page.locator('#pk-research')).toContainText('伐木技术 1 级');
  await expect(page.locator('[data-tech="eco_wood"]')).toHaveClass(/researching/);
  expect(await page.evaluate(() => (window as any).__PK_GM__.state.resources.wood)).toBeLessThan(3000);
  await page.waitForTimeout(1500);
  await page.reload(); await waitTitle(page); await page.click('#pk-continue'); await waitCity(page);
  expect(await page.evaluate(() => (window as any).__PK_GM__.state.research?.tech_id)).toBe('eco_wood');
  const perHour = () => page.evaluate(() => (window as any).__PK_GM__.state.technologies.eco_wood ?? 0);
  expect(await perHour()).toBe(0);
  // 让研究“到期”，下一次每秒结算时完成
  await page.evaluate(() => { (window as any).__PK_GM__.state.research.end = Date.now() - 10; });
  await expect.poll(perHour, { timeout: 5000 }).toBe(1);
  await page.click('[data-nav="tech"]');
  await expect(page.locator('[data-tech="eco_wood"] .lv')).toHaveText('1/5');
  await expect(page.locator('[data-tech="eco_stone"]')).toHaveClass(/locked/); // 需要学院 2 级
});

test('兵营：训练步兵 → 加速完成 → 兵种升级 → 编组；刷新后保留', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '将军');
  await addBuilding(page, 'barracks', 2, 9, 15);
  await page.evaluate(() => (window as any).__PK_GM__.bus.emit('city.select', { instanceId: 't_barracks' }));
  await page.click('#pk-b-military');
  await expect(page.locator('#pk-army-total')).toHaveText('0/30');
  await expect(page.locator('[data-unit="cavalry"]')).toContainText('需要兵营 4 级');
  await page.click('#pk-train-plus-infantry');
  await expect(page.locator('#pk-train-n-infantry')).toHaveText('6');
  await page.click('#pk-train-infantry');
  await expect(page.locator('#pk-training')).toContainText('步兵 ×6');
  await page.click('#pk-train-speedup');
  await expect(page.locator('#pk-unit-count-infantry')).toContainText('健康 6');
  await expect(page.locator('#pk-army-total')).toHaveText('6/30');
  await page.click('#pk-unit-up-infantry');
  await expect(page.locator('[data-unit="infantry"]')).toContainText('Lv.2');
  await page.click('#pk-open-squad');
  await page.click('#pk-squad-minus-infantry');
  await expect(page.locator('#pk-squad-n-infantry')).toHaveText('5');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1500);
  await page.reload(); await waitTitle(page); await page.click('#pk-continue'); await waitCity(page);
  const m = await page.evaluate(() => (window as any).__PK_GM__.state.military);
  expect(m.soldiers.infantry).toBe(6);
  expect(m.levels.infantry).toBe(2);
  expect(m.squad.infantry).toBe(5);
});

test('战斗：带兵出战 → 部署士兵 → 结算伤亡', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '先锋');
  await addBuilding(page, 'barracks', 2, 9, 15);
  await page.evaluate(() => { const s = (window as any).__PK_GM__.state; s.military.soldiers.infantry = 6; s.military.squad.infantry = 6; s.hero_formation = []; });
  await page.click('[data-nav="world"]');
  await page.waitForFunction(() => (window as any).__PK_WORLD__?.sys.isActive());
  await page.evaluate(() => (window as any).__PK_GAME__.events.emit('world.level', 'L1'));
  await expect(page.locator('#pk-squad')).toContainText('步兵 ×6');
  await expect(page.locator('#pk-our-power b')).not.toHaveText('0');
  await page.click('#pk-level-start');
  await page.waitForFunction(() => !!(window as any).__PK_BATTLE__?.sim);
  await expect(page.locator('[data-army="infantry"]')).toContainText('×6');
  await page.click('[data-army="infantry"]');
  await expect(page.locator('#pk-bt-hint')).toContainText('部署步兵');
  const target = await page.evaluate(() => { const sc = (window as any).__PK_BATTLE__; const p = sc.sim.paths[0].at(sc.sim.paths[0].total * 0.5); sc.cameras.main.centerOn((p.x - p.y) * 64, (p.x + p.y) * 32); return p; });
  await page.waitForTimeout(150);
  const scr = await page.evaluate((p) => (window as any).__PK_BATTLE__.cellToScreenF(p.x, p.y), target);
  await page.touchscreen.tap(scr.x, scr.y);
  await expect(page.locator('[data-army="infantry"]')).toContainText('×3');
  await expect.poll(() => page.evaluate(() => (window as any).__PK_BATTLE__.visibleSoldierViews)).toBe(3);
  // 记两名阵亡，然后结束战斗（判负）
  await page.evaluate(() => { const sim = (window as any).__PK_BATTLE__.sim; sim.soldierDead.infantry = 2; sim.lives = 0; sim.step(); });
  await expect(page.locator('#pk-result-army')).toContainText('步兵 阵亡 2');
  const m = await page.evaluate(() => (window as any).__PK_GM__.state.military);
  expect(m.soldiers.infantry).toBe(4);
  expect(m.wounded.infantry).toBe(1);
});
