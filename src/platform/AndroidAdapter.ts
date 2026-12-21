import type { PlatformAdapter } from './PlatformAdapter';
import { SQLiteAdapter } from '@/storage/SQLiteAdapter';
import { IndexedDBAdapter } from '@/storage/IndexedDBAdapter';
import type { StorageAdapter } from '@/storage/StorageAdapter';

export class AndroidAdapter implements PlatformAdapter {
  readonly platform = 'android' as const;
  private pauseFns: Array<() => void> = [];
  private resumeFns: Array<() => void> = [];

  async init() {
    const { App } = await import('@capacitor/app');
    await App.addListener('appStateChange', ({ isActive }) => {
      (isActive ? this.resumeFns : this.pauseFns).forEach((f) => f());
    });
    // 返回键：交给游戏处理（Phase 1 起由场景决定关闭弹窗或询问退出）
    await App.addListener('backButton', () => window.dispatchEvent(new CustomEvent('pk:back')));
  }

  async createStorage(): Promise<StorageAdapter> {
    try {
      const s = new SQLiteAdapter();
      await s.init();
      return s;
    } catch (e) {
      // SQLite 插件异常时退回 WebView 的 IndexedDB，保证仍可存档
      console.error('[Storage] SQLite 初始化失败，改用 IndexedDB', e);
      const s = new IndexedDBAdapter();
      await s.init();
      return s;
    }
  }

  onPause(fn: () => void) { this.pauseFns.push(fn); }
  onResume(fn: () => void) { this.resumeFns.push(fn); }

  async exportFile(filename: string, content: string) {
    // Phase 8 接入 Filesystem/Share 插件；Phase 0 先用 WebView 下载兜底
    const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
