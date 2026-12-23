import { describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '@/storage/StorageAdapter';
import { SaveManager, SNAP_GAP_MS, SNAP_KEEP } from '@/game/managers/SaveManager';
import { createNewGameState } from '@/game/config/GameState';
import { decodeSave } from '@/storage/SaveMigration';
import { initResolution, RES, textRes } from '@/game/utils/Resolution';
import { AudioManager } from '@/game/audio/AudioManager';
import { vibratePattern, type PlatformAdapter } from '@/platform/PlatformAdapter';

describe('自动备份', () => {
  it('间隔不足不重复备份；最多保留 3 份；可读出并校验', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.init();
    const sm = new SaveManager(storage);
    const s = createNewGameState(0);
    const t0 = 1_800_000_000_000;
    expect(await sm.snapshot(s, t0)).not.toBeNull();
    expect(await sm.snapshot(s, t0 + 1000)).toBeNull();
    for (let i = 1; i <= 4; i++) { s.player.name = `第${i}份`; await sm.snapshot(s, t0 + i * SNAP_GAP_MS); }
    const list = await sm.snapshots();
    expect(list).toHaveLength(SNAP_KEEP);
    expect(list.map((x) => x.name)).toEqual(['第4份', '第3份', '第2份']);
    // 旧备份的数据被删除
    expect((await storage.keys()).filter((k) => k.startsWith('save.snap.'))).toHaveLength(SNAP_KEEP);
    expect(decodeSave(await sm.snapshotText(list[1].key)).player.name).toBe('第3份');
    await expect(sm.snapshotText('save.snap.0')).rejects.toThrow('备份不存在');
  });
});

describe('渲染分辨率', () => {
  it('高清按屏幕像素密度（最多 2 倍），省电模式固定 1 倍', () => {
    expect(initResolution('high', 3)).toBe(2);
    expect(initResolution('high', 2.625)).toBe(2);
    expect(initResolution('high', 1.5)).toBe(1.5);
    expect(initResolution('high', 1)).toBe(1);
    expect(initResolution('saver', 3)).toBe(1);
    initResolution('high', 2);
    expect(RES).toBe(2);
    expect(textRes()).toBe(3);
    initResolution('high', 1);
  });
});

describe('音效', () => {
  const fakeGame = () => {
    const plays: string[] = [];
    const game = { cache: { audio: { exists: () => true } }, sound: { play: (k: string) => { plays.push(k); return true; }, add: () => ({ play() {}, destroy() {}, isPlaying: true }) }, scene: { getScenes: () => [] } };
    return { game: game as any, plays };
  };
  it('同一音效短时间内不会重复叠加；关闭音效后不播放', async () => {
    const { game, plays } = fakeGame();
    const settings = { sfx: true, music: true, vibrate: false };
    const a = new AudioManager(game, settings);
    a.play('hit'); a.play('hit'); a.play('arrow');
    expect(plays).toEqual(['hit', 'arrow']);
    await new Promise((r) => setTimeout(r, 90));
    a.play('hit');
    expect(plays).toEqual(['hit', 'arrow', 'hit']);
    settings.sfx = false;
    a.play('coin');
    expect(plays).not.toContain('coin');
  });
  it('音乐随设置开关', () => {
    const { game } = fakeGame();
    const settings = { sfx: true, music: false, vibrate: false };
    const a = new AudioManager(game, settings);
    a.setMusic('music_city');
    expect(a.currentMusic).toBeNull();
    settings.music = true;
    a.setMusic('music_city');
    expect(a.currentMusic).toBe('music_city');
    a.setMusic('music_battle');
    expect(a.currentMusic).toBe('music_battle');
  });
});

describe('震动', () => {
  it('震动交给平台层；节奏 [震, 停, 震] 依次执行；设置关闭后不震', async () => {
    const calls: Array<[number, number]> = [];
    const t0 = Date.now();
    const p = { vibrate: (ms: number) => calls.push([ms, Date.now() - t0]) } as unknown as PlatformAdapter;
    const settings = { sfx: true, music: true, vibrate: true };
    const a = new AudioManager({ cache: {}, sound: {}, scene: { getScenes: () => [] } } as any, settings);
    a.vibrator = (pat) => vibratePattern(p, pat);
    a.vibrate([30, 60, 30]);
    await new Promise((r) => setTimeout(r, 150));
    expect(calls.map((c) => c[0])).toEqual([30, 30]);
    expect(calls[1][1]).toBeGreaterThanOrEqual(80);
    settings.vibrate = false;
    a.vibrate(40);
    expect(calls).toHaveLength(2);
  });
});
