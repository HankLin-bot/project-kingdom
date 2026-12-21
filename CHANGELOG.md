# 更新日志

## 0.2.0 — Phase 1（2026-12-21）
- 开始画面、加载进度、主城 HUD、底部导航、设置、领主信息、建造列表、事件中心
- 新游戏 / 继续 / 导入 / 导出；损坏存档提示、自动从备份恢复、新建前保留损坏数据
- 存档改为原子写入（修复：保存后立刻关闭页面可能丢失最后一次修改）
- 修复 PWA 离线缓存：预缓存列表出现重复条目导致 Service Worker 无法安装；改用自写 src/sw.ts
- 修复：选择文件时浏览器先触发焦点事件可能导致导入被当作取消
- 原创 UI 图标 14 个（tools/ui_icons.py 程序化绘制）
- Android：返回键处理、系统分享导出（@capacitor/filesystem、@capacitor/share）

## 0.1.0 — Phase 0（2026-12-21）
- 新建项目：Phaser 3.90 + TypeScript 5.9 + Vite 8 + Capacitor 9.2 + vite-plugin-pwa 2.0
- 平台适配层（Web/Android）与存储适配层（IndexedDB/SQLite/内存）
- 存档：校验和信封、自动备份与回退、串行写入、导入导出、版本迁移框架
- 等距坐标工具（格/世界/屏幕互转、Y-Sorting、占地、地图边界）
- 主城骨架场景：20×20 等距地块、单指拖动、双指缩放、滚轮缩放、点击选格
- PWA 离线缓存与更新提示；Android 工程（竖屏、图标、插件）；GitHub Actions APK 构建
- 文档：README / ARCHITECTURE / GAME_DESIGN / TASKS / ASSET_MANIFEST / TEST_REPORT
