import Phaser from 'phaser';
import { RES } from './Resolution';

export interface CameraControlOpts {
  bounds: Phaser.Geom.Rectangle;
  minZoom: number;
  maxZoom: number;
  startZoom: number;
  center: { x: number; y: number };
  /** 未发生拖动/缩放/长按的轻点 */
  onTap?: (worldX: number, worldY: number, p: Phaser.Input.Pointer) => void;
  /** 按住不动超过 LONG_PRESS_MS。返回 true 表示接管本次手势的后续拖动（例如长按后直接拖动建筑） */
  onLongPress?: (worldX: number, worldY: number) => boolean | void;
  /**
   * 手指按下时询问：返回 true 表示这次拖动由调用方处理（例如拖动建筑），相机不平移。
   */
  claimDrag?: (worldX: number, worldY: number) => boolean;
  onDragMove?: (worldX: number, worldY: number) => void;
  onDragEnd?: (worldX: number, worldY: number) => void;
}

const TAP_SLOP_CSS = 10;    // CSS px，超过视为拖动
const LONG_PRESS_MS = 450;
const EDGE_PAN_CSS = 48;    // 拖动物体靠近屏幕边缘时自动平移

/**
 * 通用相机手势：单指拖动（带惯性）、双指缩放（以双指中点为锚点）、滚轮缩放、轻点、长按、物体拖动接管。
 */
