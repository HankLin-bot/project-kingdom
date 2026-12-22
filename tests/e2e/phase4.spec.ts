import { test, expect, type Page } from '@playwright/test';
import { waitTitle, newGame } from './helpers';

const errors = new WeakMap<object, string[]>();
test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  page.on('pageerror', (e) => list.push(e.message));
  errors.set(page, list);
});
test.afterEach(async ({ page }) => { expect(errors.get(page)).toEqual([]); });

async function openLevel(page: Page, id: string) {
  if (await page.evaluate(() => (window as any).__PK_APP__.router.current) !== 'WorldMap') await page.click('[data-nav="world"]');
  await page.waitForFunction(() => (window as any).__PK_APP__.router.current === 'WorldMap' && (window as any).__PK_WORLD__?.sys.isActive());
  await page.waitForTimeout(400);
  // 真实点击关卡节点
  await page.evaluate((id) => (window as any).__PK_WORLD__.centerOnNode(id), id);
  await page.waitForTimeout(150);
  const p = await page.evaluate((id) => (window as any).__PK_WORLD__.nodeToScreen(id), id);
  await page.touchscreen.tap(p.x, p.y);
  await expect(page.locator('#pk-level-info')).toBeVisible();
}
async function startLevel(page: Page, id: string) {
  await openLevel(page, id);
  await page.click('#pk-level-start');
  await expect(page.locator('#pk-battle-ui')).toBeVisible({ timeout: 5000 });
  await page.waitForFunction(() => !!(window as any).__PK_BATTLE__?.sim);
}
async function tapSpot(page: Page, id: string) {
  await page.evaluate((id) => (window as any).__PK_BATTLE__.centerOnSpot(id), id);
  await page.waitForTimeout(150);
  const p = await page.evaluate((id) => (window as any).__PK_BATTLE__.spotToScreen(id), id);
  await page.touchscreen.tap(p.x, p.y);
}
/** 在页面里同步打完整场（用模拟器直接建塔并快速推进），用于验证结算流程 */
const autoWin = (page: Page) => page.evaluate(() => {
  const sim = (window as any).__PK_BATTLE__.sim;
  const spots = sim.map.spots.filter((s: any) => s.kind === 'tower');
  sim.gold += 5000;
  spots.slice(0, 8).forEach((s: any, i: number) => { if (!sim.towers.has(s.id)) sim.build(s.id, ['arrow', 'cannon', 'mage', 'ballista'][i % 4]); sim.upgrade(s.id); sim.upgrade(s.id); });
  for (let i = 0; i < 60000 && !sim.over; i++) { if (sim.phase === 'prep' || sim.phase === 'between') sim.callNextWave(); sim.step(); }
  return sim.phase;
});

test('世界地图 → 关卡介绍 → 出战 → 用界面建塔、升级、出售 → 开始战斗 → 加速/暂停', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '将军');
  await openLevel(page, 'L2');
  await expect(page.locator('#pk-level-start')).toContainText('未解锁');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape'); // 回主城
  await page.waitForFunction(() => (window as any).__PK_APP__.router.current === 'MainCity' && (window as any).__PK_CITY__?.sys.isActive());
  await startLevel(page, 'L1');
  await expect(page.locator('#pk-bt-wave')).toContainText('准备阶段');
  await expect(page.locator('#pk-bt-gold')).toContainText('260');

  // 先点空地，再选箭塔
  const spot = await page.evaluate(() => (window as any).__PK_BATTLE__.sim.map.spots.find((s: any) => s.kind === 'tower').id);
  await tapSpot(page, spot);
  await expect(page.locator('[data-tower="wall"]')).toHaveClass(/hidden/); // 空地上不能放城墙
  await page.click('[data-tower="arrow"]');
  await expect(page.locator('#pk-bt-gold')).toContainText('200');
  // 先选路障，再点道路
  const pspot = await page.evaluate(() => (window as any).__PK_BATTLE__.sim.map.spots.find((s: any) => s.kind === 'path').id);
  await page.click('[data-tower="barricade"]');
  await tapSpot(page, pspot);
  await expect(page.locator('#pk-bt-gold')).toContainText('160');
  // 点已有的塔 → 升级 → 出售
  await tapSpot(page, spot);
  await expect(page.locator('#pk-bt-sel')).toBeVisible();
  const [c0, c1] = await page.evaluate(() => (window as any).__PK_BATTLE__.sim.towers.values().next().value.def.levels.map((l: any) => l.cost));
  await page.click('#pk-bt-upgrade');
  await expect(page.locator('#pk-bt-sel')).toContainText('Lv.2');
  await expect(page.locator('#pk-bt-gold')).toContainText(String(160 - c1));
  await page.click('#pk-bt-sell');
  await expect(page.locator('#pk-bt-gold')).toContainText(String(160 - c1 + Math.floor((c0 + c1) * 0.6)));

  await page.click('#pk-bt-wave-btn');
  await expect(page.locator('#pk-bt-wave')).toContainText('第 1 / 3 波');
  await page.click('#pk-bt-speed');
  await expect(page.locator('#pk-bt-speed')).toHaveText('×2');
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (window as any).__PK_BATTLE__.sim.enemies.length)).toBeGreaterThan(0);
  await page.click('#pk-bt-pause');
  const t0 = await page.evaluate(() => (window as any).__PK_BATTLE__.sim.t);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => (window as any).__PK_BATTLE__.sim.t)).toBe(t0); // 暂停中时间不走
  await page.click('#pk-bt-resume');
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).__PK_BATTLE__.sim.t)).toBeGreaterThan(t0);
});

