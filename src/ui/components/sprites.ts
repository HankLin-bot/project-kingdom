import { h } from './dom';
import battleArt from '@/data/art/battle_manifest.json';

type Sheet = { frameWidth: number; frameHeight: number; frames: number };
const SHEETS = battleArt as unknown as { enemies: Record<string, Sheet>; heroes: Record<string, Sheet>; soldiers: Record<string, Sheet> };

/** 用 CSS 显示精灵表的第 0 帧（敌人 / 英雄头像） */
export function spriteThumb(group: 'enemies' | 'heroes' | 'soldiers', id: string, height = 54, frame = 0) {
  const info = SHEETS[group][id];
  const k = height / info.frameHeight;
  const w = Math.round(info.frameWidth * k);
  return h('span', { class: 'pk-sprite', style: `width:${w}px;height:${height}px;background-image:url(assets/${group}/${id}.png);background-size:${Math.round(info.frameWidth * info.frames * k)}px ${height}px;background-position:${-frame * w}px 0` });
}