export function attachCameraControls(scene: Phaser.Scene, opts: CameraControlOpts) {
  // 缩放值以 CSS 像素为准，乘以渲染倍率
  const o = { ...opts, minZoom: opts.minZoom * RES, maxZoom: opts.maxZoom * RES, startZoom: opts.startZoom * RES };
  const TAP_SLOP = TAP_SLOP_CSS * RES, EDGE_PAN = EDGE_PAN_CSS * RES;
  const cam = scene.cameras.main;
  const b = o.bounds;
  cam.setBounds(b.x, b.y, b.width, b.height);
  cam.setZoom(o.startZoom);
  cam.centerOn(o.center.x, o.center.y);

  let drag: { x: number; y: number; sx: number; sy: number } | null = null;
  let claimed = false;
  let moved = false;
  let pinch: { dist: number; zoom: number } | null = null;
  let vel = { x: 0, y: 0 };
  let last = { x: 0, y: 0, t: 0 };
  let longTimer: ReturnType<typeof setTimeout> | null = null;
  let longFired = false;
  let lastPointer: Phaser.Input.Pointer | null = null;

  const cancelLong = () => { if (longTimer) clearTimeout(longTimer); longTimer = null; };

  const zoomAt = (z: number, sx: number, sy: number) => {
    const before = cam.getWorldPoint(sx, sy);
    cam.setZoom(Phaser.Math.Clamp(z, o.minZoom, o.maxZoom));
    cam.preRender();
    const after = cam.getWorldPoint(sx, sy);
    cam.scrollX += before.x - after.x;
    cam.scrollY += before.y - after.y;
  };

  scene.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
    vel = { x: 0, y: 0 };
    const p1 = scene.input.pointer1, p2 = scene.input.pointer2;
    if (p1.isDown && p2.isDown) {
      cancelLong();
      if (claimed) { const w = cam.getWorldPoint(p.x, p.y); o.onDragEnd?.(w.x, w.y); claimed = false; }
      pinch = { dist: Phaser.Math.Distance.Between(p1.x, p1.y, p2.x, p2.y), zoom: cam.zoom };
      drag = null; moved = true;
      return;
    }
    moved = false; longFired = false;
    const wp = cam.getWorldPoint(p.x, p.y);
    claimed = !!o.claimDrag?.(wp.x, wp.y);
    drag = { x: p.x, y: p.y, sx: cam.scrollX, sy: cam.scrollY };
    last = { x: p.x, y: p.y, t: p.event?.timeStamp ?? performance.now() };
    lastPointer = p;
    if (o.onLongPress && !claimed) {
      // 用浏览器计时器而不是场景时钟：长按判定不应受游戏循环节奏影响
      longTimer = setTimeout(() => {
        longTimer = null;
        if (moved || pinch || !p.isDown) return;
        longFired = true;
        const w = cam.getWorldPoint(p.x, p.y);
        if (o.onLongPress!(w.x, w.y)) {
          // 同一根手指继续拖动时交给物体，而不是平移地图
          claimed = true;
          vel = { x: 0, y: 0 };
        }
      }, LONG_PRESS_MS);
    }
  });

  scene.input.on('pointermove', (p: Phaser.Input.Pointer) => {
    const p1 = scene.input.pointer1, p2 = scene.input.pointer2;
    if (pinch && p1.isDown && p2.isDown) {
      const d = Phaser.Math.Distance.Between(p1.x, p1.y, p2.x, p2.y);
      zoomAt(pinch.zoom * (d / Math.max(1, pinch.dist)), (p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
      return;
    }
    if (!p.isDown || !drag) return;
    const dx = p.x - drag.x, dy = p.y - drag.y;
    if (!moved && Math.hypot(dx, dy) > TAP_SLOP) { moved = true; cancelLong(); }
    if (!moved) return;
    lastPointer = p;
    if (claimed) {
      const w = cam.getWorldPoint(p.x, p.y);
      o.onDragMove?.(w.x, w.y);
      return;
    }
    cam.setScroll(drag.sx - dx / cam.zoom, drag.sy - dy / cam.zoom);
    const t = p.event?.timeStamp ?? performance.now();
    const dt = Math.max(1, t - last.t);
    vel = { x: (-(p.x - last.x) / cam.zoom) / dt, y: (-(p.y - last.y) / cam.zoom) / dt };
    last = { x: p.x, y: p.y, t };
  });

  scene.input.on('pointerup', (p: Phaser.Input.Pointer) => {
    cancelLong();
    const p1 = scene.input.pointer1, p2 = scene.input.pointer2;
    if (pinch) {
      if (!p1.isDown && !p2.isDown) pinch = null;
      else {
        const rest = p1.isDown ? p1 : p2;
        drag = { x: rest.x, y: rest.y, sx: cam.scrollX, sy: cam.scrollY };
      }
      return;
    }
    const wp = cam.getWorldPoint(p.x, p.y);
    if (claimed) {
      claimed = false;
      if (moved) o.onDragEnd?.(wp.x, wp.y);
      else if (!longFired) o.onTap?.(wp.x, wp.y, p);
    } else if (!moved && drag && !longFired) {
      o.onTap?.(wp.x, wp.y, p);
    }
    drag = null;
  });

  const onUpdate = (_t: number, dt: number) => {
    // 拖动物体到屏幕边缘时自动平移相机
    if (claimed && moved && lastPointer?.isDown) {
      const { width, height } = scene.scale;
      const px = lastPointer.x, py = lastPointer.y;
      const sp = 0.6 * dt / cam.zoom;
      let ex = 0, ey = 0;
      if (px < EDGE_PAN) ex = -sp; else if (px > width - EDGE_PAN) ex = sp;
      if (py < EDGE_PAN + 90) ey = -sp; else if (py > height - EDGE_PAN - 80) ey = sp;
      if (ex || ey) {
        cam.scrollX += ex; cam.scrollY += ey;
        const w = cam.getWorldPoint(px, py);
        o.onDragMove?.(w.x, w.y);
      }
      return;
    }
    if (drag || pinch || (Math.abs(vel.x) < 0.01 && Math.abs(vel.y) < 0.01)) return;
    cam.scrollX += vel.x * dt;
    cam.scrollY += vel.y * dt;
    const f = Math.pow(0.9, dt / 16);
    vel.x *= f; vel.y *= f;
  };
  scene.events.on(Phaser.Scenes.Events.UPDATE, onUpdate);

  scene.input.on('wheel', (p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
    zoomAt(cam.zoom * (dy > 0 ? 0.9 : 1.1), p.x, p.y);
  });

  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
    scene.events.off(Phaser.Scenes.Events.UPDATE, onUpdate);
    cancelLong();
  });
}
