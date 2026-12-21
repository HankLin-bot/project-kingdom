import Phaser from 'phaser';
import { detectPlatform } from '@/platform/PlatformAdapter';
import { GameManager } from '@/game/managers/GameManager';
import { BootScene } from '@/game/scenes/BootScene';
import { LoadingScene } from '@/game/scenes/LoadingScene';
import { MainCityScene } from '@/game/scenes/MainCityScene';

async function start() {
  const platform = await detectPlatform();
  await GameManager.boot(platform);

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#1d2a1a',
    scale: {
      mode: Phaser.Scale.RESIZE, // 跟随屏幕尺寸，竖屏优先；UI 按安全区域布局
      width: window.innerWidth,
      height: window.innerHeight,
    },
    render: { antialias: true, roundPixels: false },
    input: { activePointers: 2 },
    fps: { target: 60, min: 30 },
    scene: [BootScene, LoadingScene, MainCityScene],
  });

  // 后台时暂停游戏循环，回前台恢复
  GameManager.instance.bus.on('app.pause', () => game.loop.sleep());
  GameManager.instance.bus.on('app.resume', () => game.loop.wake());
  (window as any).__PK_GAME__ = game;
}

start().catch((e) => {
  console.error('[Boot] 启动失败', e);
  document.body.insertAdjacentHTML('beforeend',
    `<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;color:#fff;font:16px sans-serif;padding:24px;text-align:center">游戏启动失败：${String((e as Error)?.message ?? e)}</div>`);
});