test('胜利结算：星级、奖励入库、解锁下一关、刷新后保留', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '凯旋');
  const gold0 = await page.evaluate(() => (window as any).__PK_GM__.state.resources.gold);
  await startLevel(page, 'L1');
  expect(await autoWin(page)).toBe('won');
  await expect(page.locator('#pk-result')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('#pk-result .pk-dialog-head')).toContainText('胜利');
  await expect(page.locator('#pk-result-stars .on')).toHaveCount(3);
  await expect(page.locator('#pk-result')).toContainText('首次通关奖励');
  const s = await page.evaluate(() => (window as any).__PK_GM__.state);
  expect(s.resources.gold).toBeGreaterThan(gold0 + 150);
  expect(s.battle_progress.levels.L1.stars).toBe(3);
  await page.click('#pk-result-exit');
  await page.waitForFunction(() => (window as any).__PK_APP__.router.current === 'WorldMap');
  await expect(page.locator('#pk-hud')).toBeVisible();
  // 第 2 关已解锁
  await openLevel(page, 'L2');
  await expect(page.locator('#pk-level-start')).toHaveText('出战');
  await page.keyboard.press('Escape');
  await page.reload(); await waitTitle(page); await page.click('#pk-continue');
  await page.waitForFunction(() => (window as any).__PK_READY__ === true);
  expect(await page.evaluate(() => (window as any).__PK_GM__.state.battle_progress.levels.L1.stars)).toBe(3);
});

test('失败结算：没有奖励；再来一次重新开始', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '败将');
  const gem0 = await page.evaluate(() => (window as any).__PK_GM__.state.resources.gem);
  // 不带英雄出战（艾琳一个人也能守住第 1 关）
  await page.evaluate(() => { (window as any).__PK_GM__.state.hero_formation = []; });
  await startLevel(page, 'L1');
  await page.evaluate(() => { const sim = (window as any).__PK_BATTLE__.sim; sim.callNextWave(); for (let i = 0; i < 60000 && !sim.over; i++) { if (sim.phase === 'between') sim.callNextWave(); sim.step(); } });
  await expect(page.locator('#pk-result .pk-dialog-head')).toContainText('失败', { timeout: 5000 });
  // 主城生产在战斗期间照常进行；这里只检查没有发战斗奖励、没有记录通关
  const s = await page.evaluate(() => (window as any).__PK_GM__.state);
  expect(s.resources.gem).toBe(gem0);
  expect(s.battle_progress.levels.L1).toBeUndefined();
  await page.click('#pk-result-retry');
  await expect(page.locator('#pk-bt-wave')).toContainText('准备阶段', { timeout: 5000 });
  await expect(page.locator('#pk-bt-lives')).toContainText('20/20');
});

test('返回键：战斗中弹出暂停；退出战斗回到世界地图', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '撤退');
  await startLevel(page, 'L1');
  await page.keyboard.press('Escape');
  await expect(page.locator('#pk-bt-paused')).toBeVisible();
  await page.click('#pk-bt-quit');
  await page.click('#pk-confirm-ok');
  await page.waitForFunction(() => (window as any).__PK_APP__.router.current === 'WorldMap');
  await expect(page.locator('#pk-battle-ui')).toHaveCount(0);
  await expect(page.locator('#pk-hud')).toBeVisible();
});

test('回归：被击杀的敌人不会残留在路上（画面数量与场上敌人一致）', async ({ page }) => {
  await page.goto('/'); await waitTitle(page); await newGame(page, '清场');
  await startLevel(page, 'L1');
  await page.evaluate(() => {
    const sim = (window as any).__PK_BATTLE__.sim; sim.gold += 2000;
    sim.map.spots.filter((s: any) => s.kind === 'tower').slice(0, 6).forEach((s: any, i: number) => sim.build(s.id, i % 2 ? 'cannon' : 'arrow'));
  });
  await page.click('#pk-bt-wave-btn');
  await page.click('#pk-bt-speed');
  // 真实帧循环下运行，期间多次检查
  let kills = 0;
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(700);
    const r = await page.evaluate(() => { const sc = (window as any).__PK_BATTLE__; return { views: sc.visibleEnemyViews, alive: sc.sim.enemies.filter((e: any) => e.hp > 0).length, kills: sc.sim.stats.kills }; });
    expect(r.views).toBeLessThanOrEqual(r.alive + 1); // 允许同一帧内的 1 个差异
    kills = r.kills;
  }
  expect(kills).toBeGreaterThan(5);
  // 一波结束后场上不应有任何敌人画面
  await page.waitForFunction(() => (window as any).__PK_BATTLE__.sim.phase !== 'wave', null, { timeout: 60000 });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).__PK_BATTLE__.visibleEnemyViews)).toBe(0);
});
