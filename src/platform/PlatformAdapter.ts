import type { StorageAdapter } from '@/storage/StorageAdapter';

/**
 * 平台差异全部收敛在这里。游戏核心只依赖此接口。
 */
export interface PlatformAdapter {
  readonly platform: 'web' | 'android';
  init(): Promise<void>;
  createStorage(): Promise<StorageAdapter>;
  /** 前后台切换回调（用于暂停计时器、触发存档） */
  onPause(fn: () => void): void;
  onResume(fn: () => void): void;
  /** 导出存档文件：Web 下载 / Android 系统分享面板（可存到文件、网盘或发给自己） */
  exportFile(filename: string, content: string): Promise<void>;
  /** 退出应用（仅 Android 有效） */
  exitApp(): Promise<void>;
  /** 震动反馈（毫秒）。Android 用原生震动插件，网页用浏览器震动接口 */
  vibrate(ms: number): void;
}

/** 按 [震, 停, 震, …] 的节奏调用单次震动 */
export function vibratePattern(p: PlatformAdapter, pattern: number | number[]) {
  const seq = Array.isArray(pattern) ? pattern : [pattern];
  let t = 0;
  seq.forEach((ms, i) => { if (i % 2 === 0) setTimeout(() => p.vibrate(ms), t); t += ms; });
}

export async function detectPlatform(): Promise<PlatformAdapter> {
  const { Capacitor } = await import('@capacitor/core');
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    const { AndroidAdapter } = await import('./AndroidAdapter');
    return new AndroidAdapter();
  }
  const { WebAdapter } = await import('./WebAdapter');
  return new WebAdapter();
}
