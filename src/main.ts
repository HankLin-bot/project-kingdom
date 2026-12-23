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
import { initResolution, RES, textRes } from '@/game/utils/Resolution';
import { AudioManager, setAudio } from '@/game/audio/AudioManager';
import { vibratePattern } from '@/platform/PlatformAdapter';

// 文字默认按渲染倍率生成纹理，否则高分屏上发虚
const origText = Phaser.GameObjects.GameObjectFactory.prototype.text;
Phaser.GameObjects.GameObjectFactory.prototype.text = function (this: Phaser.GameObjects.GameObjectFactory, ...args: Parameters<typeof origText>) {
  const t = origText.apply(this, args);
  if (t.style.resolution < textRes()) t.setResolution(textRes());
  return t;
};

async function start() {
  const platform = await detectPlatform();
  const gm = await GameManager.boot(platform);
  initResolution(gm.settings.quality);
  const saver = gm.settings.quality === 'saver';
  const size = () => ({ w: Math.max(1, Math.round(window.innerWidth * RES)), h: Math.max(1, Math.round(window.innerHeight * RES)) });
  const s0 = size();

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#1d2a1a',
    // 画布按设备像素渲染，再缩小显示（zoom = 1/RES），保证高分屏清晰
    scale: { mode: Phaser.Scale.NONE, width: s0.w, height: s0.h, zoom: 1 / RES },
    render: { antialias: true, roundPixels: false, powerPreference: saver ? 'low-power' : 'high-performance' },
    input: { activePointers: 2 },
    // 帧率上限：省电 30；默认 60（120Hz 屏幕上省一半电）；开启高刷新率时不限
    fps: { target: saver ? 30 : 60, min: 20, limit: saver ? 30 : gm.settings.highFps ? 0 : 60 },
    scene: [BootScene, LoadingScene, TitleScene, MainCityScene, WorldMapScene, BattleScene, HeroScene],
  });

  // 窗口大小变化（旋转、软键盘、地址栏收起）时调整画布
  let rt: ReturnType<typeof setTimeout> | null = null;
  const onResize = () => {
    if (rt) clearTimeout(rt);
    rt = setTimeout(() => { const s = size(); if (s.w !== game.scale.width || s.h !== game.scale.height) game.scale.resize(s.w, s.h); }, 60);
  };
  window.addEventListener('resize', onResize);
  window.visualViewport?.addEventListener('resize', onResize);

  const audioMgr = new AudioManager(game, gm.settings, gm.bus);
  audioMgr.vibrator = (pattern) => vibratePattern(platform, pattern);
  setAudio(audioMgr);
  const app = new App(gm, game);
  game.events.once('loading.done', () => {
    game.scene.stop('Loading');
    app.showTitle();
  });

  // 后台时暂停游戏循环，回前台恢复
  gm.bus.on('app.pause', () => { game.loop.sleep(); try { game.sound.pauseAll(); } catch { /* 无声音系统 */ } });
  gm.bus.on('app.resume', () => { game.loop.wake(); try { game.sound.resumeAll(); } catch { /* 无声音系统 */ } });
  // 帧率显示（设置中开启）
  const fpsEl = document.createElement('div');
  fpsEl.className = 'pk-fps'; fpsEl.id = 'pk-fps';
  document.body.append(fpsEl);
  setInterval(() => {
    fpsEl.style.display = gm.settings.showFps ? '' : 'none';
    if (gm.settings.showFps) fpsEl.textContent = `${Math.round(game.loop.actualFps)} FPS · ${RES}x`;
  }, 500);

  Object.assign(window as any, { __PK_AUDIO__: audioMgr, __PK_GAME__: game, __PK_APP__: app, __PK_GM__: gm });
}

// 安卓长按会弹出系统菜单（保存图片等），游戏中禁用
document.addEventListener('contextmenu', (e) => e.preventDefault());

start().catch((e) => {
  console.error('[Boot] 启动失败', e);
  document.body.insertAdjacentHTML('beforeend',
    `<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;color:#fff;font:16px sans-serif;padding:24px;text-align:center">游戏启动失败：${String((e as Error)?.message ?? e)}</div>`);
});
