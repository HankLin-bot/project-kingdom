import { describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '@/storage/StorageAdapter';
import { SaveManager, MAIN_SLOT } from '@/game/managers/SaveManager';
import { createNewGameState, SAVE_VERSION } from '@/game/config/GameState';
import { decodeSave, encodeSave, migrateSave, CorruptSaveError, SaveVersionError } from '@/storage/SaveMigration';
import { EventBus, type GameEvents } from '@/game/utils/EventBus';

describe('存档', () => {
  it('新存储返回 none', async () => {
    const sm = new SaveManager(new MemoryStorageAdapter());
    expect((await sm.load()).status).toBe('none');
  });

  it('保存后可以恢复', async () => {
    const st = new MemoryStorageAdapter();
    const sm = new SaveManager(st);
    const s = createNewGameState();
    s.resources.gold = 1234;
    await sm.save(s);
    const r = await new SaveManager(st).load();
    expect(r.status).toBe('ok');
    if (r.status === 'ok') expect(r.state.resources.gold).toBe(1234);
  });

  it('主档损坏时从备份恢复', async () => {
    const st = new MemoryStorageAdapter();
    const sm = new SaveManager(st);
    const s = createNewGameState();
    s.resources.wood = 111; await sm.save(s);
    s.resources.wood = 222; await sm.save(s); // 备份 = 111
    const main = (await st.get(MAIN_SLOT))!;
    await st.set(MAIN_SLOT, main.slice(0, main.length / 2)); // 模拟写入中断
    const r = await sm.load();
    expect(r.status).toBe('recovered');
    if (r.status === 'recovered') expect(r.state.resources.wood).toBe(111);
  });

  it('主档和备份都损坏时报告 corrupt', async () => {
    const st = new MemoryStorageAdapter();
    await st.set(MAIN_SLOT, '{bad'); await st.set(MAIN_SLOT + '.backup', 'nope');
    expect((await new SaveManager(st).load()).status).toBe('corrupt');
  });

  it('校验和发现被篡改的数据', () => {
    const text = encodeSave(createNewGameState());
    const tampered = text.replace('"gold":300', '"gold":999');
    expect(() => decodeSave(tampered)).toThrow(CorruptSaveError);
  });

  it('JSON 导出 / 导入（跨平台迁移）', async () => {
    const a = new SaveManager(new MemoryStorageAdapter());
    const s = createNewGameState(); s.player.name = '亚瑟';
    const exported = a.exportSave(s);
    const b = new SaveManager(new MemoryStorageAdapter());
    const imported = await b.importSave(exported);
    expect(imported.player.name).toBe('亚瑟');
    const r = await b.load();
    expect(r.status === 'ok' && r.state.player.name).toBe('亚瑟');
  });

  it('版本迁移按顺序执行并补全缺失字段', () => {
    const old = { save_version: 1, created_at: 1, resources: { wood: 7 } };
    const migrations = {
      1: (s: any) => ({ ...s, foo: 'a' }),
      2: (s: any) => ({ ...s, foo: s.foo + 'b' }),
    };
    const out: any = migrateSave(old, migrations, 3);
    expect(out.save_version).toBe(3);
    expect(out.foo).toBe('ab');
    expect(out.resources.wood).toBe(7);
    expect(out.resources.food).toBe(500); // 默认值补全
  });

  it('拒绝比游戏更新的存档', () => {
    expect(() => migrateSave({ save_version: SAVE_VERSION + 1 })).toThrow(SaveVersionError);
  });

  it('保存成功发出 save.completed 事件', async () => {
    const bus = new EventBus<GameEvents>();
    let fired = 0; bus.on('save.completed', () => fired++);
    await new SaveManager(new MemoryStorageAdapter(), bus).save(createNewGameState());
    expect(fired).toBe(1);
  });
});
