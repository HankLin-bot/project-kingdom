import { test, expect, type Page } from '@playwright/test';
import { waitTitle, waitCity, newGame } from './helpers';

/**
 * 稳定性浸泡测试（PK_SOAK=1 时运行）：反复走完整游戏循环
 * 主城建造升级 → 世界地图派遣采集/进攻 → 塔防战斗（2 倍速打完）→ 领取任务 → 回主城，
 * 检查：无页面错误、JS 内存没有持续增长、场景对象数量回到稳定值。
 */
test.skip(!process.env.PK_SOAK, '仅在 PK_SOAK=1 时运行');
test('连续游玩浸泡测试', async ({ page }) => {
  const minutes = Number(process.env.PK_SOAK_MIN ?? 6);
  test.setTimeout((minutes + 3) * 60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/'); await waitTitle(page); await newGame(page, '耐力');
  await page.evaluate(() => { const gm = (window as any).__PK_GM__; const s = gm.state;
    s.buildings.push({ instanceId: 'bk', buildingId: 'barracks', col: 4, row: 17, level: 3, busyUntil: null, flipped: false });
    s.buildings.push({ instanceId: 'wh', buildingId: 'warehouse', col: 8, row: 19, level: 6, busyUntil: null, flipped: false });
    Object.assign(s.military.soldiers, { infantry: 20, archer: 10, cavalry: 0 }); Object.assign(s.military.squad, { infantry: 6, archer: 4 }); });

  const heap = () => page.evaluate(() => (performance as any).memory?.usedJSHeapSize ?? 0);
  const objects = () => page.evaluate(() => (window as any).__PK_GAME__.scene.getScenes(true).reduce((n: number, s: any) => n + s.children.length, 0));
  const samples: Array<{ round: number; heapMB: number; objs: number }> = [];
  const end = Date.now() + minutes * 60_000;
  let round = 0;
  while (Date.now() < end) {
    round++;
    // 1. 主城：升级一栋建筑并加速完成
    await page.evaluate(() => { const gm = (window as any).__PK_GM__; const s = gm.state; s.resources.gem = 500;
      Object.assign(s.resources, { wood: 5000, food: 5000, stone: 5000, iron: 2000, gold: 5000 });
      const b = s.buildings.find((x: any) => !x.busyUntil && gm.buildings.upgradeInfo(x.instanceId)?.block == null);
      if (b) { gm.buildings.upgrade(b.instanceId); gm.buildings.speedUp(b.instanceId); } });
    // 2. 世界地图：派遣并立即完成
    await page.click('[data-nav="world"]');
    await page.waitForFunction(() => (window as any).__PK_WORLD__?.sys.isActive());
    await page.evaluate(() => { const gm = (window as any).__PK_GM__; const w = gm.world;
      for (const id of ['r_wood1', 'r_food1', 'm1', 'm2', 'r_stone1']) { try { w.dispatch(id, { troops: { infantry: 3 }, heroes: [] }); } catch { /* 不可派遣 */ } }
      const now = Date.now(); for (const m of w.marches) { m.start = now - 3000; m.arrive = now - 2000; m.end = now - 1000; } });
    await page.waitForTimeout(1500);
    await page.keyboard.press('Escape').catch(() => {});
    await page.evaluate(() => { for (const d of document.querySelectorAll('#pk-report-ok')) (d as HTMLElement).click(); });
    // 3. 塔防：开战、建塔、2 倍速打完
    const lv = ['L1', 'L2', 'L3'][round % 3];
    await page.evaluate((lv) => { const gm = (window as any).__PK_GM__; for (const id of ['L1', 'L2']) gm.state.battle_progress.levels[id] ??= { stars: 1, clears: 1, best_lives: 10 }; (window as any).__PK_APP__.startBattle(lv); }, lv);
    await page.waitForFunction(() => !!(window as any).__PK_BATTLE__?.sim && (window as any).__PK_BATTLE__.sys.isActive());
    await page.evaluate(() => { const sc = (window as any).__PK_BATTLE__; const sim = sc.sim; sim.gold += 2000;
      sim.map.spots.filter((s: any) => s.kind === 'tower').slice(0, 8).forEach((s: any, i: number) => { try { sim.build(s.id, ['arrow', 'cannon', 'mage', 'ballista'][i % 4]); } catch { /* */ } });
      sc.speed = 2; sim.callNextWave(); });
    // 实时运行 8 秒（渲染、特效、对象池），然后快进到结束
    await page.waitForTimeout(8000);
    await page.evaluate(() => { const sim = (window as any).__PK_BATTLE__.sim; for (let i = 0; i < 90000 && !sim.over; i++) { if (sim.phase === 'between') sim.callNextWave(); sim.step(); } });
    await expect(page.locator('#pk-result')).toBeVisible({ timeout: 10000 });
    await page.click('#pk-result-exit');
    await page.waitForTimeout(800);
    // 4. 回主城，领取所有可领取任务
    await page.evaluate(async () => { const app = (window as any).__PK_APP__; const gm = (window as any).__PK_GM__;
      for (const t of ['main', 'side', 'daily', 'achievement']) for (const q of gm.quests.list(t)) if (q.done && !q.claimed) { try { gm.quests.claim(q.def.id); } catch { /* */ } } void app; });
    await page.keyboard.press('Escape').catch(() => {});
    await waitCity(page).catch(async () => { await page.keyboard.press('Escape'); await waitCity(page); });
    await page.waitForTimeout(500);
    await page.evaluate(() => (window as any).gc?.());
    samples.push({ round, heapMB: Math.round((await heap()) / 1e5) / 10, objs: await objects() });
    console.log(`第 ${round} 轮`, JSON.stringify(samples[samples.length - 1]));
  }
  console.log('样本', JSON.stringify(samples));
  expect(errors).toEqual([]);
  expect(round).toBeGreaterThanOrEqual(3);
  // 后半程内存不应比前几轮持续增长超过 50%
  const early = Math.max(...samples.slice(0, 3).map((s) => s.heapMB));
  const late = Math.min(...samples.slice(-3).map((s) => s.heapMB));
  expect(late).toBeLessThan(early * 1.5);
  // 回到主城后场景对象数量稳定（没有泄漏的精灵）
  const objs = samples.map((s) => s.objs);
  expect(Math.max(...objs.slice(-3)) - Math.min(...objs.slice(1, 4))).toBeLessThan(80);
});
