import { test } from '@playwright/test';
import { waitTitle, newGame } from './helpers';

/** 性能探针（不是常规测试）：PK_PERF=1 时运行，测量每帧 JavaScript 耗时 */
test.skip(!process.env.PK_PERF, '仅在 PK_PERF=1 时运行');
for (const quality of ['high', 'saver'] as const) {
  test(`帧耗时 ${quality}`, async ({ page }) => {
    await page.goto('/'); await waitTitle(page);
    await page.evaluate(async (q) => { await (window as any).__PK_GM__.setSetting('quality', q); }, quality);
    await page.reload(); await waitTitle(page); await newGame(page, '测速');
    const measure = (label: string) => page.evaluate(async (label) => {
      const game = (window as any).__PK_GAME__;
      const loop = game.loop;
      const orig = loop.callback;
      const ds: number[] = [];
      loop.callback = (t: number, d: number) => { const a = performance.now(); orig(t, d); ds.push(performance.now() - a); };
      await new Promise((r) => setTimeout(r, 4000));
      loop.callback = orig;
      ds.sort((a, b) => a - b);
      const avg = ds.reduce((s, x) => s + x, 0) / ds.length;
      return `${label}: 帧数 ${ds.length}/4s · 平均 ${avg.toFixed(2)}ms · 95% ${ds[Math.floor(ds.length * 0.95)].toFixed(2)}ms · 画布 ${game.scale.width}x${game.scale.height}`;
    }, label);
    // 主城：加满建筑
    await page.evaluate(() => { const gm = (window as any).__PK_GM__; const s = gm.state; let n = 0;
      for (const id of ['house', 'house', 'house', 'farm', 'lumber_mill', 'quarry', 'quarry', 'warehouse', 'arrow_tower', 'arrow_tower', 'arrow_tower', 'wall', 'wall', 'wall', 'wall', 'wall']) for (let c = 1; c < 22 && n >= 0; c++) for (let r = 1; r < 22; r++) { if (gm.buildings.map.checkBuilding(id, c, r).ok) { s.buildings.push({ instanceId: 'p' + n++, buildingId: id, col: c, row: r, level: 1 + (n % 9), busyUntil: null, flipped: false }); gm.buildings.map.place(s.buildings[s.buildings.length - 1]); c = 99; break; } } });
    await page.evaluate(() => (window as any).__PK_APP__.enterGame?.());
    await page.waitForTimeout(1000);
    console.log(quality, await measure('主城'));
    await page.click('[data-nav="world"]');
    await page.waitForFunction(() => (window as any).__PK_WORLD__?.sys.isActive());
    await page.waitForTimeout(800);
    console.log(quality, await measure('世界地图'));
    await page.evaluate(() => (window as any).__PK_APP__.startBattle('L1'));
    await page.waitForFunction(() => !!(window as any).__PK_BATTLE__?.sim);
    await page.evaluate(() => { const sc = (window as any).__PK_BATTLE__; const sim = sc.sim; sim.gold += 5000;
      sim.map.spots.filter((s: any) => s.kind === 'tower').slice(0, 10).forEach((s: any, i: number) => sim.build(s.id, ['arrow', 'cannon', 'mage', 'ballista'][i % 4]));
      for (let i = 0; i < 40; i++) (sim as any).spawn(['footman', 'runner', 'brute', 'archer'][i % 4], 0, i * 0.6);
      sc.speed = 2; });
    await page.waitForTimeout(500);
    console.log(quality, await measure('战斗（40 个敌人、10 座塔、2 倍速）'));
  });
}
