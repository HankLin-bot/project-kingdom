import type { PlatformAdapter } from './PlatformAdapter';
import { IndexedDBAdapter } from '@/storage/IndexedDBAdapter';
import { MemoryStorageAdapter, type StorageAdapter } from '@/storage/StorageAdapter';

export class WebAdapter implements PlatformAdapter {
  readonly platform = 'web' as const;

  async init() {
    // 仅生产构建注册 Service Worker（离线缓存 / PWA 安装）
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      try {
        const { registerSW } = await import('virtual:pwa-register');
        const updateSW = registerSW({
          immediate: true,
          // 新版本资源全部下载成功后才会出现；失败时旧 SW 和旧缓存继续生效（即回滚）
          onNeedRefresh() { window.dispatchEvent(new CustomEvent('pk:update-available')); },
          onOfflineReady() { console.info('[PWA] 已可离线运行'); },
        });
        window.addEventListener('pk:apply-update', () => void updateSW(true));
      } catch (e) {
        console.warn('[PWA] Service Worker 注册失败，游戏仍可在线运行', e);
      }
    }
  }

  async createStorage(): Promise<StorageAdapter> {
    try {
      const s = new IndexedDBAdapter();
      await s.init();
      return s;
    } catch (e) {
      console.error('[Storage] IndexedDB 不可用，本次进度不会保存', e);
      return new MemoryStorageAdapter();
    }
  }

  onPause(fn: () => void) {
    document.addEventListener('visibilitychange', () => { if (document.hidden) fn(); });
    window.addEventListener('pagehide', fn);
  }

  onResume(fn: () => void) {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) fn(); });
  }

  async exportFile(filename: string, content: string) {
    const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async exitApp() { /* 网页无法自行关闭 */ }

  vibrate(ms: number) { try { navigator.vibrate?.(ms); } catch { /* 不支持 */ } }
}
