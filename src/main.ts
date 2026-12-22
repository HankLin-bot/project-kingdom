import Phaser from 'phaser';
import { detectPlatform } from '@/platform/PlatformAdapter';
import { GameManager } from '@/game/managers/GameManager';
import { BootScene } from '@/game/scenes/BootScene';
import { LoadingScene } from '@/game/scenes/LoadingScene';
import { TitleScene } from '@/game/scenes/TitleScene';
import { MainCityScene } from '@/game/scenes/MainCityScene';
import { WorldMapScene } from '@/game/scenes/WorldMapScene';
import { BattleScene } from '@/game/scenes/BattleScene';
import { HeroScene } from '@/game/scenes/HeroScene';
import { App } from '@/ui/App';

async function start() {
  const platform = await detectPlatform();
  const gm = await GameManager.boot(platform);

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#1d2a1a',
    scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
    render: { antialias: true, roundPixels: false },
    input: { activePointers: 2 },
    fps: { target: 60, min: 30 },
    scene: [BootScene, LoadingScene, TitleScene, MainCityScene, WorldMapScene, BattleScene, HeroScene],
  });

  const app = new App(gm, game);
  game.events.once('loading.done', () => {
    game.scene.stop('Loading');
    app.showTitle();
  });

  // 后台时暂停游戏循环，回前台恢复
  gm.bus.on('app.pause', () => game.loop.sleep());
  gm.bus.on('app.resume', () => game.loop.wake());
  Object.assign(window as any, { __PK_GAME__: game, __PK_APP__: app, __PK_GM__: gm });
}

start().catch((e) => {
  console.error('[Boot] 启动失败', e);
  document.body.insertAdjacentHTML('beforeend',
    `<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;color:#fff;font:16px sans-serif;padding:24px;text-align:center">游戏启动失败：${String((e as Error)?.message ?? e)}</div>`);
});
