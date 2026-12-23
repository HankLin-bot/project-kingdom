# 技术架构

## 1. 版本锁定（2026-12-21 核对 npm 官方源）

| 模块 | 版本 | 说明 |
|---|---|---|
| Phaser | 3.90.0 | 需求指定 Phaser 3；3.x 最新稳定版。Phaser 4.3 已发布，但 API 有破坏性变更，本项目不升级 |
| TypeScript | 5.9.3 | 5.x 最新。TS 7（Go 原生编译器）暂不使用，避免工具链兼容问题 |
| Vite | 8.4.4 | |
| vite-plugin-pwa | 2.0.0 | 支持 Vite 8，Workbox 7 |
| Capacitor core/cli/android | 9.2.0 | 要求 Node ≥ 24；Android compileSdk/targetSdk 37，minSdk 26（Android 8.0+） |
| @capacitor/app | 9.0.2 | 前后台、返回键 |
| @capacitor/haptics | 9.0.0 | 原生震动（WebView 不支持 navigator.vibrate） |
| @capacitor/filesystem、@capacitor/share | 9.0.0 / 9.0.2 | Android 导出存档（系统分享面板） |
| @capacitor-community/sqlite | 9.0.0 | Android 存档 |
| idb | 8.0.4 | IndexedDB 封装 |
| Vitest | 5.1.2 | 单元 / 集成测试 |
| Playwright | 1.66.1 | 端到端测试（Pixel 7 视口） |

`package.json` 全部使用精确版本，`package-lock.json` 已提交。

## 2. 单仓库双平台

```
src/ (TypeScript + Phaser，唯一一套游戏逻辑)
  └─ vite build → dist/
       ├─ Web：dist + Service Worker(Workbox precache) + manifest → 任意 HTTPS 静态托管
       └─ Android：cap sync 复制 dist → android/app/src/main/assets/public → APK
                   WebView 通过 https://localhost 加载本地文件，不需要网络
```

平台差异只存在于 `src/platform/`：

| 接口 | WebAdapter | AndroidAdapter |
|---|---|---|
| createStorage | IndexedDB（失败→内存，提示不保存） | SQLite（失败→WebView IndexedDB） |
| onPause/onResume | visibilitychange / pagehide | Capacitor App.appStateChange |
| 返回键 | — | 转成 `pk:back` 窗口事件交给场景 |
| Service Worker | 生产构建注册 | 不注册（资源已在 APK 内） |
| exportFile | Blob 下载 | Filesystem 写入缓存目录 + Share 分享面板 |
| vibrate | navigator.vibrate | @capacitor/haptics |

`detectPlatform()` 用动态 import，Web 包不会执行 SQLite 插件代码。

### PWA 更新与回滚
- `registerType: 'prompt'`：新版本 SW 在后台下载 **全部** 预缓存资源成功后才进入 waiting，游戏内提示“有新版本”。
- 任何资源下载失败 → 新 SW 安装失败 → 旧 SW 与旧缓存继续服务，即自动回滚到可用版本。
- 存档在 IndexedDB 中，与资源缓存分离，更新不会影响进度。

## 3. 分层

```
Scenes (Phaser 渲染 + 输入)        ← 只读 state，调用 Manager 方法
  ↓
Managers / Systems (纯 TS 逻辑)     ← 唯一可以修改 GameState 的地方，修改后 emit 事件
  ↓
GameState (纯数据，可 JSON 序列化)
  ↓
SaveManager → StorageAdapter (IndexedDB / SQLite / Memory)
```

- 逻辑层不 import Phaser，因此能在 Node 中用 Vitest 测试，并保证 Web/Android 数值一致。
- 模块间通信走 `EventBus`（`resource.changed`、`building.upgraded`、`battle.completed`、`quest.completed`…），任务系统监听事件自动推进。
- 资源一律经 `ResourceManager` 修改（Phase 3）。
- 时间统一用 `Date.now()` 毫秒时间戳；离线收益 = min(离线时长, 上限 12h) × 产量，并受仓库容量限制；若系统时间倒退则不发放离线收益（Phase 3）。

## 4. 等距坐标方案

- Tile 128 × 64，2:1 菱形。格子 (col,row)，原点为格子 (0,0) 的顶部顶点。
- 格 → 世界：`x = ox + (col − row)·64`，`y = oy + (col + row)·32`
- 世界 → 格：`col = (dy/32 + dx/64)/2`，`row = (dy/32 − dx/64)/2`，取 floor
- 屏幕 → 世界：`camera.getWorldPoint(px, py)`（已含缩放和平移），再映射到格子。
- 深度（Y-Sorting）：`depth = 落地点世界y × 10 + x × 0.001`。多格建筑取最前方（col+row 最大）一格的落地点；角色取脚底。地块固定 depth −1。
- 建筑占地：配置 `footprint: [w,h]`，以左上格为锚点；占用表 `occupancy[col][row] = instanceId`，放置/移动时检测越界与重叠（Phase 2）。
- 方向：建筑素材提供默认朝向和镜像（flipX）两种，镜像时 footprint 交换 w/h。
- 实现：`src/game/utils/IsoMath.ts`，单元测试 `tests/unit/IsoMath.test.ts`。

## 5. 数据与存档

