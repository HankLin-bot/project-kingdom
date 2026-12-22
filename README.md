# 王国物语 · Project Kingdom

单机中世纪王国经营 + 塔防 + RPG。Phaser 3 + TypeScript + Vite，Capacitor 打包 Android，网页版为 PWA。
不需要账号、服务器、网络；所有进度保存在手机本地。

当前进度：**Phase 6 已通过**（详见 `TASKS.md`、`TEST_REPORT.md`）。

## 环境要求

| 工具 | 版本 |
|---|---|
| Node.js | 24 或以上（Capacitor 9 要求） |
| JDK | 21（仅构建 APK 时需要） |
| Android Studio / Android SDK | 最新稳定版，SDK 37（仅构建 APK 时需要） |

## 浏览器运行

```bash
npm install
npm run dev          # 开发模式，终端会显示局域网地址，手机连同一 Wi-Fi 即可打开
npm run build        # 生产构建 → dist/
npm run preview      # 本地预览生产构建（含 Service Worker / 离线）
```

电脑浏览器里按 F12 → 切到手机模式（如 Pixel 7）体验竖屏效果。滚轮缩放、鼠标拖动地图。

## 在手机上玩网页版 / 安装 PWA

PWA 需要 HTTPS。把 `dist/` 目录上传到任意静态托管（GitHub Pages、Netlify、Cloudflare Pages 均免费），
用手机 Chrome 打开地址 → 菜单 →「添加到主屏幕」。首次打开后即可离线游玩。

## 构建 Android APK

### 方式 A：GitHub Actions（推荐，不用装 Android Studio）
1. 把整个项目推到你自己的 GitHub 仓库（`main` 分支）。
2. 打开仓库的 **Actions** 页 → “Build Android APK” 会自动运行（约 5–8 分钟）。
3. 运行结束后在页面底部 **Artifacts** 下载 `project-kingdom-debug-apk`，解压得到 `app-debug.apk`。
4. 传到手机安装（需要在系统设置里允许“安装未知来源应用”）。

### 方式 B：本机 Android Studio
```bash
npm install
npm run android:sync     # 构建网页资源并复制进 android/
npm run android:open     # 用 Android Studio 打开；菜单 Build → Build APK(s)
# 或命令行（已配置 ANDROID_HOME）：
npm run android:apk      # 输出 android/app/build/outputs/apk/debug/app-debug.apk
```

## 测试

```bash
npm test                 # 单元测试（坐标转换、存档、迁移、损坏恢复）
npx playwright install chromium
npm run test:e2e         # 手机视口端到端：启动 → 操作 → 刷新恢复 → 断网启动
```

## 存档

- Web：IndexedDB；Android：SQLite。两端存档格式相同（带校验和的 JSON 信封）。
- 每次写入前保留上一份可用存档作为备份，主档损坏会自动回退。
- 导入 / 导出：Phase 1 起在设置界面提供，可在手机与网页间迁移进度。

## 文档

`ARCHITECTURE.md` 架构 · `GAME_DESIGN.md` 设计 · `TASKS.md` 阶段与验收 · `ASSET_MANIFEST.md` 美术规范 · `TEST_REPORT.md` 测试 · `CHANGELOG.md`
