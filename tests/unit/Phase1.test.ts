import { describe, expect, it } from 'vitest';
import { formatNum, sanitizeName, exportFileName } from '@/game/utils/format';
import { DialogStack } from '@/ui/components/DialogStack';
import { GameManager } from '@/game/managers/GameManager';
import { MAIN_SLOT } from '@/game/managers/SaveManager';
import { MemoryStorageAdapter } from '@/storage/StorageAdapter';
import { EventBus, type GameEvents } from '@/game/utils/EventBus';
import type { PlatformAdapter } from '@/platform/PlatformAdapter';
import { allBuildingDefs as buildings } from '@/game/config/buildingData';

const fakePlatform: PlatformAdapter = {
  vibrate: () => {},
  platform: 'web', init: async () => {}, createStorage: async () => new MemoryStorageAdapter(),
  onPause: () => {}, onResume: () => {}, exportFile: async () => {}, exitApp: async () => {},
};

async function makeGM(storage = new MemoryStorageAdapter()) {
  const gm = new GameManager(fakePlatform, new EventBus<GameEvents>());
  await gm.attachStorage(storage);
  return { gm, storage };
}

describe('格式化', () => {
  it('资源数字', () => {
    expect(formatNum(0)).toBe('0');
    expect(formatNum(9999)).toBe('9999');
    expect(formatNum(12345)).toBe('1.2万');
    expect(formatNum(10000)).toBe('1万');
    expect(formatNum(1_234_567)).toBe('123万');
    expect(formatNum(250_000_000)).toBe('2.5亿');
    expect(formatNum(12.9)).toBe('12');
  });
  it('领主名称', () => {
    expect(sanitizeName('  亚瑟  ')).toBe('亚瑟');
    expect(sanitizeName('')).toBeNull();
    expect(sanitizeName('   ')).toBeNull();
    expect(sanitizeName('一二三四五六七八九十一二')).toBe('一二三四五六七八九十一二');
    expect(sanitizeName('一二三四五六七八九十一二三')).toBeNull();
    expect(sanitizeName('a\u0000b')).toBe('ab');
  });
  it('导出文件名', () => {
    expect(exportFileName(new Date(2026, 11, 21, 9, 5).getTime())).toBe('project-kingdom-20261221-0905.json');
  });
});

describe('弹窗栈（返回键）', () => {
  it('后开的先关；栈空时不消费', () => {
    const st = new DialogStack(); const closed: string[] = [];
    const a = st.push(() => { closed.push('a'); st.remove(a); });
    const b = st.push(() => { closed.push('b'); st.remove(b); });
    expect(st.back()).toBe(true);
    expect(st.back()).toBe(true);
    expect(st.back()).toBe(false);
    expect(closed).toEqual(['b', 'a']);
  });
  it('不可关闭的弹窗吞掉返回键但不关闭', () => {
    const st = new DialogStack(); let n = 0;
    st.push(() => n++, false);
    expect(st.back()).toBe(true);
    expect(n).toBe(0);
    expect(st.size).toBe(1);
  });
});

describe('GameManager 存档流程', () => {
  it('首次启动：没有可继续的存档', async () => {
    const { gm } = await makeGM();
    expect(gm.canContinue).toBe(false);
    expect(() => gm.continueGame()).toThrow();
  });

  it('新游戏 → 改名 → 重启后继续，数据一致', async () => {
    const { gm, storage } = await makeGM();
    await gm.newGame('  兰斯洛特 ');
    expect(gm.state!.player.name).toBe('兰斯洛特');
    expect(gm.rename('高文')).toBe(true);
    expect(gm.rename('')).toBe(false);
    await gm.saveNow();
    const { gm: gm2 } = await makeGM(storage);
    expect(gm2.canContinue).toBe(true);
    expect(gm2.continueGame().player.name).toBe('高文');
  });

  it('损坏存档：开始新游戏前保留原始数据', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.set(MAIN_SLOT, '{broken');
    const { gm } = await makeGM(storage);
    expect(gm.lastLoad.status).toBe('corrupt');
    await gm.newGame('新领主');
    const keys = await storage.keys();
    const kept = keys.find((k) => k.startsWith('corrupt.') && !k.endsWith('.backup'));
    expect(kept).toBeTruthy();
    expect(await storage.get(kept!)).toBe('{broken');
    expect(gm.state!.player.name).toBe('新领主');
  });

  it('主档损坏从备份恢复后，继续游戏会修复主档', async () => {
    const storage = new MemoryStorageAdapter();
    const { gm } = await makeGM(storage);
    await gm.newGame('A'); gm.rename('B'); await gm.saveNow();
    await storage.set(MAIN_SLOT, 'garbage');
    const { gm: gm2 } = await makeGM(storage);
    expect(gm2.lastLoad.status).toBe('recovered');
    gm2.continueGame();
    await gm2.saveNow();
    const { gm: gm3 } = await makeGM(storage);
    expect(gm3.lastLoad.status).toBe('ok');
  });

  it('导出后导入到另一台设备（另一个存储）', async () => {
    const { gm } = await makeGM();
    await gm.newGame('迁移测试');
    gm.state!.resources.gold = 4321;
    const { content, filename } = gm.exportSave();
    expect(filename).toMatch(/^project-kingdom-\d{8}-\d{4}\.json$/);
    const { gm: other } = await makeGM();
    const s = await other.importSave(content);
    expect(s.player.name).toBe('迁移测试');
    expect(s.resources.gold).toBe(4321);
  });

  it('导入无效文件时不改变当前存档', async () => {
    const { gm, storage } = await makeGM();
    await gm.newGame('原档');
    const before = await storage.get(MAIN_SLOT);
    await expect(gm.importSave('{"hello":1}')).rejects.toThrow();
    expect(await storage.get(MAIN_SLOT)).toBe(before);
    expect(gm.state!.player.name).toBe('原档');
  });

  it('设置独立于存档保存', async () => {
    const { gm, storage } = await makeGM();
    await gm.setSetting('music', false);
    const { gm: gm2 } = await makeGM(storage);
    expect(gm2.settings.music).toBe(false);
    expect(gm2.settings.sfx).toBe(true);
  });
});

describe('建筑配置', () => {
  it('15 种建筑、ID 唯一、字段完整', () => {
    expect(buildings).toHaveLength(15);
    expect(new Set(buildings.map((b) => b.building_id)).size).toBe(15);
    for (const b of buildings) {
      expect(b.building_name).toBeTruthy();
      expect(b.footprint).toHaveLength(2);
      expect(b.unlock_town_level).toBeGreaterThanOrEqual(1);
    }
  });
});
