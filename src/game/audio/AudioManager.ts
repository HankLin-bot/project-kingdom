import type Phaser from 'phaser';
import type { EventBus, GameEvents } from '@/game/utils/EventBus';

export const SFX = ['click', 'open', 'error', 'coin', 'build', 'done', 'quest', 'horn', 'arrow', 'bolt', 'cannon', 'magic', 'hit', 'die',
  'skill', 'explode', 'leak', 'deploy', 'victory', 'defeat'] as const;
export const MUSIC = ['music_city', 'music_battle'] as const;
export type SfxKey = typeof SFX[number];
export type MusicKey = typeof MUSIC[number];

/** 每个音效的音量与最小间隔（毫秒），避免战斗中同一音效叠成噪音 */
const MIX: Partial<Record<SfxKey, { v: number; gap: number }>> = {
  click: { v: 0.5, gap: 40 }, hit: { v: 0.35, gap: 70 }, arrow: { v: 0.4, gap: 60 }, bolt: { v: 0.45, gap: 80 },
  cannon: { v: 0.55, gap: 120 }, magic: { v: 0.4, gap: 90 }, die: { v: 0.45, gap: 60 }, explode: { v: 0.6, gap: 120 },
};

interface AudioSettings { sfx: boolean; music: boolean; vibrate: boolean }

/**
 * 音效与音乐：基于 Phaser 声音系统（WebAudio）。音乐循环播放、切换时淡入淡出；
 * 设置里关闭音效/音乐立即生效；应用切到后台时 Phaser 自动暂停声音。
 */
export class AudioManager {
  private last = new Map<string, number>();
  private music: Phaser.Sound.BaseSound | null = null;
  private musicKey: MusicKey | null = null;
  private wanted: MusicKey | null = null;
  /** 播放统计（测试用） */
  readonly played: string[] = [];

  /** 震动由平台层实现（main.ts 注入） */
  vibrator: (pattern: number | number[]) => void = (p) => { try { navigator.vibrate?.(p); } catch { /* 不支持 */ } };
  /** 震动统计（测试用） */
  readonly vibrated: Array<number | number[]> = [];

  constructor(private game: Phaser.Game, private settings: AudioSettings, bus?: EventBus<GameEvents>) {
    bus?.on('settings.changed', ({ key }) => { if (key === 'music') this.applyMusic(); });
  }

  private get ready() { return !!this.game.cache?.audio; }

  play(key: SfxKey, volume = 1) {
    if (!this.settings.sfx || !this.ready) return;
    const m = MIX[key] ?? { v: 0.6, gap: 30 };
    const now = performance.now();
    if (now - (this.last.get(key) ?? -1e9) < m.gap) return;
    this.last.set(key, now);
    this.played.push(key);
    if (this.played.length > 50) this.played.shift();
    if (!this.game.cache.audio.exists(key)) return;
    try { this.game.sound.play(key, { volume: m.v * volume, detune: (Math.random() - 0.5) * 60 }); } catch { /* 声音系统未就绪 */ }
  }

  /** 切换背景音乐（null 为静音） */
  setMusic(key: MusicKey | null) {
    this.wanted = key;
    this.applyMusic();
  }

  private applyMusic() {
    const key = this.settings.music ? this.wanted : null;
    if (key === this.musicKey && (key == null || this.music?.isPlaying)) return;
    const old = this.music;
    if (old) {
      const tw = this.game.scene.getScenes(true)[0]?.tweens;
      if (tw) tw.add({ targets: old, volume: 0, duration: 400, onComplete: () => old.destroy() });
      else old.destroy();
    }
    this.music = null;
    this.musicKey = key;
    if (!key || !this.ready || !this.game.cache.audio.exists(key)) return;
    try {
      const s = this.game.sound.add(key, { loop: true, volume: 0 });
      s.play();
      this.music = s;
      const tw = this.game.scene.getScenes(true)[0]?.tweens;
      if (tw) tw.add({ targets: s, volume: 0.32, duration: 800 }); else (s as Phaser.Sound.WebAudioSound).setVolume?.(0.32);
    } catch { /* 浏览器还没允许播放声音：第一次触摸后 Phaser 会解锁 */ }
  }

  get currentMusic() { return this.musicKey; }

  vibrate(pattern: number | number[]) {
    if (!this.settings.vibrate) return;
    this.vibrated.push(pattern);
    if (this.vibrated.length > 20) this.vibrated.shift();
    this.vibrator(pattern);
  }
}

/** 全局实例（在 main.ts 创建） */
export let audio: AudioManager | null = null;
export function setAudio(a: AudioManager) { audio = a; }
export const sfx = (k: SfxKey, v?: number) => audio?.play(k, v);
