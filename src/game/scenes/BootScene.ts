import Phaser from 'phaser';

/** 最小启动场景：设置输入与缩放，然后进入加载场景 */
export class BootScene extends Phaser.Scene {
  constructor() { super('Boot'); }

  create() {
    this.input.addPointer(1); // 支持双指（默认只有 1 个触点）
    this.scene.start('Loading');
  }
}
