# 测试报告

## Phase 0 — 2026-12-21

环境：Linux，Node 24.22.3，Chromium（Playwright，Pixel 7 视口 412×915，触屏）

| 项目 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `tsc --noEmit` | ✅ 0 错误 |
| 单元测试 | `vitest run` | ✅ 16/16 通过（IsoMath 7、存档 9） |
| 生产构建 | `vite build` | ✅ 成功；Phaser 单独分包 1.19 MB（gzip 318 KB）；SW 预缓存 22 个文件 |
| 端到端 | `playwright test` | ✅ 1/1 通过 |
| Capacitor 同步 | `cap add android && cap sync android` | ✅ 识别 2 个插件（sqlite、app） |
| APK 编译 | `gradlew assembleDebug` | ⚠️ 未执行：开发环境网络策略禁止访问 dl.google.com（Android SDK） |

### 端到端用例明细
1. 启动游戏，主城场景出现，平台识别为 web ✅
2. 触屏点击两个地块，金币 +2 并自动存档 ✅
3. 刷新页面，存档状态 `ok`，金币与刷新前一致（IndexedDB 真实读写）✅
4. Service Worker 激活后断网刷新，游戏仍正常启动 ✅
5. 全程无页面 JS 错误 ✅

### 存档单元测试明细
新存储为空 · 保存后恢复 · 主档截断后从备份恢复 · 主档与备份都损坏报告 corrupt · 校验和识别篡改 ·
JSON 导出→另一存储导入 · 多版本迁移顺序与默认值补全 · 拒绝更新版本存档 · 保存事件

### 已知问题
- 主城左上信息文字随相机缩放略有偏移（Phase 1 会改为独立 HUD 场景）。
- `npm audit` 报 4 个中等级别问题，均在开发依赖（构建工具链）中，不进入游戏包。
