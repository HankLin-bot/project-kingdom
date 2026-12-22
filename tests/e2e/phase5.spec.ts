import { test, expect, type Page } from '@playwright/test';
import { waitTitle, waitCity, newGame } from './helpers';

const errors = new WeakMap<object, string[]>();
test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  page.on('pageerror', (e) => list.push(e.message));
  errors.set(page, list);
});
test.afterEach(async ({ page }) => { expect(errors.get(page)).toEqual([]); });

const gm = (page: Page, fn: string) => page.evaluate(fn);
/** 测试准备：建好英雄大厅、给足资源、标记前几关已通关 */
const prepare = (page: Page) => page.evaluate(() => {
  const g = (window as any).__PK_GM__; const s = g.state;
  s.buildings.push({ instanceId: 'hh', buildingId: 'hero_hall', col: 0, row: 0, level: 1, busyUntil: null, flipped: false });
  Object.assign(s.resources, { gold: 2000, food: 900, gem: 100 });
  for (const id of ['L1', 'L2']) s.battle_progress.levels[id] = { stars: 3, clears: 1, best_lives: 20 };
});
const stat = (page: Page, k: string) => page.locator(`#pk-hero-stats [data-stat="${k}"]`).innerText().then(Number);

test('英雄大厅：初始英雄、招募、训练升级、装备提升属性、刷新后保留', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '统帅');
  await page.click('[data-nav="hero"]');
  await expect(page.locator('#pk-hero-ui')).toBeVisible();
  await expect(page.locator('.pk-hero-name b')).toHaveText('艾琳');
  // 没有大厅时不能招募
  await page.click('[data-hero="toby"]');
  await expect(page.locator('#pk-hero-recruit')).toBeDisabled();
  await expect(page.locator('#pk-hero-body')).toContainText('英雄大厅');
  await page.click('#pk-hero-back');
  await waitCity(page);
  await prepare(page);
  await page.click('[data-nav="hero"]');
  // 招募加隆（需要第 2 关）
  await page.click('[data-hero="garon"]');
  await page.click('#pk-hero-recruit');
  await expect(page.locator('#pk-hero-level')).toHaveText('Lv.1');
  expect(await gm(page, '__PK_GM__.state.resources.gem')).toBe(90);
  expect(await gm(page, '__PK_GM__.heroes.formation')).toEqual(['erin', 'garon']);
  // 训练两次 → 升级，攻击提高
  await page.click('[data-hero="erin"]');
  const atk1 = await stat(page, 'attack');
  await page.click('#pk-hero-train'); await page.click('#pk-hero-train');
  await expect(page.locator('#pk-hero-level')).toHaveText('Lv.2');
  expect(await stat(page, 'attack')).toBeGreaterThan(atk1);
  // 装备：背包里的铁剑
  await page.evaluate(() => (window as any).__PK_GM__.heroes.addItem('iron_sword'));
  const atk2 = await stat(page, 'attack');
  await page.click('[data-slot="weapon"]');
  await page.locator('#pk-item-picker button', { hasText: '装备' }).first().click();
  await expect(page.locator('[data-slot="weapon"]')).toContainText('铁剑');
  expect(await stat(page, 'attack')).toBe(atk2 + 8);
  // 下阵
  await page.click('#pk-hero-team');
  expect(await gm(page, '__PK_GM__.heroes.formation')).toEqual(['garon']);
  await page.click('#pk-hero-team');
  await page.waitForTimeout(1500);
  await page.reload(); await waitTitle(page); await page.click('#pk-continue'); await waitCity(page);
  const s = await page.evaluate(() => (window as any).__PK_GM__.state);
  expect(s.heroes.map((h: any) => h.hero_id).sort()).toEqual(['erin', 'garon']);
  expect(s.heroes.find((h: any) => h.hero_id === 'erin').level).toBe(2);
  expect(s.heroes.find((h: any) => h.hero_id === 'erin').equipment.weapon).toBeTruthy();
});

test('战斗中：英雄出战、移动、释放技能；战后获得经验', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '指挥官');
  await page.click('[data-nav="world"]');
  await page.waitForFunction(() => (window as any).__PK_WORLD__?.sys.isActive());
  await page.evaluate(() => (window as any).__PK_GAME__.events.emit('world.level', 'L1'));
  await expect(page.locator('#pk-team')).toContainText('艾琳');
  await page.click('#pk-level-start');
  await page.waitForFunction(() => !!(window as any).__PK_BATTLE__?.sim);
  await expect(page.locator('#pk-herobar .pk-herocard')).toHaveCount(1);
  // 点英雄头像 → 点道路移动
  await page.click('#pk-herobar .face');
  await expect(page.locator('#pk-bt-hint')).toContainText('艾琳');
  const target = await page.evaluate(() => { const sc = (window as any).__PK_BATTLE__; const p = sc.sim.paths[0].at(8); sc.cameras.main.centerOn((p.x - p.y) * 64, (p.x + p.y) * 32); return p; });
  await page.waitForTimeout(150);
  const scr = await page.evaluate((p) => (window as any).__PK_BATTLE__.cellToScreenF(p.x, p.y), target);
  await page.touchscreen.tap(scr.x, scr.y);
  await page.click('#pk-bt-wave-btn');
  await expect.poll(async () => page.evaluate((p) => { const h = (window as any).__PK_BATTLE__.sim.heroes[0]; return Math.hypot(h.x - p.x, h.y - p.y) < 0.6; }, target), { timeout: 15000 }).toBe(true);
  // 战吼（无需目标）
  await page.click('[data-skill="0-1"]');
  expect(await page.evaluate(() => (window as any).__PK_BATTLE__.sim.heroes[0].skillCd[1])).toBeGreaterThan(15);
  await expect(page.locator('[data-skill="0-1"] .cd')).not.toHaveText('');
  // 快速打完
  await page.evaluate(() => { const sim = (window as any).__PK_BATTLE__.sim; sim.gold += 3000; sim.map.spots.filter((s: any) => s.kind === 'tower').slice(0, 8).forEach((s: any) => { if (!sim.towers.has(s.id)) sim.build(s.id, 'arrow'); }); for (let i = 0; i < 60000 && !sim.over; i++) { if (sim.phase === 'between') sim.callNextWave(); sim.step(); } });
  await expect(page.locator('#pk-result')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('#pk-result')).toContainText('艾琳');
  await expect(page.locator('#pk-result')).toContainText('经验');
  const erin = await page.evaluate(() => (window as any).__PK_GM__.state.heroes[0]);
  expect(erin.level * 1000 + erin.experience).toBeGreaterThan(1000 + 50);
});

test('编队调整：关卡介绍中上阵/下阵', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '编队');
  await prepare(page);
  await page.evaluate(() => (window as any).__PK_GM__.heroes.recruit('toby'));
  await page.click('[data-nav="world"]');
  await page.waitForFunction(() => (window as any).__PK_WORLD__?.sys.isActive());
  await page.evaluate(() => (window as any).__PK_GAME__.events.emit('world.level', 'L3'));
  await expect(page.locator('#pk-team')).toContainText('托比');
  await page.click('#pk-team-edit');
  await page.click('#pk-form-erin');
  await page.keyboard.press('Escape');
  await expect(page.locator('#pk-team')).not.toContainText('艾琳');
  expect(await page.evaluate(() => (window as any).__PK_GM__.heroes.formation)).toEqual(['toby']);
});
