/// <reference lib="webworker" />
/**
 * Service Worker（离线缓存）。所有监听器都在脚本首次执行时同步注册。
 * - 预缓存构建产物（清单由 vite-plugin-pwa 注入 self.__WB_MANIFEST）
 * - 所有页面导航回落到缓存的 index.html，实现离线启动
 * - 新版本安装成功后进入 waiting，等游戏内确认更新后才接管（SKIP_WAITING）；
 *   安装失败时旧版本继续工作 = 自动回滚
 */
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<{ url: string; revision: string | null }> };

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') void self.skipWaiting();
});

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')));
