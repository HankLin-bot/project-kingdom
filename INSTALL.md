# 安装与部署说明

《王国物语》是单机游戏：不需要账号、服务器或网络，所有进度保存在设备本地。

| 方式 | 适合 | 地址 |
|---|---|---|
| Android APK | 安卓手机长期游玩（推荐） | https://github.com/HankLin-bot/project-kingdom/releases/download/apk/project-kingdom.apk |
| 网页版 / PWA | 任何手机浏览器，可添加到桌面 | https://hanklin-bot.github.io/project-kingdom/ |
| 版本发布包 | APK、网页版压缩包、美术素材压缩包 | https://github.com/HankLin-bot/project-kingdom/releases |

---

## 1. 在安卓手机上安装 APK

1. 用手机浏览器打开上面的 APK 地址，下载 `project-kingdom.apk`。
2. 点开下载的文件。第一次会提示“禁止安装未知来源应用”，按提示允许当前浏览器（或文件管理器）安装应用。
3. 安装完成后桌面出现“王国物语”。

**以后更新**：直接下载新的 APK 覆盖安装即可，进度保留。所有正式版都使用同一个签名，覆盖安装不会丢存档。

### ⚠ 从测试版（0.9.1 及更早）换到正式版：只需做一次

测试版的签名和正式版不同，安卓不允许直接覆盖，需要先卸载。**卸载会清空游戏数据，请先导出存档：**

1. 打开旧版游戏 → 右上角 **设置** → **导出存档** → 在分享面板里选“保存到文件”（或发给自己的微信 / 网盘）。
2. 卸载旧版“王国物语”。
3. 安装新的 APK。
4. 打开游戏 → 开始画面或设置里 **导入存档** → 选择刚才保存的文件。

签名证书指纹（SHA-256，可在 GitHub Actions 日志“签名证书指纹”一步核对）：
`C4:C3:C3:89:EE:E4:B1:9A:6F:79:ED:5D:AE:C9:91:42:B3:E9:D4:25:61:92:02:1A:E1:FE:02:1F:8C:82:A6:7F`

系统要求：Android 8.0 及以上。

---

## 2. 网页版与 PWA（添加到手机桌面）

### 开启 GitHub Pages（本仓库已开启；自己 fork 的仓库需做一次）
1. 电脑或手机浏览器打开 https://github.com/HankLin-bot/project-kingdom/settings/pages
2. **Build and deployment → Source** 选择 **GitHub Actions**（下面出现的 Jekyll / Static HTML 卡片不用管，本项目的构建流程会自己部署）。
3. 到 **Actions** 页面重新运行最近一次 “Build Android APK”（或推送任意新提交）。完成后网页版发布在
   https://hanklin-bot.github.io/project-kingdom/

### 在手机上玩
1. 手机 Chrome 打开网页版地址，等待加载完成。
2. 菜单（右上角 ⋮）→ **添加到主屏幕** / **安装应用**。
3. 之后从桌面图标打开，全屏运行。**第一次打开后即可离线游玩**（所有图片、音效、音乐都已缓存）。

网页版和 APK 的存档是分开的（分别在浏览器和应用里）。需要转移时用“导出存档 / 导入存档”，格式两端通用。

### 放到其他网站
在版本发布页下载 `project-kingdom-web-版本号.zip`，解压后上传到任意 HTTPS 静态托管（Netlify、Cloudflare Pages、自己的服务器）。
网页使用相对路径，可以放在任意子目录。PWA 和离线功能要求 HTTPS（本机 `localhost` 除外）。

---

## 3. 存档

| | Android APK | 网页版 |
|---|---|---|
| 位置 | 应用内 SQLite 数据库 | 浏览器 IndexedDB |
| 自动保存 | 每 30 秒、重要操作后、切到后台时 | 同左 |
| 损坏保护 | 每次写入前保留上一份可用存档，主档损坏自动回退 | 同左 |
| 自动备份 | 每 6 小时一份，保留最近 3 份（设置 → 自动备份 → 恢复） | 同左 |
| 导出 / 导入 | 设置 → 导出存档（系统分享面板）/ 导入存档（选文件） | 下载 JSON 文件 / 选文件 |

- 卸载 APK、清除应用数据或清除浏览器网站数据会删除存档，操作前请先导出。
- 导入的存档会先校验，校验失败不会覆盖当前进度。旧版本游戏的存档可以导入新版本（自动升级格式）。

---

## 4. 从源代码构建

### 环境
| 工具 | 版本 |
|---|---|
| Node.js | 24 或以上 |
| JDK | 21（构建 APK 时） |
| Android SDK | SDK 37（构建 APK 时；GitHub Actions 已自带） |

### 网页版
```bash
npm install
npm run dev        # 开发模式（终端显示局域网地址，手机连同一 Wi-Fi 可打开）
npm run build      # 生产构建 → dist/
npm run preview    # 预览生产构建（含离线缓存）
```

### APK
**方式 A：GitHub Actions（不用装 Android Studio）**
推送到 `main` 分支后自动构建签名正式版，约 5–8 分钟，结果发布到固定下载地址（见第 1 节）。
推送 `v*` 标签（如 `git tag v1.0.1 && git push origin v1.0.1`）会额外创建版本发布，附带 APK、网页版和美术素材压缩包。

**方式 B：本机**
```bash
npm install
npm run build && npx cap sync android
cd android && ./gradlew assembleRelease
# 输出 android/app/build/outputs/apk/release/app-release.apk
```

### 测试
```bash
npm test                                   # 单元测试（Vitest）
npx playwright install chromium
npm run test:e2e                           # 端到端（Pixel 7 手机参数）
PK_SOAK=1 PK_SOAK_MIN=30 npm run test:e2e -- soak   # 浸泡测试：连续游玩 30 分钟
PK_PERF=1 npm run test:e2e -- perf         # 性能探针：每帧耗时
```

---

## 5. 签名密钥

仓库中的 `android/keystore/project-kingdom.jks` 是本游戏的固定签名密钥（密码见 `android/app/build.gradle`）。
放在仓库里是为了不需要配置就能在 GitHub Actions 上构建出签名一致、可以覆盖安装的 APK。

因为仓库是公开的，理论上别人也能用这把密钥签名 APK。对只给自己玩的单机游戏影响很小——只要只从本仓库的地址下载安装即可。
如果想换成只有自己知道的私有密钥：

1. 本机生成：`keytool -genkeypair -keystore my.jks -alias kingdom -keyalg RSA -keysize 2048 -validity 36500`
2. 仓库 **Settings → Secrets and variables → Actions** 添加：
   `PK_KEYSTORE_B64`（`base64 -w0 my.jks` 的输出）、`PK_KEYSTORE_PASSWORD`、`PK_KEY_ALIAS`、`PK_KEY_PASSWORD`
3. 之后的构建自动使用私有密钥。**更换密钥后需要再按第 1 节“只需做一次”的步骤卸载重装一次。**

---

## 6. 常见问题

- **安装时提示“与已安装的应用冲突”**：签名不同，按第 1 节先导出存档、卸载、再安装。
- **网页版添加到桌面后打不开 / 白屏**：确认是 HTTPS 地址；在浏览器里打开一次等加载完成再添加。
- **手机发热或卡顿**：设置 → 打开“省电模式”（1 倍分辨率、30 帧），重启游戏生效。
- **想要 120 帧**：设置 → 打开“高刷新率”，重启生效（更耗电）。
- **没有声音**：检查设置中的音效 / 音乐开关和手机媒体音量；网页版需要先点一下屏幕才能播放声音（浏览器限制）。
