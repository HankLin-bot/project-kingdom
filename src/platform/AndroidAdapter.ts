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
    // 返回键交给游戏：关闭弹窗 / 返回主城 / 询问退出
    await App.addListener('backButton', () => window.dispatchEvent(new CustomEvent('pk:back')));
  }

  async createStorage(): Promise<StorageAdapter> {
    try {
      const s = new SQLiteAdapter();
      await s.init();
      return s;
    } catch (e) {
      console.error('[Storage] SQLite 初始化失败，改用 IndexedDB', e);
      const s = new IndexedDBAdapter();
      await s.init();
      return s;
    }
  }

  onPause(fn: () => void) { this.pauseFns.push(fn); }
  onResume(fn: () => void) { this.resumeFns.push(fn); }

  /**
   * 写入应用缓存目录后调起系统分享面板，玩家可选择「保存到文件」、网盘或发给自己。
   * 不需要存储权限。
   */
  async exportFile(filename: string, content: string) {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const res = await Filesystem.writeFile({ path: `exports/${filename}`, data: content, directory: Directory.Cache, encoding: Encoding.UTF8, recursive: true });
    try {
      await Share.share({ title: '王国物语存档', text: filename, files: [res.uri], dialogTitle: '保存或发送存档' });
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      if (/cancel/i.test(msg)) throw new Error('cancelled');
      throw e;
    }
  }

  vibrate(ms: number) {
    // 原生震动：WebView 不支持浏览器的 navigator.vibrate
    void import('@capacitor/haptics').then(({ Haptics, ImpactStyle }) => {
      if (ms <= 25) return Haptics.impact({ style: ms <= 15 ? ImpactStyle.Light : ImpactStyle.Medium });
      return Haptics.vibrate({ duration: ms });
    }).catch(() => undefined);
  }

  async exitApp() {
    const { App } = await import('@capacitor/app');
    await App.exitApp();
  }
}
