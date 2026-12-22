# 美术资源规范与清单

## 1. 风格规范
- 2.5D 卡通等距，2:1 投影，光源固定在 **左上方**，阴影投向右下，阴影色 `#000` 30% 透明椭圆。
- 描边：深色描边 3px（按 1x 计），颜色为填充色加深 45%，不用纯黑。
- 调色板（主色）：草地 `#7FBF4D / #5F9A37`、石墙 `#9EA3AF`、木头 `#9A6B3C`、屋顶红 `#C2433A`、屋顶蓝 `#3E6FB0`、金色点缀 `#E8C66A`、夜晚/UI 底 `#1D2A1A`。
- 每种建筑每级外观至少 3 档（1–3 级、4–7 级、8 级以上）。
- 状态：正常、建造（脚手架叠加层）、升级（脚手架 + 进度条）、生产（烟/粒子动画）、锁定（灰度 + 锁图标）。前两者为通用叠加层，不必每栋单独画。
- 尺寸：1×1 建筑画布 128×128，2×2 为 256×224，3×3 为 384×320；锚点在菱形最底部顶点（落地点）。
- 角色/敌人：64×64 帧，4 方向（右下、左下、右上、左上；后两者可镜像），走 6 帧、攻击 4 帧、死亡 4 帧。
- 导出：2x 源图 → WebP（质量 85）图集，透明背景，无水印。
- UI：木框 + 羊皮纸面板，按钮最小 44×44 CSS px，九宫格切图。

## 2. 素材来源方案
本开发环境不能调用 AI 生图，也不能访问外部素材站。采用：
1. **程序化矢量绘制（默认）**：用 Python + cairo 按上述规范脚本化绘制所有建筑、地块、图标，风格天然统一、无版权问题，可随时批量重绘。
2. 你若有 AI 生图工具或购买的素材包，可按下表文件名放进 `public/assets/` 直接替换，代码中的 key 不变。
不使用任何现有游戏的提取素材。

## 3. 清单（状态：⬜ 未做 / 🟨 临时 / ✅ 正式）

| key | 类别 | 尺寸 | 状态 |
|---|---|---|---|
| tile_grass / tile_grass2 / tile_highlight | 地块 | 128×64 | 🟨 运行时生成 |
| icon-192 / icon-512 / icon-512-maskable | 应用图标 | | ✅ |
| castle, town_hall, lumber_mill, farm, quarry, iron_mine, warehouse, house, barracks, blacksmith, academy, hero_hall, infirmary, arrow_tower, wall（各 _t1/_t2/_t3） | 建筑 ×45 | 1.5x 渲染 | ✅ tools/buildings.py |
| scaffold_1–3, foundation_1–3 | 建造状态 | | ✅ |
| grass_1–3, water, sand, road, hl_ok/hl_bad/hl_sel | 地块 | 192×96 | ✅ |
| tree_1, tree_2, pine_1, rock_1, bush_1, flowers_1 | 装饰 | | ✅ |
| res_* / nav_* / ui_* | 图标 ×14 | 128 | ✅ tools/ui_icons.py |
| resident_* (6 职业) | 居民 | 64×64 | ⬜ Phase 3 |
| enemy_footman, enemy_runner, enemy_brute, enemy_archer, enemy_elite, boss_* | 敌人 ×6 | 64/128 | ⬜ Phase 4 |
| tower_arrow, tower_ballista, tower_cannon, tower_mage, barricade | 防御 ×5 | 128×160 | ⬜ Phase 4 |
| hero_* ×6（战斗帧，英雄大厅放大展示） | 英雄 | 行走 4 帧 × 正/背 + 攻击帧 | ✅ tools/battle_art.py |
| eq_* ×9 | 装备图标 | 96 | ✅ tools/ui_icons.py |
| audio/* ×22（20 音效 + 2 首音乐，OGG） | 声音 | 22kHz 单声道 | ✅ tools/gen_audio.py |
| world/* ×13（世界地图据点图标） | 世界地图 | 128 | ✅ tools/world_art.py |
| soldiers/* ×3（步兵、弓箭手、骑兵） | 士兵 | 行走 4 帧 × 正/背 + 攻击帧 | ✅ tools/battle_art.py |
| icon_res_* ×6、UI 九宫格、按钮、进度条 | UI | | ⬜ Phase 1 |
| 音效 / BGM | 音频 | OGG+MP3 | ⬜ Phase 8 |
