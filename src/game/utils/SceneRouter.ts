import Phaser from 'phaser';
import { eventBus } from './EventBus';

export type SceneKey = 'Title' | 'MainCity' | 'WorldMap' | 'Battle' | 'Hero';

/** 带淡入淡出的场景切换，保证同一时间只有一个主场景在运行 */
export class SceneRouter {
  current: SceneKey | null = null;
  private busy = false;
  /** 切换过程中收到的新请求：等当前切换结束后执行最后一个（不丢弃） */
  private pending: { to: SceneKey; data?: object } | null = null;
  constructor(private game: Phaser.Game) {}

  async go(to: SceneKey, data?: object): Promise<void> {
    if (this.busy) { this.pending = { to, data }; return; }
    if (to === this.current) return;
    this.busy = true;
    try {
      const from = this.current ? this.game.scene.getScene(this.current) : null;
      if (from && from.sys.isActive()) {
        await new Promise<void>((res) => {
          from.cameras.main.fadeOut(180, 0, 0, 0);
          from.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => res());
          setTimeout(res, 400); // 后台标签页中动画不推进时的兜底
        });
        this.game.scene.stop(this.current!);
      }
      this.current = to;
      this.game.scene.start(to, data);
      const sc = this.game.scene.getScene(to);
      sc.events.once(Phaser.Scenes.Events.CREATE, () => sc.cameras.main.fadeIn(220, 0, 0, 0));
      eventBus.emit('scene.changed', { scene: to });
    } finally {
      this.busy = false;
    }
    const next = this.pending;
    this.pending = null;
    if (next) await this.go(next.to, next.data);
  }
}
