/**
 * 渲染分辨率：画布按设备像素比渲染（最高 2 倍），否则高分屏手机上文字和图片会发虚。
 * 游戏内所有“屏幕像素”相关的数值（相机缩放、手势阈值、固定字号）都要乘以 RES。
 * 省电模式：1 倍分辨率 + 30 帧。
 */
export type Quality = 'high' | 'saver';
export let RES = 1;

export function initResolution(quality: Quality, dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1) {
  RES = quality === 'saver' ? 1 : Math.round(Math.min(2, Math.max(1, dpr)) * 4) / 4;
  return RES;
}

/** 文字纹理分辨率：比画布再高一些，放大地图时文字仍然清晰 */
export const textRes = () => Math.min(3, RES * 1.5);

/** 游戏坐标（设备像素）→ CSS 像素（测试辅助与 DOM 定位用） */
export const toCss = (p: { x: number; y: number }) => ({ x: p.x / RES, y: p.y / RES });

/**
 * 全屏固定画面（开始画面、加载、英雄大厅）：相机放大 RES 倍，场景内继续按 CSS 像素布局。
 * 返回 CSS 像素尺寸。
 */
export function cssCamera(scene: { scale: { width: number; height: number }; cameras: { main: { setZoom(z: number): unknown; centerOn(x: number, y: number): unknown } } }) {
  const width = scene.scale.width / RES, height = scene.scale.height / RES;
  scene.cameras.main.setZoom(RES);
  scene.cameras.main.centerOn(width / 2, height / 2);
  return { width, height };
}