静态配置：`src/data/<类别>/*.json`，构建时打包，两端完全相同。建筑配置字段：
`building_id, building_name, category, level, max_level, width, height, footprint, upgrade_cost[], upgrade_duration[], production_type, production_rate[], unlock_condition, sprite_id`（按等级的数组）。

动态状态：`GameState`（`src/game/config/GameState.ts`）
`save_version, created_at, last_save_time, player, resources, buildings, residents, heroes, technologies, military, quests, world_map, battle_progress`

存档信封（Web/Android/导出文件统一）：
```json
{ "format": "project-kingdom-save", "save_version": 1, "saved_at": 1766300000000,
  "checksum": "fnv1a32(JSON(state))", "state": { ... } }
```

写入流程（`SaveManager`）：编码 → 自检解码 → 若当前主档可解码则复制到 `save.main.backup` → 写入新主档。
读取流程：主档解码失败（截断/校验不符）→ 读备份（状态 `recovered`）→ 都失败则 `corrupt`，不覆盖原数据。
版本迁移：`SaveMigration.MIGRATIONS[n]` 把 v(n) 升到 v(n+1)，最后用新档默认值补全缺失字段；拒绝比游戏更新的存档。

## 6. UI 方案
- Phaser 只负责世界渲染（地图、建筑、单位）；文字类界面（HUD、弹窗、菜单）用 DOM + CSS（`src/ui/`）。
  原因：中文在相机缩放下保持清晰；`env(safe-area-inset-*)` 直接适配刘海和手势条；可访问性好。
- DOM 只在事件触发时更新（`resource.changed`、`player.changed`…），不随帧刷新，避免性能损耗。
- 弹窗栈 `DialogStack` 统一处理 Android 返回键与 Esc。
- 主题：木框 + 羊皮纸 + 金色，按钮最小 44×44 px，全部为自定义样式，不使用浏览器默认控件外观。

## 7. Service Worker
自写 `src/sw.ts`（vite-plugin-pwa `injectManifest` 模式）：所有监听器同步注册；预缓存构建产物；导航回落到 index.html；
新版本安装完成后进入 waiting，由游戏内弹窗确认后 `SKIP_WAITING` 接管；安装失败时旧版本继续工作。

## 8. 渲染分辨率与性能（Phase 8）
- 画布按设备像素比渲染（最高 2 倍），Phaser 缩放模式 NONE + `zoom = 1/RES`，窗口变化时手动 resize。
  所有“屏幕像素”数值统一经 `src/game/utils/Resolution.ts` 换算：相机缩放 × RES、手势阈值 × RES、文字纹理分辨率 RES×1.5，
  测试辅助返回的屏幕坐标 ÷ RES（CSS 像素）。全屏固定画面（开始、加载、英雄大厅）用相机放大 RES 倍，继续按 CSS 像素布局。
- 帧率上限：默认 60（120Hz 屏幕省电），“高刷新率”不限，“省电模式”1 倍分辨率 + 30 帧。
- 战斗对象池（敌人、弹道、特效、士兵视图以模拟器状态为准同步回收）；DOM 只在事件触发时更新；后台 `game.loop.sleep()` + 声音暂停。
- 素材总量约 3.5MB（PNG + OGG），未做图集 / WebP 转换：加载与内存都不是瓶颈（浸泡测试 25 轮内存稳定在 20–48MB）。
- 实测每帧 JavaScript 耗时 1.4–3.6ms（`tests/e2e/perf.spec.ts`）。

## 9. 游戏系统（Phase 3–7）
| 模块 | 文件 | 说明 |
|---|---|---|
| 经济 | `systems/EconomySystem.ts`、`managers/{Resource,Population,Building,Time}Manager.ts` | 产量、居民、施工、离线分段推进（在完成/到达时间点切分） |
| 塔防 | `battle/BattleSim.ts`（确定性，STEP 1/30，种子随机） | 敌人、防御塔、英雄、士兵、技能；`AutoPlayer` 平衡测试 |
| 英雄 | `heroes/`、`managers/HeroManager.ts` | 属性公式、招募、训练、升星、技能、装备 |
| 科技 | `tech/`、`managers/TechManager.ts` | 效果统一出口 `tech/effects.ts`，经济/建筑/战斗/军队只读这里 |
| 军事 | `military/`、`managers/MilitaryManager.ts` | 训练、容量、编组、伤兵、战斗力 |
| 世界 | `world/`、`managers/WorldManager.ts` | 区域、据点、行军、野外战斗（种子可复现）、战报 |
| 任务 | `quests/`、`managers/QuestManager.ts` | 订阅事件累计计数器 + 读取状态；主线/支线/每日/成就 |
| 声音 | `audio/AudioManager.ts` | Phaser WebAudio，音效限频，音乐淡入淡出 |

存档版本：v1（Phase 0）→ v7（Phase 7），每次升级都有 `SaveMigration` 迁移与单元测试。

## 10. 构建与发布（Phase 9）
- GitHub Actions：测试 → 构建 → `cap sync` → `assembleRelease`（固定密钥签名，versionCode = 构建序号）→ 发布到固定下载地址；
  网页版部署到 GitHub Pages；推送 `v*` 标签时创建版本发布（APK、网页版、美术素材压缩包）。
- 签名密钥：`android/keystore/project-kingdom.jks`，可用 Secrets 换成私有密钥（见 `INSTALL.md`）。
