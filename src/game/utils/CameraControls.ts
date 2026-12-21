import Phaser from 'phaser';

export interface CameraControlOpts {
  bounds: Phaser.Geom.Rectangle;
  minZoom: number;
  maxZoom: number;
  startZoom: number;
  center: { x: number; y: number };
  /** 未发生拖动/缩放的轻点 */
  onTap?: (worldX: number, worldY: number, p: Phaser.Input.Pointer) => void;
}

const TAP_SLOP = 10; // px，超过视为拖动

/**
 * 通用相机手势：单指拖动（带惯性）、双指缩放（以双指中点为锚点）、滚轮缩放（以光标为锚点）、轻点。
 */
export function attachCameraControls(scene: Phaser.Scene, o: CameraControlOpts) {
  const cam = scene.cameras.main;
  const b = o.bounds;
  cam.setBounds(b.x, b.y, b.width, b.height);
  cam.setZoom(o.startZoom);
  cam.centerOn(o.center.x, o.center.y);

  let drag: { x: number; y: number; sx: number; sy: number } | null = null;
  let moved = false;
  let pinch: { dist: number; zoom: number } | null = null;
  let vel = { x: 0, y: 0 };
  let last = { x: 0, y: 0, t: 0 };

  const zoomAt = (z: number, sx: number, sy: number) => {
    const before = cam.getWorldPoint(sx, sy);
    cam.setZoom(Phaser.Math.Clamp(z, o.minZoom, o.maxZoom));
    cam.preRender(); // 立即更新矩阵，保证锚点计算准确
    const after = cam.getWorldPoint(sx, sy);
    cam.scrollX += before.x - after.x;
    cam.scrollY += before.y - after.y;
  };

  scene.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
    vel = { x: 0, y: 0 };
    const p1 = scene.input.pointer1, p2 = scene.input.pointer2;
    if (p1.isDown && p2.isDown) {
      pinch = { dist: Phaser.Math.Distance.Between(p1.x, p1.y, p2.x, p2.y), zoom: cam.zoom };
      drag = null; moved = true;
      return;
    }
    moved = false;
    drag = { x: p.x, y: p.y, sx: cam.scrollX, sy: cam.scrollY };
    last = { x: p.x, y: p.y, t: p.event?.timeStamp ?? performance.now() };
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
    if (!moved && Math.hypot(dx, dy) > TAP_SLOP) moved = true;
    if (moved) {
      cam.setScroll(drag.sx - dx / cam.zoom, drag.sy - dy / cam.zoom);
      const t = p.event?.timeStamp ?? performance.now();
      const dt = Math.max(1, t - last.t);
      vel = { x: (-(p.x - last.x) / cam.zoom) / dt, y: (-(p.y - last.y) / cam.zoom) / dt };
      last = { x: p.x, y: p.y, t };
    }
  });

  scene.input.on('pointerup', (p: Phaser.Input.Pointer) => {
    const p1 = scene.input.pointer1, p2 = scene.input.pointer2;
    if (pinch) {
      if (!p1.isDown && !p2.isDown) pinch = null;
      else { // 松开一指后继续用剩余手指拖动
        const rest = p1.isDown ? p1 : p2;
        drag = { x: rest.x, y: rest.y, sx: cam.scrollX, sy: cam.scrollY };
      }
      return;
    }
    if (!moved && drag) {
      const wp = cam.getWorldPoint(p.x, p.y);
      o.onTap?.(wp.x, wp.y, p);
    }
    drag = null;
  });

  // 惯性滑动
  const onUpdate = (_t: number, dt: number) => {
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
  });
}
