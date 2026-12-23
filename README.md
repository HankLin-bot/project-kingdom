# 王国物语 · Project Kingdom

原创单机中世纪王国经营 + 塔防 + RPG + 策略手机游戏。竖屏、2.5D 等距卡通风格、全中文界面。
不需要账号、服务器或网络，所有进度保存在设备本地。

**版本 1.0.0 · 全部 10 个开发阶段（Phase 0–9）已完成**（详见 `TASKS.md`、`TEST_REPORT.md`）

## 下载与游玩

| | 地址 |
|---|---|
| Android APK（推荐） | https://github.com/HankLin-bot/project-kingdom/releases/download/apk/project-kingdom.apk |
| 网页版 / PWA | https://hanklin-bot.github.io/project-kingdom/ （需先开启 GitHub Pages，见 `INSTALL.md`） |
| 版本发布（APK、网页版、美术素材压缩包） | https://github.com/HankLin-bot/project-kingdom/releases |

安装、更新、存档迁移、网页部署与从源码构建：**`INSTALL.md`**。

## 游戏内容

- **主城经营**：15 种建筑、等距地图自由摆放和移动、居民分配与健康心情、离线收益（最长 12 小时，可用科技延长）
- **塔防战斗**：10 个关卡、3 张地图、6 种敌人、6 种防御设施、星级评价
- **英雄**：6 名原创英雄，招募、训练、升星、技能、装备打造，战斗中拦截敌人并释放技能
- **科技与军事**：4 棵科技树共 20 项科技；步兵、弓箭手、骑兵训练与升级，伤兵恢复，战斗中部署士兵
- **世界地图**：4 个区域随战役解锁，资源点采集、野怪/叛军营地、精英、首领、特殊区域探索，行军与战报
- **任务**：30 个主线、10 个支线、20 个成就、每日任务
- **手机体验**：高分屏清晰渲染、省电模式、原创音效与音乐、震动反馈、自动存档与备份、离线可玩

所有美术与声音均由 `tools/` 中的脚本程序化原创生成，不含任何外部素材。

## 技术

Phaser 3.90 + TypeScript 5.9 + Vite 8；Capacitor 9 打包 Android；vite-plugin-pwa（Workbox）离线缓存；
游戏逻辑为纯 TypeScript（不依赖 Phaser），用 Vitest 测试，Playwright 做手机参数的端到端测试。

```bash
npm install
npm run dev        # 开发
npm test           # 单元测试
npm run test:e2e   # 端到端测试
npm run build      # 生产构建 → dist/
```

## 目录

| 路径 | 内容 |
|---|---|
| `src/game/` | 游戏逻辑（managers、systems、battle、heroes、military、tech、world、quests）与 Phaser 场景 |
| `src/ui/` | DOM 界面（HUD、各功能面板、样式） |
| `src/data/` | 全部数值配置（JSON） |
| `src/platform/`、`src/storage/` | 平台适配（Web / Android）、存档存储与版本迁移 |
| `public/assets/` | 美术与声音素材 |
| `tools/` | 素材与数据生成脚本（Python） |
| `tests/` | 单元测试与端到端测试 |
| `android/` | Capacitor Android 工程 |

## 文档

`INSTALL.md` 安装与部署 · `ARCHITECTURE.md` 架构 · `GAME_DESIGN.md` 设计与数值 · `TASKS.md` 阶段与验收 ·
`ASSET_MANIFEST.md` 素材清单 · `TEST_REPORT.md` 测试报告 · `CHANGELOG.md` 更新日志 · `docs/SPEC.md` 原始需求
