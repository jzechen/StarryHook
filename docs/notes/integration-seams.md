# 整合缝笔记(跨 effort 共享)

> ⚠️ **恢复版(2026-12-09)**:原文件于 2026-12-09 误删(仓库外单点),本版由双源重建并
> 迁入仓库版本控制——标 **⟲** 的节 = 票面决议评论/实现报告重建(压缩版,单源以票面决议为准);
> 未标注的节 = 会话内逐字快照恢复(原 1–120 行、280–459 行)。
> 跨实现票共享;若与代码冲突,以代码为准并回写本文件。
> 本文件按 effort 追加成层——新 effort 启动时考虑按 effort 拆分,勿再无限追加。

## 目录(按 effort)

- **world-v2**(spec #33,#34–#44):验证命令 / 渲染与场景 / 位置与碰撞 / 输入 / 数据与持久化 / 水域与鱼池 / 结算接线 / 面板族 / 音效 / 测试与纪律 / 各票回写 #34–#44
- **UI Polish 2**(#46–#49):「UI Polish 2 启动笔记」起
- **Content Expansion**(#53–#56):「Content Expansion 启动笔记」起
- **联机 + 移动壳**(图 #58,spec #69):「联机同步架构决议回写」起——#64 决议 / 移动壳 / #68 定稿 / #70–#78 各票回写 / code-review 修复回写(2026-12-08)/ noUncheckedIndexedAccess 迁移回写 / #79 壳内建连实测回写

## 验证命令

- `pnpm test`(vitest run,现状约 197 测)、`pnpm typecheck`、`pnpm build`(tsc --noEmit + vite build)
- 包管理 pnpm;构建许可配置见 pnpm-workspace.yaml(改依赖才需要动)
- **验证口径(2026-12-08 用户定,已固化 `docs/agents/subagent-workflow.md`)**:变更域定向单测 + 全量 typecheck/build;全量 `pnpm test` 仅验 vitest 配置本身或 CI

## 渲染与场景

- 组合根在 `src/main.ts`:创建 Pixi App、DOM 面板族、pondScene、ticker 主循环(约 200 行起的 ticker 是输入聚合与逐帧推进的枢纽)。
- `src/render/pondScene.ts` 是现状场景:bankTiling 草地 + waterTiling 矩形水 + 逐 tile 泡沫精灵(buildWaveRing)+ 角色 Container(4 帧行走,PLAYER_FOOT_OFFSET=7,anchor 底部)+ 鱼漂/咬钩「!」。
- 约束:ADR-0001(只用 PixiJS,不引框架)、ADR-0002(480×270 固定逻辑分辨率,整数倍信箱缩放;`src/render/viewport.ts` 管缩放,`textures.ts` TILE=16)。
- 世界渲染策略(spec §1.2):整屏草地底与矩形水面继续 TilingSprite,异形岸边/装饰逐 tile Sprite + 视口列剔除;水面动画 `water-flow.png` 13 帧(WATER_FRAME_COUNT),岸线泡沫 `shoreline-waves.png` 8 帧 × 4 边(WAVE_FRAME_COUNT / WaveEdge 类型),泡沫逐 tile 相位在渲染层按水 cell 邻接现算(不入地图数据)。
- 素材:`public/sprites/oga-src/` 有 Zabin CURVE 拐角件(未启用,斜岸需要时可用);Kenney Tiny Town/Farm 需要按 #26 调研的 tile 编号表(tile_N = packed (N÷12, N%12),行优先)切片入库。

## 位置与碰撞(票 #34 的最大迁移)

- 现状:`coreLoop.ts` px/py 为归一化坐标(0.03–0.97 / 0.06–0.95),`movePlayer`(约 :321)做池塘 AABB 推出 + 视口钳制;速度 `TUNE.move.speed = 0.5`(屏高/秒 ≈ 135px/s)→ 票 #34 改 70 px/s。
- 迁移建议:守住「核心循环只允许参数来源参数化级扩展」(图 #25 Notes)——把边界/碰撞做成注入参数(数据来自解析器,核心不 import 地图/渲染);渲染层读位置换算像素。存档口径必须是 (mapId, x, y, 朝向)(票 #35),由实现者定内部表示,但核心不感知存档。
- 现有池塘 AABB 推出逻辑是「矩形水域不可入」的先例;世界版碰撞 = 水 layer tile + 大件 collision tile(解析器产出查询函数,注入核心)。

## 输入

- `src/main.ts` 约 :176–212:keys Set + mouseHold;`holding = mouseHold || Space`;WASD/Arrow 聚合 dx/dy 且 x 分量按宽高比折算——**该折算是屏内归一的产物,世界像素坐标下应改为纯斜向归一**(实现票需复核)。
- 票 #36:动作键并入 KeyE(holding 三等效);垂钓中锁移动 = `coreLoop.ts:228` 现允许 charging/waiting 移动,收紧为仅 idle 可动。

## 数据与持久化

- `src/core/kvSnapshot.ts`:readKvSnapshot(try 读 → JSON.parse → 校验,损坏返回 null)/ writeKvSnapshot(静默吞写败)。先例:collection.ts、progression.ts 各自 restore/persist。localStorage 适配器在 main.ts:37。
- 票 #35 新键:玩家位置;票 #40:背包/储物箱;票 #41:宝箱已开态。

## 水域与鱼池

- `src/core/waterAreas.ts`:WATER_AREAS 纯数据(pond/river/lake,baseWeights + signatureFish);DEFAULT_AREA=pond;`setWater` 仅 idle 接受(coreLoop.ts:127)。
- `src/core/fishPool.ts` computePoolWeights:base × season × daylight × weather × chargeMul × richMul 连乘,硬门前置归零。票 #38 微差乘子插在 base 段(spotMul,与浓饵同形,缺省=逐位一致)。票 #39 品质 roll 用**独立派生种子的 Rng**(先例:sessionWeather——coreLoop 构造器独立种子抽样,主序列一个 draw 不动)。

## 结算接线(票 #39)

- main.ts 捕获沿(caught 相位边沿):`collection.recordCatch`(约 :218)→ `progression.recordCatch`(约 :231)→ `wallet.earn(fish.score)`(约 :248)。渔获入包 = 把 wallet.earn 改向背包 store;核心 `settle(true)` 只管 score/best,不动。
- wallet.ts 公开 API:earn/spend/buyBait/equip/equippedBait;progression.ts:recordCatch(返回升级增量)。

## 面板族(票 #36/#39/#40)

- `src/ui/panelExclusion.ts`:注册制互斥(构造时 register,打开时 notifyOpened 收其余)。
- 入口策略纯函数族:modePanelPolicy / shopPanelPolicy / waterSwitchPolicy(均「仅 idle 可开」);面板禁用与自动收起都以此为准。
- `src/ui/shopPanel.ts`:行组(名称+详情+按钮)、购买回调组合根注入、行内反馈(ShopBuyOutcome:ok/insufficient/meaningless)、refresh 签名守卫(变化才写 DOM)。票 #39 渔获区块沿此风格;closeBtn id=shop-close。
- 顶栏 `src/ui/hud.ts`:得分/纪录双轨、金币、饵徽章(垂钓中常驻)、环境徽章、重开/静音按钮(有 aria-label 与焦点管理先例)。

## 音效(票 #44)

- `src/ui/sfxMapping.ts`:SfxEvent → SfxId(`public/sfx/<id>.ogg`),null = 未配空操作;注释已预留大满贯/倒计时扩展位。播放器 `src/ui/sfx.ts` + muteStore(顶栏按钮切换,有焦点 blur 处理)。

## 测试与纪律

- 新逻辑纯函数 + vitest 测试先行;「有意规格变更」的用例改动必须在票面列明改向(不是回归):移速 135→70(票 #34)、垂钓锁移动(票 #36)、捕获金币→入包(票 #39)、入口退役(票 #36)。
- 固定种子测试两条保护先例:独立派生种子(天气/品质)、缺省逐位一致(浓饵/微差)。
- commit 署名 `Co-Authored-By: Claude Code <noreply@anthropic.com>`;user.email 已是 jzechen noreply。
- 流水线:实现者 → merger(并入 world-v2)→ 关票时逐条勾验收。

## #34 实施结果回写(2026-11-27,impl/34-walkable-village,4 commits)

- **位置模型已迁**:coreLoop px/py/castX/castY = 世界像素(脚部点);速度 `TUNE.move.speed = 70`(px/s);`TUNE.pond` 已删(水域矩形单源 = 地图 `waterRectPx`)。
- **碰撞注入缝**:`core.setWorldCollision(source)`;来源接口 `WorldCollisionSource { widthPx, heightPx, blockedBox(cx,cy,halfW,halfH) }`(结构化匹配);地图侧生产者 = `src/world/worldMap.ts` 的 `worldCollisionSource(map)`(blocked 网格 = 水 cell + tileset `collision` 属性 tile)。移动 = 边界钳制 + X/Y 轴分离 try/cancel(被挡轴整步取消,可沿墙滑行,步长 ≤70/60px)。脚部盒常量 `PLAYER_HALF_W=5 / PLAYER_HALF_H=3` 在 coreLoop.ts。
- **地图数据**:`src/world/village.json`(Tiled 兼容,60×26,ground/water/deco 三层 + objects:spawn + 2 个 type=spot 钓位,spot 带属性 `area:'pond'`)+ `src/world/village.ts`(bundle 入口 `village`)+ `src/world/worldMap.ts`(`parseWorldMap` 纯函数、`isBlockedCell`/`blockedBox`、`BASE_GROUND_GID=1` 约定、`waterRectPx`)。TS 侧已开 `resolveJsonModule`。
- **渲染**:`src/render/worldScene.ts`(pondScene 已删,素材管线保留);相机纯函数 `src/render/camera.ts` `computeCamera`(取整→钳制);草地基底 = Kenney 平草 `townTiles[0]` 整片 TilingSprite + ground 非基底 cell 逐 tile;水面 = waterRect 整片 TilingSprite;泡沫按水 cell 邻接贴边、相位 = 绕水域质心角度序;deco 逐 tile 精灵 visible 剔除;小游戏面板挂屏空间 `ui` 容器。`SceneTextures` 增 `townTiles[132]`(Kenney `public/sprites/tiny-town.png`,gid−firstGid = 下标)。
- **输入**:main.ts 斜向归一(`dx/len`),宽高比折算已废;UpdateInput 契约 = 「已归一化方向分量」。
- **给 #35**:出口/warp 直接加进 village.json objects(解析器已透传 objects/properties);玩家位置快照口径 = (mapId, x, y, 朝向) 可直接落 core.px/py + 渲染侧 facing(或按票把 facing 挪核心,注意「核心不感知存档」);「位置→水域」本票未动(core.area 仍恒为默认 pond,worldScene 首帧 tint 也按 DEFAULT_AREA)。
- **给 #36**:钓位物件已带 name/area;动作键/交互半径无任何前置代码;浮签注意画布内绘制要走世界坐标 − 相机(参考 worldScene 的 world/ui 双容器分层)。
- **无头自查技巧**:headless Chrome `--headless=new --enable-unsafe-swiftshader --timeout=8500 --screenshot` 对 vite dev 截图可行但时机竞态(多试几次/看文件大小);`--virtual-time-budget` 会让 `Assets.load` 的 Image onload 永不触发,别用。

## #39 实施结果回写(2026-11-27,impl/39-catch-quality-sell,1 commit,739cbac)

- **品质缝已落**:coreLoop 构造器 `qualityRng = sessionQualityRng(rng.seed)`(core/quality.ts,主种子 + 盐 0x2b7e5a11 派生,与天气同构);`settle(true)` 沿 `caughtQuality = rollQuality(qualityRng, power)`;公开态 `core.caughtQuality`(非空,捕获沿消费,cast/收竿/endRound/resetSession 随 fish 复位 'normal')。概率表 `TUNE.quality`(轻抛银 12%/金 3%,蓄满银 30%/金 10%);卖价 = 分值 × 倍率(sellMul 银 1.5/金 2,四舍五入)。
- **背包缝已落**:core/backpack.ts `BackpackStore`(纯内存:addFish/count/entries/take;构造传 fishIds,目录外忽略;堆叠键 `${fishId}|${quality}` 内部私有)。**kv 持久化未做**(票面归 #40):restore/persist 沿 wallet/collection 样式,快照形态建议直接用 `entries()`(fishId×quality×count),校验 = 目录内 id × 三品质 × 非负整数。
- **接线已改向**:main.ts 捕获沿 = `backpack.addFish(fishId, core.caughtQuality)`,wallet.earn 已摘(金币唯一来源 = 卖鱼 + 宝箱)。卖鱼回调 = `sellFishOutcome(backpack, wallet)`(economyWiring,取出 + earn 一体,空取 'empty')。
- **商店「渔获」区块**:index.html `#shop-catch`(余额下方,`#shop-catch-list` + `#shop-catch-empty` 占位);ShopPanel 构造签名在 equipBait 与 exclusion 之间插了 `backpack, onSellFish` 两参;堆叠行动态重建(自持 catchSignature,与面板既有 renderSignature 并行)。
- **票面勘误**:「结算文本(roundSettlementText)注品质」按代码实际落为捕获结算文本——HUD caught 相位 hint 抽成 `catchSettlementText`(ui/roundSettlementText.ts 内,普通不注星、银/金星缀鱼名后);roundSettlementText(限时局归零文案)未动——品质是单次捕获属性,限时局归零文案无品质可注。
- **给 #40**:背包 kv 键建议 `starryhook:backpack`;收藏品区是背包的第二个分区(渔获条目带品质、收藏品无);储物箱转移面板可复用 entries()/addFish/take 语义(转移 = 对方 addFish + 己方 take)。
- **给 #41**:宝箱金币直接 `wallet.earn`(既有路径),鱼饵走 wallet.buyBait 同构的库存直加,收藏品入包需等 #40 的收藏品分区。

## #37 实施结果回写(2026-11-27,impl/37-narrative-objects,1 commit,基于 ea68808)

- **kind 扩展已落**:`interactions.ts` 的 `InteractionKind` 增 `sign`(路牌)/`note`(井石台);`ACTION_LABELS` 两者皆「查看」;新导出 `isNarrativeKind`。物件契约:叙事物**必须带非空 string `text` 属性**(彩蛋文案),缺/空/非串在解析期抛错;`radius` 覆盖对叙事物同样生效(村舍图全用默认 1.5 tile)。
- **接线**:`stallPressAction` 增 `read-narrative` 意图(面板开着仍只关面板);main.ts 按下边沿 → `toasts.showNarrative(text)`,**仅 idle 响应**(小游戏连按 E 是玩法操作;与摊位「仅 idle 可开」同口径)。`ToastLayer.showNarrative` = 既有胶囊样式 + 2500ms(spec §2.5 约 2.5s;常规轻提示仍 2s)。
- **村舍图已落两件**:东路牌(tile 83 路标 → gid 84,已在 tileset 标 collision)立 #35 东出口 warp (912,208) 旁 (55,14),物件点 (888,232),文案「东 · 河谷」;井交互点(note)锚既有井水台 tile (14,9) 中心 (232,152),文案「井水清凉见底,映着天上的云。」。worldMap.test/interactions.test 已钉位置与文案。
- **补位全落(2026-11-27,3b90387,#35 并图后)**:河谷西路牌 (4,14)「西 · 村舍池塘」、河谷东路牌 (54,12)「东 · 湖畔」、湖畔西路牌 (4,14)「西 · 河谷」(四块路牌至此齐全;河/湖 tileset 均已标 tile 83 collision);湖畔石台 = stone slab **tile_0096–0098 三连闭合台面**(注意:tile_0099 是梁件左缘,不是台面右缘)铺 (52-54,21),note 物件锚 (856,344),文案「石台的字迹已模糊:『湖心静时,鱼会自己游上来看你。』」。落点不变量(测试已钉,interactions.test.ts「三图叙事物」):每块路牌距对应 warp 中心 ≤4 tile 且**物件点不压 warp 触发区**;与同图钓位触发半径互不重叠(≥48px);叙事物半径内必有可行走格。物件 JSON 契约不变:

  ```json
  { "point": true, "name": "河谷西路牌", "type": "sign", "x": <物件点px>, "y": <物件点px>,
    "properties": [{ "name": "text", "type": "string", "value": "西 · 村舍池塘" }] }
  ```

  多图后的交互解析 = 每图 `parseInteractionSpots(map.objects, map.tileWidth)`(组合根 `interactionsOf(mapId)` 惰性缓存已接,#35 落地);叙事物随解析自动生效,后续票(#40/#41)加物件条目即插即用。

## #35 实施结果回写(2026-11-27,impl/35-maps-warps-save,2 commits,基线 0d074dd,已并 world-v2@a0a0bae)

- **三图已入库**:src/world/{village,river,lake}.json(各 60×26)+ `maps.ts` 注册表(`WORLD_MAPS`/`isKnownMapId`);组合根不再 import 单图。河谷 = 河流横带(15–17 行贯通)+ 深湾北凸(14 行 18–23 列)+ 南河湾;泥路 12–13 行(北岸主路径);摊位立面(4×2 小屋,collision)9–10 行 29–32 列,物件点 (496,184)。湖畔 = 不规则 blob(14–20 行,23–34 列,57 cell),湖心半岛 = 32 列 15–16 行 carve;泥路 12–13 行 2–26 列。钓位:河谷 浅滩/深湾/柳岸(area=river)、湖畔 北岸/湖心/南岸(area=lake),均带 area 属性(#36 解析即用)。
- **warp 缝已落**:src/world/warps.ts `warpsOf`/`warpAt`;物件契约 = type='warp' 点物件在**触发区中心**,属性 target/tx/ty 必填、w/h 缺省 32(2×2 tile 走廊)。触发区几何:西 x∈[32,64)、东 x∈[896,928),y∈[192,224)(12–13 行);到达点 x=88/872(距对侧触发区 24px,不回传)。拓扑:村舍东→河谷、河谷西→村舍、河谷东→湖畔、湖畔西→河谷;三图连通 BFS 不变量在 maps.test.ts(钓位/摊位/全部触发区可达)。
- **过场已落**:render/sceneTransition.ts 纯状态机(淡出 300ms → 'switch' 一次 → 淡入 300ms → 'arrived');render/worldDirector.ts(新组合根编排层)持有遮罩(Graphics 全屏黑,换图后重新置顶)、换图落位(旧场景 destroy + 新 WorldScene,朝向不动=保持行进方向)、碰撞/交互来源随图注入。**触发门禁 = core.phase === 'idle'**(与 #36 垂钓锁移动天然一致);过场中组合根不喂输入(core 停在 idle)、不写存档。
- **朝向已迁核心**:core/types.ts `Facing`;coreLoop `facing` 公开字段,movePlayer 按**实际位移主轴**推导(阈值 0.1,与原渲染侧推导逐位一致),静止保持;渲染侧只读 core.facing(行走计时仍在渲染层)。过场与存档恢复直接赋 core.facing。
- **存档已落**:core/playerPosition.ts `PlayerPositionStore`(键 `starryhook:player-position`,快照 = mapId/x/y/facing);形态校验在 store,语义校验(mapId 入库 + 落点可行走)在 worldDirector 构造器——坏快照/落水点回村舍出生点。落盘门禁 = **仅 idle ∧ 非过场**,0.25s 节流 + 内容不变不重写;过场 'switch' 时把计时顶到阈值,到达帧(fade-in 完)立即落盘。**当前水域不落库**:`maps.ts deriveWaterArea(mapId, x, y)` 单一推导(签名含 x/y,v1 忽略——#36 钓位级细化只改实现,调用点已传位置)。
- **渲染形态分岔**:worldMap.ts `waterFillsBounds(map)`——村舍矩形水沿用整片 TilingSprite;河谷带状/湖畔 blob 走逐 cell 水精灵(共享流水帧轮换 + 视口剔除,无矩形描边,岸线泡沫不变)。WorldScene 增 `destroy()`(换图销毁重建,共享贴图不销毁)。
- **给 #37**:河谷/湖畔的路牌(note/sign)与湖畔石台**尚未落**(本票物件范围只到钓位/摊位)——按 #37 回写节的 JSON 形状补物件条目即可,建议落点:河谷西路牌 (72,208) 路口、河谷东路牌 (912,312) 一带、湖畔西路牌 (72,208)、石台湖畔远端角落(tile 备选见 #37 节)。
- **给 #38**:深湾/湖心钓位物件已在 river/lake.json,微差乘子直接在两图 spot 物件加 properties(解析器透传,interactions.ts 若需透传倍率字段自行加 kind 分支)。
- **给 #40/#41**:multi-map 下交互点来源 = `main.ts interactionsOf(director.mapId)`(按图惰性缓存);宝箱/储物箱物件落 river/lake.json 时同款透传即可。
- **排查备忘**:headless Chrome `--screenshot` 对 vite dev 的截图时机不可控(约 0.2–0.5s,早于应用启动完成),验状态须用 puppeteer(addInitScript 设 localStorage + waitForFunction);**vite 进程 kill 后子进程可能残留监听端口且文件 watcher 已死(服务旧 transform,症状 = 改动不生效),验状态前先 `lsof -ti:<port>` 确认进程新鲜**。

## #38 实施结果回写(2026-11-27,impl/38-spot-modifiers,5 commits,基线 64a9677)

- **乘子位已落**:`computePoolWeights` 第 6 参 `spotMul?: Readonly<Record<string, number>>`,乘在基底权重上、硬门判定之前的基底段(`base = (basePool[id] ?? 0) * (spotMul?.[id] ?? 1)`)——缺省 ×1 浮点位不动,被硬门挡住的鱼不复活、不在鱼池的鱼不引新;引擎单测(合成鱼独立字面量)覆盖 ×2 定向/硬门交互/缺省逐位一致(不传/undefined/空表/显式 ×1 四形)。
- **解析已落**:spot 物件可选 `spotMul` 属性,Tiled 无映射类型 → **JSON 串承载**(`"value": "{\"qianzhuinian\":2}"`),手写地图也接受直接物件形态;`interactions.ts` 的 `parseSpotMul` 在解析期执行纪律:键必须是鱼目录 id(拼错抛错,不引新鱼种)、值必须 ≥ 1 有限数(只增不减);属性存在即校验(与 area 同款),只挂到 kind=spot。`InteractionSpotDef.spotMul?` 可选字段,缺省无修饰。
- **核心接线已落**:`InteractionTargetView` 增可选 `spotMul`;coreLoop 在 idle 按下时刻捕获(`pendingSpotMul`,垂钓锁移动保证 cast 时钓位不变),cast 传入引擎第 6 参。组合根 `main.ts` 交互来源透传 `nearestTarget.spotMul`。
- **落点数据已落**:river.json「深湾」+ lake.json「湖心」spot 物件各加 spotMul 属性(铅坠鲶/气球河豚 ×2,选水域代表鱼);village 两钓位无修饰;maps.test.ts 钉子覆盖三图钓位的修饰有无。
- **浮签已落**:`interactionPromptText(spot)` = 钓位「名 · 抛竿」(「深湾 · 抛竿」),其余 kind 沿动作短词不加名;main.ts 浮签供给改走该函数(promptBoxSize 按字数推导自动适配,无需改渲染层)。
- **给 #40/#41**:chest/storage 物件如需 per-物件数据表,沿 spotMul 先例 = JSON 串属性 + 解析期纪律校验,`parseSpotMul` 形状可复用。

## #40–#44 各票实施回写 ⟲

> 原文失。单源 = 各票关票决议评论。关键先例索引(自后续票引用反推):#40 背包 kv `starryhook:backpack` + 收藏品分区;#41 宝箱世界表/已开态;#42 皮肤主题(米纸面板令牌沿至 #76 面板);#43 juice;#44 音效 cookie 下载法(`<hex>` 逐字节 hex,见 `public/sfx/README.md`)。

# UI Polish 2 启动笔记(票 #46–#49,父票 #45)⟲

> 原文失。单源 = 票 #46/#47/#48/#49 关票决议。要点:#47 UI 样本 HITL 两轮;#48 全量 reskin(米纸面板令牌族,行内小钮 `.pill.net-soft` 变体沿此);#49 头像色相变体先例(联机外观色板沿用)。

# 复盘沉淀(2026-11-27,UI Polish 2 收官后)⟲

> 原文失。单源 = 票面与 spec #52。

> —— 以下自原文件 280–459 行逐字快照恢复 ——

- cookie 下载法勘误由 #49 落定:`<hex>` 是逐字节 hex 编码(非 md5);已回写 public/sfx/README.md。

---

# Content Expansion 启动笔记(票 #53–#56,spec #52)

> 基线:main @ 1d1afd6(整合分支 content-expansion 自此开出)。CI 已激活:PR 自动跑 typecheck+test+build。纪律见仓库 `docs/agents/subagent-workflow.md`。

## 各票接缝速查

- **#53 鱼种**:fishCatalog + waterAreas 纯数据表 +13 条(habitat 硬门/软倍率走既有引擎,零逻辑改动);图集 gen:fish-atlas 扩「形 × 种」行并按种做色相变体(fishAtlas 行序契约从 shape 键改 species 键——渲染取行处同步);名册 13 条已钉在票 #53 评论区;池塘红线测试扩展(新鱼只加不减)。**已落地(见 #53 回写节):18 种 + 色相变体图集 + 行序契约切鱼种键,740 测(合并后 808)。**
- **#54 BGM**:sfxMapping 加 bgm 通道(与 AmbientLoopPlayer 同族,muteStore 全覆盖);3 轨 = 村舍/河谷/湖畔,OGA CC0 长循环(甄别:时长契合 + 频谱 + 循环无缝度,下载走 #44 修正 cookie 法);切轨挂 worldDirector arrive 沿(sceneBanner 同点),交叉淡入淡出约 1s。**已落地(见 #54 回写节):bgm 通道 + BgmPlayer 双轨 + onSceneEntered 沿,740 测。**
- **#55 订单**:OrderBoard 纯 store(池表 6~8 模板、队列制一单、交付校验、kv 快照)→ 交互意图 stallPressAction 族加 board 分支 → 组合根交付接线(背包扣渔获、酬金 = 分值×数量×1.5 入钱包);公告板 = 河谷摊位旁交互点 + 木框小面板(#42 壳,互斥/锁移动/关闭口径)。
- **#56 钓上宝箱**:渲染层宝箱追踪器消费核心**已暴露**的小游戏状态(条/鱼位置),同步率 = 罩住鱼与宝箱累计时长占比 ≥50%,捕获沿由组合根判定发放(背包 addCollectible/economyWiring 先例);12% 入 TUNE;掉落复用宝箱表;**柳纹木雕从世界宝箱表移出、改钓获专属**(河蚌珍珠等保留)——核心循环零改动。

## #55 实施结果回写(2026-11-27,impl/55-order-board,3 commits 059abf5/dbbb650/0904c37,基线 content-expansion@1d1afd6,零合并冲突)

- **纯 store 已落**:`core/orderBoard.ts`——订单池 `ORDER_TEMPLATES` **8 模板**(鱼种 × 品质门槛 × 数量 2~5,字面量钉住覆盖当前 5 鱼种;普通门槛为主 + 3 条银星门槛,金星门槛机制支持但池表未用);`deliveryPlan(order, counts)` = 交付校验纯函数(**missing = 该鱼种全品质总数不足 / quality = 总数够、达标堆不够**,两原因分列;达标堆 = 品质 ≥ 门槛,金星计入银星门槛;扣包计划 = 低品质在前的贪心,便宜堆先出),`qualifyingCount`(面板持有进度与校验同源),`orderReward` = 分值 × 数量 × 1.5 四舍五入(**品质不溢价**——与 sellPriceFor 分岔,订单按条收);`OrderBoardStore` 队列制同时一单(`complete()` 排除刚交付的模板轮转,排除后空则全池兜底),构造起恒有一单(无档/损坏 → 重出首单,不空转)。kv 键 `starryhook:orders`(快照 = `{ current: OrderDef | null }`,逐字段校验:池表外鱼种/表外门槛/数量越界整单丢弃);轮转走独立派生种子 `sessionOrderRng`(盐 0x0a6d3b77,与品质旁路同构,主序列一个 draw 不动,?seed 可复现)。
- **交付接线**:`ui/economyWiring.ts` `deliverOrderOutcome(board, backpack, wallet)` = 校验 + 扣背包渔获 + wallet.earn + board.complete() **一体无中间态**(计划读数与取货同同步块,与 sellFishOutcome 同款原子假设);`OrderDeliverOutcome` = 'ok' | 'missing' | 'quality'(行内反馈沿 ShopBuyOutcome 风格);拒绝分支在任何写入前返回,状态原样。
- **交互点**:kind 增 `board`(浮签「委托」,票面用词;无附加属性要求);stallPressAction 优先级 = 关面板 > 商店 > 储物箱 > 宝箱 > **公告板** > 叙事物;`open-board` 意图仅 idle 响应(与商店/宝箱同口径)。**河谷公告板落位**:摊位右侧草地 tile (34,11) 木牌 tile(gid 84,与路牌同件「木牌样式」,带 collision 自动阻挡),物件锚 tile 中心 (552,184) 默认半径 24px;与摊位物件点相距 56px(≥48 半径不重叠、≤64「摊位旁」可读,双界都钉在 maps.test);物件点在 collision tile 上、半径内有自出生点可达的可行走格(储物箱/路牌同款口径)。
- **面板**:`ui/orderPanel.ts` + `orderPanelPolicy.ts`(仅 idle,与商店同族);#42/#48 壳同族 **304px**;**订单行两行布局**(名称+交付钮同行、`×n · 酬金 x 金币 · 持有 y/n` 整行落第二行——首版单行详情列折竖排,实机截图自查抓出后改 `order-item` flex-wrap);签名守卫 = 订单三元组 × 达标持有(**垂钓中捕获入包也即时刷新**「持有」进度),交付成功面板内直接显示新单(出新单,队列制);拒绝文案 = 「渔获不足:「鱼名」还差 n 条」/「品质不足:「鱼名」需要银星以上」;关钮/ESC/再按动作键关闭,进 main.ts openPanel 列表(互斥/锁移动/浮签隐藏全自动生效)。
- **实机验证**(headless Chrome + puppeteer-core,vite 5199,种子档走「同源 404 页 evaluate 直写 localStorage → 回主页」防 0.25s 节流竞态):A 链 = 浮签「委托」→ 面板查看(持有 3/2)→ 点交付 → 顶栏 +30 金币 + 面板显示新单 + kv 复核(wallet.coins=30、orders 轮转、背包 3→1);B 链 = 品质不足 → 行内拒绝、钱包/订单 kv 原样;ESC 关闭、关闭钮关闭均验。截图 /tmp/starryhook-55-shots/(A1–A4/B1–B3)。
- **给 #53(鱼种扩容)**:订单池**表驱动**,加新鱼种委托 = 往 `ORDER_TEMPLATES` 加行即插即用(面板/轮转/校验/持久化零改动);池表覆盖断言已**钉字面量 5 鱼种**、6~8 上限同样按本票口径——#53 扩鱼种后池表怎么长(覆盖率、条数上限放宽)由 #53 自行决定,本票测试不会拦;注意快照校验以 `ORDER_TEMPLATES` 池表为源(非鱼目录),旧档订单在池表裁撤后自动降级重抽(无害)。
- **给后续票**:公告板面板 = 第六块互斥面板,新面板入列沿 #48 回写节 + 记得加进 main.ts `openPanel` 列表(漏加 = ESC/互斥/锁移动全失效);酬金不走 sellPriceFor(品质不溢价是票面公式);「出新单」语义 = 交付成功后的自动轮转(面板即时显示),**没有手动换单按钮**(免费重抽会刷单,票面「随即从池随机出下一单」即此意)。

## #54 实施结果回写(2026-11-27,impl/54-bgm,1 commit 3eaa280 + merge content-expansion@0904c37(#55)零冲突,基线 content-expansion@1d1afd6)

- **bgm 通道已落**:`sfxMapping.ts` 增 `bgmForScene(mapId)` 表驱动——**`Record<MapId, SfxId>` 全函数**(与 SCENE_NAMES 同款纪律,加场景不配轨在 typecheck 期暴露,测试钉三行互异 + 素材镜像 BGM_FILES_ON_DISK)。素材 3 轨 `public/sfx/bgm-{village,river,lake}.ogg`(1:26.4 / 1:45.9 / 2:33.6):村舍 = Zane Little Music「Apple Cider」loop 件、河谷 = 同作者「Flowerbed Fields [Loop]」、湖畔 = Tsorthan Grove「Harmony in the Mists」loop 件;**全部取作者自备 loop 版**(整曲按循环点裁切),不自行拼接。
- **甄别实录(给后续素材票)**:判据 = 时长(≥1min 长循环)+ 三等分频谱质心 + **循环接缝(首/中/尾各 1s 窗 RMS;乐曲件首尾差硬标准从 SFX 的 <1dB 放宽为「差小且无静音塌陷/淡入淡出」)**。弃用实测:Holizna「Quiet Village」整包 4 轨尾 RMS -80~-97dB(乐句收尾静音,循环一次静一次)、「Hush Hamlet」loop 件题材最贴村舍但尾部 6s 从 -17.9 塌到 -29.0(首尾差 6dB)——**接缝平直优先于题材贴合**;「Sunset Plains」5:29 最长但头部淡入(-52.9dB)不可循环。取用三件接缝首尾差 0.4/0.7/1.0 dB;质心 3.2k/4.5k/0.46k Hz 三档互不重叠(村舍/河谷同作者同族,湖畔换氛围铺底,统一基底 + 场景身份差)。测量技巧:ffmpeg `aspectralstats=measure=centroid` 的 metadata 键是 `lavfi.aspectralstats.1.centroid`,须经 `ametadata=mode=print:key=...` 才吐帧级值(直接 grep 拿不到);RMS 用 `atrim+astats(measure_overall=RMS_level)`。OGA 检索:`art-search-advanced?field_art_type_tid=12(Music)&field_art_licenses_tid=4(CC0)`;OGA 文件直链不设 403,浏览器 UA + 会话 cookie 一次通过。
- **响度三档**:BGM 归一到 **-14 dB 环境档**(与 ambient-water 同档,换轨不跳档;原件 -0.2/-5.3/-3.1 dB,增益 -13.8/-8.7/-10.9);播放器侧 `BGM_BASE_LEVEL = 0.75`(`src/ui/bgm.ts`)再压一档 → 稳态实际峰值 ≈ -21 dB,层级 = 贴水水声(-18.4)之上、事件音(-5~-13)之下。
- **播放器三通道**:`sfx.ts` 增 `BgmPlayer.setBgm(outgoing, incoming)`(双轨供给);**ambient 单实例逻辑抽成 `setLoopSlot` 槽位共用**(停/换装/校音量/暂停后起播四语义,ambient 行为逐位不变);BGM = 两条独立循环元素(bgmSlot + bgmFadeSlot),槽内 id 变更 pause 旧件建新件(旧件无引用可 GC,无泄漏);供给归空或 level≤0 显式停(不放任 0 音量空转,#44 同规)。
- **切轨挂点已立**:`WorldDirectorDeps.onSceneEntered?(mapId)`——开机入图(快照恢复亦算)与过场 'arrived' 沿各通知**恰好一次**(与场景横幅同点;过场进行中不通知;缺省空操作,既有 director 测试零改动)。组合根接线 = `onSceneEntered → bgm.setTarget(bgmForScene(mapId))`,每帧 director.update 后 `sfx.setBgm(...bgm.update(dt))` 展开。
- **交叉淡入淡出**:`bgmCrossfadeLevels(elapsed)` 纯函数(BGM_CROSSFADE_SECONDS=1.0,线性此消彼长,两档和恒 = BGM_BASE_LEVEL;负数/NaN 按起切沿兜底)+ `BgmChannel` 状态机(同 id setTarget 空操作不重开时间线;**中途再切轨丢更旧的轨**——1s 内连穿两出口宁硬切不叠三轨;setTarget(null) = 停播,预留标题画面)。
- **静音全覆盖**:MuteAwareSfxPlayer.setBgm 静音 = `inner.setBgm(null, null)` 显式双停(与两条既有通道同规);BgmChannel 不知道静音存在,静音中照常推进,解除后下一帧恢复供给(交叉窗内静音→解除的残余淡出是 1s 窗内的小节,接受)。

## 联机感冒烟原型事实回写(2026-11-27,票 #66,分支 prototype/net-feel-smoke@67b2d67,永不并 main)

- **`setRemoteMotion` 缝的实测数据点**:CoreLoop 的 `px/py/facing` 本就是公开字段,房主侧客人竿每帧直接赋值 + `update(dt, {holding: 电平, moveX: 0, moveY: 0})` 即完成网络位置覆盖——专用 setter 方法可能不必要(或仅作防误用守卫);实现在拍板时复核。
- **客人本地移动积分器**:`new CoreLoop(rng)` + `setInteractionSource(() => null)` 即得「只移动不抛竿」的积分器实例(恒 idle,holding 无副作用)——#64「移动积分器抽纯函数」在原型形态下已可用组合达成,抽取是否仍值得由实现票定。
- **holding 电平上行 + 房主侧边沿推导**已实测可行:30Hz 电平喂 `update`,核心内 `pressed/released` 边沿推导与本地键鼠路径逐位同构;30Hz 设定下实测 26–34 msg/s(rAF 抖动)。注意电平采样的固有点:**<33ms 的极速点按可能落在两个上行样本之间被丢**——真实现若要保点按,要么上行带边沿事件,要么接受(局域网合作场景人手点按 ≥100ms)。
- **BroadcastChannel 双窗实测**:同源双窗 RTT ≈ 2×人为单向延迟 + 2–4ms 信道开销;卖鱼 intent→outcome 回执实测 63–64ms(30+30ms 设定)。跨窗计时必须用 `Date.now()`(墙钟),`performance.now()` 各页独立不可比。
- **无头双页冒烟套路(给联机实现票)**:Playwright **单 context 双 page**(同一 agent cluster,BroadcastChannel 互通;跨 context 不通);chromium 用缓存版 `~/Library/Caches/ms-playwright/chromium-1208/.../Google Chrome for Testing`(turix-app 的 playwright 1.60 要 1223,`executablePath` 指旧版即可);vite 用 `./node_modules/.bin/vite --port N --strictPort` 直启(`pnpm dev -- --port` 会把 `--` 透传给 vite 变位置参数);`keyboard.down('KeyE')` 可达 window keydown 监听(code 名合法)。
- **原型数字基线读数(设定 20/30Hz、30+30ms、缓冲 100ms)**:帧实测 20/s、上行 26–34/s、帧龄 50–67ms、插值深度 4 零饥饿。**用户实玩裁决已落库(#66 关票):基线全线存活**——①小游戏基线手感 OK(扫档未做,舒适区 ≈ 单向 ≤60ms 入 spec)②插值 100ms 顺畅 ③回执可感可接受(维持不做乐观反馈)。回执实测 63–64ms;RTT ≈2×单向+2–4ms。
- **验证**:740 测(+19:映射 3 / 曲线 5 / 通道状态机 6 / 集成链 1 / 静音门 2 / 入图沿 2)/typecheck/build 绿;merge content-expansion(#55)后 789 测绿。无头 Chrome CDP 实机(`--autoplay-policy=no-user-gesture-required`,Audio 元素播放器不挂 DOM,须 `evaluateOnNewDocument` 包一层 `window.Audio` 抓 `__bgmEls`):开机村舍轨起播、种子出口过场 → 河谷轨 1s 交叉(volume 此消彼长、和恒 0.45 = 0.6 主音量 × 0.75)、旧轨归零即显式停、湖畔存档开机播湖畔轨、点静音钮后全停;唯二 404 = favicon(既有)。
- **给后续票**:#56 钓上宝箱与 BGM 零接缝交叠;若加「雨声」等多路环境声仍按 #44 备忘(ambient 单实例 → 按 id 扩表);BGM 曲目增减 = sfxMapping 表 + BGM_FILES_ON_DISK 镜像 + sfx README 同步三处。

## #56 实施结果回写(2026-11-27,impl/56-fishing-chest,1 commit + merge content-expansion@551b309,基线 1d1afd6)

- **追踪器已落**:`src/render/fishingChest.ts` 渲染层宝箱追踪器(`FishingChestTracker`)消费核心**已公开**态(`core.phase` / `core.mg` / `core.rodParams`)——coreLoop/catchBar/fishMotion 零改动(既有核心测试逐位未动)。抛竿落水沿(waiting 边沿)一签现身(TUNE.fishingChest.chance = 0.12)+ 命中即同签抽定掉落;独立派生种子 `sessionFishingChestRng`(盐 `FISHING_CHEST_SEED_SALT = 0x63c2a5e1`),主随机序列一个 draw 不动。收竿/脱钩/回待机沿宝箱消失,捕获沿恰好判一次(结算停留期不翻转)。
- **同步率**:尾距 `CHEST_TRAIL = 0.12`(宝箱跟随鱼、chestTrackY 钳 0.02–0.98,贴顶鱼钳回 = 窗口放宽的天然喘息位);`chestSyncCovered(barY, barHeight, fishY, chestY, fishHalf)` = 条带同时罩住两点(各带 TUNE.minigame.fishHalf)。**罩住二者必罩住鱼**(子集不变式已钉)——同步帧同时是渔获进度的上涨帧,宝箱机制不与渔获进度打架。竹竿控制窗口 = 0.28 − (0.12 + 0.08) = 0.08 轨道(星钩 0.12),捕获沿占比 ≥ TUNE.fishingChest.syncNeeded(0.5)→ captured,否则 escaped(渔获照常)。末帧(<16ms)不回补,settle 发生在 core.update 内、追踪器同帧已见 caught,偏差远小于门槛。
- **接线**:main.ts 构造 `new FishingChestTracker(seed)`(每帧 core.update 之后喂入);捕获沿渔获入包之后 `grantLoot(fishingChest.capturedLoot)` + toast「钓上的宝箱:摘要」(`fishingChestToastText`)。`grantLoot` = economyWiring 从 grantChestLoot 抽出的共享入账段(grantChestLoot 委托之,世界开箱路径签名未动,既有调用零改动)。WorldScene.update 增**第 6 参 chestActive**(director.update 透传):waiting/bite 挂浮标落点旁 (tx+12, ty−5,随波伏;浮标飞行期间先现身在落点),minigame 入轨道跟鱼(chestTrackY 与判定同源,所见即所判);图标 = tiny-dungeon 闭箱帧复用,零新素材。
- **表变更(有意规格变更)**:CHESTS 树影的宝箱(village-grove)柳纹木雕 → **浓饵 ×3**;`FISHING_CHEST_LOOTS = [柳纹木雕, ...CHESTS.map(loot)]`(世界表增删自动跟随;柳纹木雕唯一产出入口,池均一 5 项)。economyWiring.test 按票面改向更新三处:收藏品箱计数 2→1、鱼饵宝箱测试改遍历(两饵箱)、总表结算断言补 nonger×3——均已在 commit 注明,非回归。
- **测试**:36 例新测(现身判定 6 / 轨道几何 6 / 追踪器 8 / 真实核心集成 2 / 表驱动 6 / grantLoot 3 / 场景接线 5);先合并 #54/#55(825 测)再合并 #53(844 测)+ typecheck + build 全绿。实机:无头 Chrome 冒烟——开机零报错(唯二 favicon 404 既有);等待期宝箱图标现身浮标旁(截图人眼复核);小游戏轨道内宝箱图标在鱼上方、间距清晰(track 截图人眼复核)。**实机伺服未打通属驱动器限制**:CDP 截图回路 ~4–6Hz + 1–2 拍延迟,罩不住 0.08 轨道宽的同步窗(人类 60Hz 反馈无此瓶颈),捕获沿/发放语义由测试层覆盖(真实 CoreLoop 集成 2 例 + grantLoot 3 例)。
- **对 #53 的提示**:钓上宝箱与鱼目录**零耦合**——掉落池只引 COLLECTIBLES/BAITS/金币,不引 FISH;#53 加鱼种/改 fishAtlas 行序不影响本票(小游戏宝箱图标用 chestFrames,非 fishFrames)。合并时 main.ts/worldDirector.ts/economyWiring 三处与 #55 的冲突已解(双方函数保留),worldScene 一处与 #53 的 mgFishSprite 初始贴图行已解(#53 契约为准)。
- **给后续票**:钓上宝箱**不进 ChestOpenedStore**(一次性语义不适用,可重复钓获);加第二种钓获专属掉落 = 往 FISHING_CHEST_LOOTS 头部加条目(表驱动测试钉引用有效性 + 三类覆盖);若后续给宝箱现身加演出(浮出动画/音效),挂点 = main.ts 追踪器 update 后(现身影沿与 waiting 边沿同帧,可在此加 sfx 播放点)。

## #53 实施结果回写(2026-11-27,impl/53-fish-roster,2 commits f04d0f7/a82e260 + merge content-expansion@551b309 零冲突,基线 content-expansion@1d1afd6)

- **目录 +13 已落**:FISH 追加 13 条(村舍 4 / 河谷 5 / 湖畔 4),既有 5 种目录序**不动**(图集行序与统计测试索引稳定);行为五型全覆盖、难度 1~5 梯度完整(难度 4 = 分值 35,内插既有梯度 10/15/25/35/50)。名册硬门照钉:灯笼鲇/月影鳗「仅夜」、铁甲鲮「仅冬」、雾影鲈「雨天+夜晚」、霜枪狗鱼「冬季+夜晚」;图鉴条件矩阵覆盖测试 = 每个(季节×昼夜×天气)组合至少一种「专属目标」(专属 = 可达 ∧ 显式亲和命中 ∧ 无减益,定义写在测试注释里,16 组合全过)。
- **水域表 +13 已落**:pond 5→9 / river 4→9 / lake 3→8;既有 5 种基底权重逐位不动(池塘红线 = 既有 5 种一条不少且权重仍全 1),新鱼小权重(0.8~1.2)加入;代表鱼三处未动。
- **图集已扩(本票唯一结构性改动,行序契约切鱼种键)**:fish-atlas.png 32×80 → **32×288**(行 = 鱼种,目录序 18 行);同形色相变体 = **「重锚」派生**(fish-sprite-data.mjs `derivePalette`:字母色保持与基主体色的逐通道偏移,新主体色 = 目录 `color`)——既有 5 种 body = 基主体色 → 恒等变换,**行像素与扩容前逐位一致**(零回归,无需改旧素材)。色形分派:鲶类走 heavy(须)、鳅/鳟/鳗走 slim、鲫/鲹/鲈/鲤/太阳鱼走 round、河豚独占 puff、梭/狗鱼走 bolt;同形组内两两异色,目录 color 同步收敛为「图集体色单源」(契约测试互钉)。
- **消费端同步**:fishAtlas.ts `FISH_SHAPE_ROW` → **`FISH_SPECIES_ROW`**(行序 = FISH 目录序单源派生,不再手工维护键表);`fishSpriteOffsetY(id, scale)` 按**鱼种 id**取行,未知 id 抛错;textures.ts 切片按目录逐鱼取行(`fishFrames: Record<string, Texture[]>`,键 = 鱼 id);worldScene 小游戏按 `core.fish.id` 换装(初始占位 = 目录首鱼);collectionPanel 背景定位按 id;index.html `.fish-sprite` 背景尺寸 64×160 → **64×576**;图鉴面板加 `max-height + overflow-y`(18 行超视口,沿背包/储物箱滚动壳先例)。
- **引擎一处补门(有意规格变更,票面「零逻辑改动」的边界)**:FishHabitat 原本**没有天气硬门域**(引擎只有水域/季节/昼夜三门)——名册雾影鲈「雨天+夜晚」双硬门要求真门,补 `weather?: readonly Weather[]` + 引擎一行门判定;既有鱼不声明该字段 → 权重逐位一致(既有测试零改动零回归)。habitatLabel 同步补天气门文案段(「仅雨天」,图鉴此前天气只显示软倍率)。
- **测试改向(均已在 commit 注明)**:池塘红线收窄到既有 5 种(新鱼按名册挂条件);coreLoop.world「池塘五种鱼都可能出现」改「既有 5 种都出现 + 灯笼鲇白天不出」;品质星率统计种子 120→400(鱼池构成变化压低轻抛捕获率至 24<30 样本线,方向断言不变);collection 系测试目录长度从字面量 5 改 IDS 派生;habitatLabel 生产目录 18 条文案逐条锁定。新增:scripts/fish-atlas.test.mjs(换帧可见/同形可辨/产物可复现/SPECIES 与 FISH 目录对齐四契约)。
- **生成管线断言(CODING_STANDARDS)已补**:generate-fish-atlas.mjs 落盘前断言每行相邻帧像素差 > 0、同形鱼种行间像素差 > 0(死帧/变体落空拒写)——落地当天即拦下一个真 bug(行偏移双倍导致同形行误判相同)。
- **给 #56(宝箱表)**:CHESTS/FISHING_CHEST_LOOTS **零耦合零影响**——本票未动 COLLECTIBLES/BAITS/宝箱表;#56 的宝箱图标走 chestFrames(非 fishFrames),行序契约切换不影响。唯一间接影响 = 订单池/宝箱若引用鱼种 id,新 id 已可用(cuilinTaiyangyu/niquQiu/yueyingMan 等 18 个全在目录);宝箱内容无鱼,无需改。
- **给 #55(订单池)**:订单模板若征新鱼,注意**灯笼鲇/月影鳗仅夜、铁甲鲮仅冬、雾影鲈雨+夜、霜枪狗鱼冬+夜**——订单达成窗口受硬门约束,模板选鱼时避开「当前水域白天晴天钓不上」的组合;鱼池权重已按名册落表(pond/river/lake 各 8~9 种)。
- **给 #54(BGM)**:无接缝交叠;本票只动了 fishFrames 键类型(SceneTextures),#54 已合并验证零冲突。
- **实机验收(run-game 技能,无头 Chrome + #hint 阶段信号 + 右侧轨道条带像素伺服)**:6 竿 4 渔获——**翠鳞太阳鱼(新鱼)×2 连竿**、稳重鲫银星、闪电梭银星;背包入包带品质(泥趣鳅金星 ×3/月影鳗银星等种子快照截图);图鉴 18 行滚动壳正常,锁定行出没条件全对(「仅雨天」「仅冬」「仅夜间」「湖 · 仅冬 · 仅夜间」压轴行截图人眼复核),全收集种子下图鉴 18 行色相可辨(同形组两两可辨)。伺服技巧:阶段判定走 `#hint` 文案(等/咬钩/小游戏/结算全有固定短语,比像素判态稳);绿条检测阈值 g>198 且 g−r>70(排除草地绿);鱼描边 = 暗且 r>g(轨道底蓝主导不混入)。
- **给后续票**:同形色相变体调色 = 改 fish-sprite-data.mjs SPECIES body(与 fishCatalog color 同步改,契约测试拦漂移)→ 重跑 `pnpm gen:fish-atlas`;目录加鱼 = FISH 追加 + SPECIES 追加 + waterAreas 落权重,行序/图鉴/背包/图集全部自动跟随。

---

# 联机同步架构决议回写(2026-11-27,票 #64「钉定:同步架构与传输抽象」)

> 决议正文见 jzechen/StarryHook#64 关票评论;本节只记实现侧接缝事实,供 spec 技术章节与实现票用。与 #62 决议(经济归属)配套阅读。

## 架构总纲

- **热插拔**:联机是叠加在持久单人世界上的运行时层;客人加入 = 世界状态叠加、离开 = 摘除;房主不重启不暂停。
- **混合权威**:客人自己角色的移动本地模拟(同 build 同碰撞数据),30Hz 上报;钓鱼状态机/经济/世界全在房主。客人的 warp 也本地权威(mapId 随位置流上报),过场期间照常发帧。
- **客人侧纯镜像**:零可变世界状态;客人背包实体 = 房主侧会话态 store(订单扣它、离场即散由它兑现)。
- **客人的竿 = 房主侧第二 CoreLoop 实例**:每帧 `setRemoteMotion(x,y,facing)` 网络位置覆盖后 update;不做小游戏预测(窗口 0.45–0.85s vs 单向 20–60ms)。

## 模块落点与改动缝

- 新模块 `src/net/`:协议消息类型与编解码、`NetTransport`、frame/world 快照构建、意图执行器、RemoteMirror。协议与 WebRTC 解耦,信令配对(#59 QR)留组合根。
- CoreLoop 最小改动缝:`movePlayer` 抽纯函数(三处复用:房主本人/客人本地/房主侧客人);客人实例增 `setRemoteMotion`;注入源(interact 等)按实例绑定各自玩家坐标。
- 表现层缝:`CoreView` 结构化视图接口(渲染层实际消费字段集),单人传 CoreLoop 本体、客人传 RemoteMirror;WorldScene/worldDirector 只认接口。
- 组合根双装配线:host(双 CoreLoop + 执行器 + 快照构建 + 信令)/ guest(本地移动层 + NetTransport + RemoteMirror)。**房主自己的动作也走意图执行器(进程内直调)**——执行器 = 一切世界变更单点 + 唯一脏标点。

## 消息目录与数字基线

- 单条 reliable+ordered DataChannel;JSON 判别联合 `{v, type, seq, payload}`。
- 上行:`hello{v,外观}` / `pos{mapId,x,y,facing}` 30Hz / `input{holding}` 30Hz(房主按电平自行推导边沿,同本地键鼠路径)/ `intent`(卖/买/交付/转移/开箱)。
- 下行:`frame` 20Hz(房主渲染态 + 客人竿渲染态与客人会话得分;**客人自己位置不回显无和解**)/ `world`(变更即发 + hello 全量:金币、图鉴、订单、双方背包、储物箱、客人已开宝箱集、饵库存与装备位、房主等级竿档)/ `event{seq, audience: self|both}`(outcome 回执、图鉴新登记等;双方同看走 both)/ `welcome`(内嵌首个 world)/ `reject{reason}`。
- 数字基线:帧 20Hz、上行 30Hz、双快照线性插值 ~100ms、判死 3s(快照即心跳,无独立心跳包);帧体量 ≤2KB,远小于 #60 的 64KB 约束。**基线数字待票 #66「原型:联机手感冒烟」实测裁决回填 spec**。

## 已收口与沿用事实

- #62 移交的原子性:储物箱并发转移/订单并发交付 = 房主单线程到达序,冲突时后到者拿 'empty'/'quality' 回执;客人行内反馈带一个 RTT,不做乐观。
- 断线:客人断线 = 角色即散 + 竿停喂输入自然走向脱钩,**零新增核心转移**;房主断线 = 客人回加入页;不重连(图 #58 雾区维持)。
- 存档:落盘门禁维持房主侧(房主 idle ∧ 非过场),客人不进门禁条件;客人侧零落盘(外观偏好为客人本地键)。
- RNG:客人主 rng 种子 = 主种子 + 固定盐派生(独立流,?seed 仍可复现);天气显式对齐房主;时钟同真实时钟。
- 加入流程:外观加入屏本地先选 → hello → 校验(版本不符/已有客人 → reject 带原因)→ welcome(world 全量)→ 就绪进场;出生点 = 村舍出生点。重开入口仅房主、只清房主得分;限时入口双人会话不可用(#62 既定)。
- 既有事实沿用:动作沿同帧同源(#63 holding 通道)、捕获沿接线在 main.ts(分流落账按 #62 改向)、垂钓锁移动(#36)、钓位半径 24px vs 30Hz 位置流 ~2.3px/帧(无误拒)。
- spec 技术章节待办:消息目录字段级定稿、双人 HUD 布局、同钓位演出间距(视觉段);GLOSSARY 已增「房间 (Room)」词条(main 工作区,待随实现流提交)。

## 移动壳(Capacitor,票 #65 → PR #67,2026-11-27)

- 安卓脚手架已落库待合并(PR #67,分支 `task/capacitor-android-scaffold`);管线/冒烟事实/人类环节清单全在票 #65 resolution,此处只留指针。
- 实现票需知三点:① 构建三拍 `pnpm build → cap sync → gradlew assembleDebug`,gradle 必须 JDK 21(用 Android Studio 自带 JBR,本机默认 11 会挂);② dev 回路 `cap run android -l`(Cap CLI 无 `--external`);③ 图标/启动屏为占位素材,重生成 = `capacitor-assets generate --android`(源 `assets/logo.svg`)。

## #68 spec 定稿回写(2026-11-30,spec #69)

联机+移动壳 spec 已交实现流水线(spec #69,label `ready-for-agent`);文案与界面全文以 spec 为准,本节只记实现票要用的对接缝。

- **HUD 对方区**:顶栏 span 族新员(沿 `src/ui/hud.ts` 既有 id 写回哨兵先例)——色相圆点 + 对方显示名 + 会话得分 + 三态状态签(「空闲/垂钓中/上钩!」映射竿相);单人整元素隐藏;金币/饵/环境徽章维持单显。
- **联机面板**:沿 `src/ui/panelExclusion.ts` 注册制互斥 + 入口策略族「仅 idle 可开」;顶栏 pill「联机」;未联机/联机中两态。
- **断线与错误文案**:spec #69 §3.5(五条)/§4.3(两向)为全文字符串单源,实现票照抄不重定。
- **同钓位演出**:渲染层横向 ±8px(房主 −8/客人 +8),锚点稳定由垂钓锁移动(#36)保证;角色 y 排序不动,玩法零改动。
- **触控**:控件层 = DOM 覆盖(safe-area-inset 直接 CSS);摇杆自由拖拽 + 双击复位默认左下;位置存设备本地键(与外观偏好同款待遇——客人也可持久,不违零落档)。
- **扫码前置验收**:Capacitor Android WebView 相机需原生 onPermissionRequest 桥,#60 未核实——联机实现票第一验收;不可行回退 = 配对码面板(系统分享/剪贴板接力)。
- **实现侧数据点复核**(沿 #66):`setRemoteMotion` 或可用 px/py/facing 公开字段直写;客人本地积分器 = 「交互源恒 null 的 CoreLoop」组合。
- GLOSSARY 增「配对 (Pairing)/配对码 (Pairing Code)/断线 (Disconnect)」词条(main 已提交)。

## #70 实施结果回写(2026-11-30,impl/70-coreview-seam,2 commits 2861063/e73ad77,基线 multiplayer-mobile@c185a87)

- **移动积分器已抽**:`src/core/movement.ts` `integrateMovement(prev: MovementState, input: MovementInput, world: WorldCollisionSource): MovementState`——纯函数,不修改传入状态,返回新态。`MovementState = { px, py, facing }`、`MovementInput = { dt, moveX, moveY }`(方向分量已斜向归一,|v| ≤ 1,速度 = TUNE.move.speed = 70 px/s)。积分内容 = 边界钳制(脚部盒内缩)→ X/Y 轴分离 try/cancel(被挡轴整步取消,可沿墙滑行)→ 朝向按实际位移主轴(静止位移 ≤ 0.1 保持)。`PLAYER_HALF_W/H`(5/3)、`MOVE_EPS`(0.1)、`WorldCollisionSource` 已随积分器迁入 movement.ts,coreLoop **无 re-export**(消费方 = coreLoop.test 与 worldDirector 两处 import 已同步改向)。
- **CoreLoop 消费形态**:`movePlayer` 退化为「持状态 + 委托积分器」;碰撞来源仍走既有 `setWorldCollision` 注入缝——「经注入消费」口径 = 积分器消费注入的世界来源,积分器本身是唯一确定函数,不再另加注入面。行为逐位不变:既有 860 测零断言改动全绿(865 = 847 基线 + 13 积分器 + 5 视图)。
- **CoreView 已落**(`src/core/coreView.ts`):字段集 = WorldScene/worldDirector 逐帧实际读取面——px/py/facing(**可写**:位置覆盖缝 = spec §2.6「px/py/facing 公开字段直写」口径,过场落位/存档恢复/网络位置同缝)+ 只读 `phase / area / power / bobberDist / castX / castY / fish / mg / rodParams`。**不含**权威写入面(setMode/update/注入 setter)与经济结算态(score/best/caughtQuality)——镜像侧不存在这些成员,视图面收窄到「可被帧快照喂饱」的形。
- **世界绑定面**:`CoreMapBinding { setWorldCollision(source): void; setWater(area): boolean }`(同文件)。`WorldDirectorDeps.core` 要求 **`CoreView & CoreMapBinding`**(换图落位的消费者在导演层);WorldScene 与 fishingChest 只认纯 `CoreView`。RemoteMirror **不实现**绑定面(镜像只读帧,不绑定世界)。
- **装配点(给 #72/#73)**:单人装配线 = main.ts `new CoreLoop` → `WorldDirectorDeps.core`(**零改动**,TS 结构化匹配即插);客人侧分叉 = 本地移动层(「交互源恒 null 的 CoreLoop」或裸 MovementState + integrateMovement)绑定世界 + RemoteMirror 喂只读视图;房主侧客人竿 = 第二 CoreLoop 实例(结构满足 CoreView,px/py/facing 直写覆盖,update(dt, {holding 电平, moveX: 0, moveY: 0}))。ui/ 面板族(hud/modePanel/shopPanel/backpackPanel/storagePanel/orderPanel)仍 type 到 CoreLoop 本体——modePanel 需要 setMode 权威面,不在视图缝;#73 做 HUD 对方区时按需再收窄。
- **契约测试(给 #72/#73 复用)**:`coreView.test.ts` 钉三条——CoreLoop 满足 CoreView 且为**活视图**(同实例别名,写 px 经视图立即可见)/ 镜像字面量(零 CoreLoop 依赖)同满足 CoreView / 视图面不含权威写入成员(expectTypeOf 类型面守卫,**只在 `pnpm typecheck` 强制**,vitest run 不查型)。`movement.test.ts` 钉轴序契约(y 轴碰撞查询用 x 轴落定后的位置)与「CoreLoop 逐帧结果 = 独立积分器链逐位一致」。
- **验证**:865 测(81 文件)/`pnpm test && pnpm typecheck && pnpm build` 全绿;零新增依赖;main.ts / index.html 零改动;merge multiplayer-mobile 时已 up to date(本分支自其尖端开出)。

## 验证口径备忘(2026-11-30,merger 流水线)

- **主检出 `pnpm test` 会把嵌套 worktree 的测试副本一并收集**:`.claude/worktrees/research-multiplayer-signaling/`(票 #59 研究分支,永不并 main)是完整旧基线检出,vitest 默认通配扫到——主检出现「160 文件/1712 测」= 当前树(~81/865)+ 旧副本(~79/847),**两套全绿才是真绿**;worktree 内跑(如 StarryHook-worktree-NN)无此污染,报数会小一截。解读时看「passed」而不是绝对数;若旧副本开始失败,说明主树与副本的公共规格漂移,先查副本过期而非代码回归。
- worktree 现状:`-65`(-task 分支已并,可清)、`-66`(prototype 分支永不并,可清但留分支)、`-research`(同左,且是嵌套污染源,清掉顺带解测试污染);`-70`(已并可清)、`-71/-78`(在用)。

## #78 实施结果回写(2026-11-30,impl/78-touch-controls,1 commit f49a321 + merge multiplayer-mobile@e73ad77 零冲突)

- **控件层已落**:`src/ui/touchControls.ts` `TouchControls` 类——DOM 覆盖层(样式自注入 `<style>`,**index.html 零改动**;main.ts 新增约 25 行:构造 + ticker 两处消费)。**API 面**:
  - 构造 `new TouchControls({ panelOpen, actionLabel, storage?, now? })`:`panelOpen` = 组合根 `anyPanelOpen`(面板打开控件全隐);`actionLabel` = `() => core.phase === 'idle' && !director.inputLocked && nearestTarget ? interactionLabel(nearestTarget.kind) : null`(动作短词与画布浮签同源,无交互点回落「动作」+ dim);`storage` = 组合根既有 localStorageKv;`now` 仅测试注入。
  - 每帧 `touchControls.sample()` → `{ dx, dy, holding }`(方向已归一;必须在 ticker 移动合成**之前**调用)。
  - `enable()` 公开(幂等);启用门 = `matchMedia('(pointer: coarse)')` 构造期判定 + window 首次 `pointerdown` pointerType==='touch' 兜底——**桌面永不见控件,输入路径逐位不变**(实机复核过)。
- **holding 通道接线点(给 #79/#64 复核)**:main.ts ticker 内,键盘合成之后 `const touch = touchControls.sample()`;方向非零覆盖 dx/dy(触屏无键盘,不冲突);动作键聚合改一行:`const holding = mouseHold || keys.has('Space') || keys.has('KeyE') || touch.holding`——按下边沿/蓄力/收竿/小游戏与桌面端**同一信号、同帧同源**,核心循环零改动。**画布 `pointerdown` 现按 `e.pointerType === 'touch'` 提前返回(不再置 mouseHold)**——触摸只走控件层;鼠标/触控笔桌面语义不变。
- **手感参数(原型平移,单源在 `src/ui/joystick.ts`)**:死区 `JOY_DEAD_PX = 10`、最大行程 `JOY_TRAVEL_PX = 44`、座 128px/摇帽 54px;方向 = 纯归一(`joystickDirection` 纯函数,UpdateInput 契约「已归一化方向分量」)。**交互分面**:摇帽 = 转向面(原点 = 按下时刻座中心);**座环 = 改位面**(增量拖拽不跳指)+ **双击座复位**(300ms 窗,`isDoubleTap`);两指并行(pointerId 路由,window 级 move/up/cancel)。动作钮固定右下不开放自定义。
- **持久化键名**:`starryhook:joystick-pos`(快照 = `{x, y}` 座中心视口像素;损坏/空串降级默认左下 + safe-area CSS)。恢复与拖拽收尾都经 `clampJoystickPlacement`(整座留在视口内,旋转/缩放不越界)。与外观偏好同款设备本地键,客人也可持久。
- **几何/放置纯函数**:`src/ui/joystick.ts`(死区/行程/归一)、`src/ui/joystickPlacement.ts`(键名/parse/clamp/双击窗)——DOM 类只做事件路由与样式写回,41 例新测(全套 906 测绿)。
- **实机(无头触屏仿真,22/22)**:CDP `setDeviceMetricsOverride(mobile:true)` + `setTouchEmulationEnabled` → pointer:coarse 生效;种子玩家到西岸钓位 (408,248)(注意 (392,248) 有 deco collision gid 45 不可走,种子会被语义校验退回出生点);全链验过:浮签随交互点(抛竿/商店/查看)、按钮按住蓄力 56% → 松开抛竿 → 按住收竿回 idle、画布 touch 点按无动作而 mouse 按住仍蓄力、摇杆向北移动、拖座持久 + 刷新恢复 + 双击复位、面板开控件全隐、摊位/叙事物经按钮触发、竖屏提示。**无头帧率陷阱**:CDP 连续 down+up(<100ms)会整帧错过 pressed 边沿——测试脚本按住 ≥250ms 即可;60fps 真机无此问题(<16ms 点按物理上不可达,与桌面鼠标同款电平采样语义,刻意不加 touch 专用脉冲)。
- **给 #79(真机验收清单)**:真机待验 = ①双指并行(摇杆移动 + 动作钮蓄力同时,无头单指已验 pointerId 路由)②safe-area 在刘海屏实机生效(样式含 `env(safe-area-inset-*)`,模拟器无 inset)③横屏提示在竖屏真机显示 ④WebView 内 pointer:coarse 判定与隐式指针捕获手感 ⑤长按不弹系统菜单(contextmenu 已 preventDefault)。**给 #64 联机线**:客人侧动作键 = 同一 holding 通道,触控钮电平无需新消息(与 #66 原型「电平上行 + 房主侧边沿推导」直通)。

## #71 实施结果回写(2026-11-30,impl/71-p2p-target,2 commits 0e16b78 + merge multiplayer-mobile@e73ad77 零冲突,基线 c185a87)

- **协议编解码已落(`src/net/protocol.ts`)**:消息 = `{v, type, seq, payload}` JSON 判别联合,`NET_PROTOCOL_VERSION = 1`(信封 v 不符 decode 直接丢弃;游戏版本不符是 hello 载荷 `v` 的 reject 语义,消费归 #72)。消息目录九型全落:上行 `hello {v, appearance:{hue}}` / `pos {mapId,x,y,facing}` / `input {holding}` / `intent {kind, data}`;下行 `frame {host: RenderPos, guest: {x,y,facing}|null, guestScore}` / `world`(WorldSnapshot:coins/collection/orders/backpack/guestBackpack/storage/guestOpenedChests/baitCounts/baitEquipped/hostLevel/hostRod,ItemStack = `{id, quality, count}`)/ `event {audience:'self'|'both', kind, data?}` / `welcome {world}` / `reject {reason:'version'|'room-full'}`。`netMessage(type, payload)` 工厂填 v 缺省 seq;`encodeNetMessage`/`decodeNetMessage` 中 **decode = 唯一信任边界**(非 JSON/版本不符/目录外 type/载荷形状不对一律 null,逐型结构校验,extra 字段放行)。round-trip 测试覆盖全型(16 例)。**字段级定稿仍归 #72**,改形状时 protocol.test 的样本要跟着改。
- **NetTransport 已落(`src/net/netTransport.ts`)**:构造入参 = 结构化最小通道 `NetRawChannel { send, close, onmessage, onclose }`(真实 RTCDataChannel 结构化满足,onclose 签名对齐 `(ev: Event) => void` 以免 strictFunctionTypes 撞车)。公开面恰为 spec §2.2 四件:`send(msg)`(编码 + 发送侧 seq 从 0 递增盖章,通道已关/发送异常均静默丢弃——20-30Hz 高频流上逐条抛错无意义,断线由关闭沿收口)/ `onMessage(handler)`(单槽,decode 过滤后回调)/ `onPeerLeft(handler)`(通道关闭沿,闩锁恰好一次,**自己 close 不算对端离开**)/ `close()`(摘线 + 关通道 + 抑制后续事件)。
- **配对码(`src/net/pairingCode.ts`)**:`STARRYHOOK1.` + base64url(JSON `{k:'offer'|'answer', s:sdp}`);decode 容忍首尾空白与粘贴断行(`\s+` 全剥),无法识别一律 null。实测码体量 ~870 字符(单 mDNS 候选 offer)。
- **文案单源(`src/net/netCopy.ts`)**:spec §3.5 两条已消费 = `insecureContext`(「联机需要安全连接:请用 https 或 localhost 打开游戏」)/`connectTimeout`(「连接超时,请确认两台设备在同一 Wi-Fi 后重试」);**表外新增三条**(面板行内反馈所需,#76/#74 复核是否收编):`badCode`(配对码无法识别)/`pairingFailed`(配对失败请重试)/`waitingPeer`(把配对码发给对方,等待连接…)。`netEntryBlockedReason(isSecureContext)` 纯函数 = 入口拦截判定(浏览器口径已含 localhost 豁免)。
- **联机面板(`src/ui/multiplayerPanel.ts` + index.html `#net-panel`,第七块互斥面板)**:状态机 `idle → pairing(host|guest) → connected`;未联机态 = 创建房间/加入房间(.mode-item 行族)+ `#net-wifi-hint`「需与对方连接同一 Wi-Fi」;配对态 = 两端同构三步(1 复制我的配对码 textarea+复制钮 → 2 粘贴对方的配对码 → 3 连接,客人 answer 依赖 offer 所以第 1 步在粘贴后产出);连接建立沿 = 面板自动收起 + 双端 toast「客人已加入」(spec §3.3),收起 ≠ 断开(重开 pill 见联机中态);联机中态 = 对方行 + 回显面 + 结束联机/离开房间(按角色分流);对端离开沿回未联机态。互斥/仅 idle 可开/ESC/关钮/自动收起全沿面板族先例(multiplayerPanelPolicy 与 modePanelPolicy 同构)。**面板内动作钮用 `.pill.net-soft` 变体(米钮深字)**——.pill 的画布面米白字落在米纸面板内里上不可读(截图自查抓出),沿用 #48 行内小钮族令牌。
- **信令在组合根(main.ts)**:裸 `RTCPeerConnection({ iceServers: [] })` + 非 trickle(`waitIceGathering` = complete 沿或 1s 超时先到先走);`netPorts` 四动作(hostPrepare/guestAccept/hostConnect/endSession)实现 spec §3.1 SDP 带外交换;回显面 = `netOnSessionOpened(transport, role)` 接线:客人发 `hello`(占位 hue 160,外观选席归 #72)→ 房主回 `welcome`(world 最小构建:coins/level 两真实字段)+ 200ms 慢速 `frame`(房主 px/py/facing;真实 20Hz 归 #72)——**这整段回显接线是最小可弃验证面,#72 的 frame/world 快照构建 + HUD 对方区接管后整体删除**。onPeerLeft → `netEndSession()` + 房主 toast「客人已离开」/客人 toast「连接已断开」(spec §4.3 文案,断线屏归 #74)。
- **给 #72(意图执行器/快照)**:`WorldSnapshot`/`FramePayload`/`IntentPayload` 形状已立(protocol.ts),字段级修订 = 改接口 + protocol.test 样本同步;房主侧 frame 发送缝在 main.ts `netOnSessionOpened` 的 setInterval(换 20Hz + 真实快照构建即可);`netEndSession`/`netTransport` 是组合根的会话生命周期单点,欢迎/拒绝(hello 校验 version/room-full → `reject` 消息)挂在 hello 消费处。
- **给 #73(RemoteMirror/CoreView)**:guest 侧已有完整 NetTransport + frame 解码缝(回显面即消费样例);`welcome` 的 world 快照已可承载初始镜像;frame.guest(客人竿渲染态)与 guestScore 字段就位。
- **给 #76(QR)**:配对码编解码自成一层(`pairingCode.ts`),QR 票把 `encodePairingCode` 产物换成二维码图即可(单码必装,~870B 远小于 V40-L 容量);相机不可用回退 = 现成三步面板零改动。
- **实机验证(无头 Chrome 158 + CDP 直连双 target,脚本在 /tmp/starryhook-71-smoke/,不入库)**:A) 双标签页(localhost:5299)配对码三步建真实 DataChannel,双端面板自动收起,回显面 host「← hello/→ welcome/→ frame ×n」、guest「→ hello/← welcome/← frame ×n」;B) 客人关页 → 房主 toast「客人已离开」+ 面板回未联机;C) `http://<LAN-IP>:5299`(isSecureContext=false)点联机即拦、面板不放大、文案逐字一致。**技巧**:vite `--host` 才能起非本机名页面验不安全上下文(127.0.0.1 与 localhost 同属 trustworthy,拦不住);装配完成前点入口是空操作(监听器未挂),脚本重试点到图文出现;无头 WebRTC DataChannel + mDNS 候选同机互通,零额外 flag。
- **验证**:916 测(86 文件,+51:protocol 16/transport 8/pairingCode 6/netCopy 5/panel 16)/typecheck/build 绿;merge multiplayer-mobile(#70 CoreView/movement)零冲突。

## #72 实施结果回写(2026-11-30,impl/72-guest-on-host,1 commit 5dffb2e,基线 multiplayer-mobile@843c062)

- **第二 CoreLoop 装配点(给 #73/#74)**:房主侧客人竿 = `src/net/hostGuest.ts` `HostGuestRod`——构造入参 `{ seed, weather, hue, interactionSource }`(rng = `sessionGuestRng(主种子)`,盐 `GUEST_SEED_SALT = 0x51a4c3d7`;天气显式对齐房主);装配点在 main.ts `netOnSessionOpened` host 分支 hello 放行处(`netHostGuest` 组合根会话态,`netEndSession` 单点摘除)。每帧 ticker:`netHostGuest?.update(dt)`——内部先以网络位置**公开字段直写**覆盖 px/py/facing(#66 数据点复核成立,未加 setter),再 `rod.update(dt, { holding, moveX: 0, moveY: 0 })`;`update(dt, holding = false)` 的 holding 电平参数就是 **#74 `input {holding}` 30Hz 上行的接缝**(房主侧边沿推导由 CoreLoop 内部既有逻辑完成,30Hz 电平喂入即可,同本地键鼠路径)。interact 查询已绑客人最新位置(`netGuestPos` → `nearestInteraction(interactionsOf(mapId), x, y)`,钓位半径 24px 无误拒),#74 只需上行 holding 即点亮。
- **pos 协议最终形状(给 #73/#74)**:`PosPayload { mapId, x, y, facing }` 原样未改(字段级定稿 = 消费最小集,本票零修订,protocol.test 样本未动);30Hz 上行在 main.ts(`NET_POS_INTERVAL_MS = 33`,setInterval,warp 本地权威 mapId 随流);frame 下行已起真实 **20Hz**(`NET_FRAME_INTERVAL_MS = 50`,#71 的 200ms 回显退役),payload = `{ host: RenderPos(房主实位), guest: {x,y,facing}(客人竿渲染态)|null, guestScore: 客人会话得分 }`——**客人自己的位置不在下行**,frame 消费(RemoteMirror/插值/HUD 对方区)整段归 #73。world 快照仍 #71 最小构建(coins/hostLevel/hostRod 真实,其余空)——「变更即发」挂执行器,归 #74/#75。
- **外观键名(给 #73)**:`starryhook:guest-appearance`(设备本地键,`src/net/guestAppearance.ts` 单源);色板 `APPEARANCE_HUES = [0, 40, 120, 160, 220, 300]`,缺省 160(沿 #71 占位色相);hello 载荷 `{ v: GAME_VERSION, appearance: { hue } }`;渲染上色 `src/render/hueTint.ts` `hueTint(hue)`(HSL 65%/55%,变化才重设 tint);面板选席 = MultiplayerPanel 可选依赖 `appearance { variants, hue, onSelect }`(持久化归组合根)。HUD 对方区(#73)的「色相小圆点」直接消费 hello hue / hueTint。
- **导演层缝(给 #73)**:`WorldDirector.enterGuestSession()/exitGuestSession()`——直落村舍出生点(跨图重建场景 + 撤销过场 `SceneTransition.abort` 新增 + 入图沿通知 + 零落盘开关 `persistEnabled`);客人侧进场门 = 组合根「welcome 后等 idle ∧ 无面板 ∧ 非过场」就绪沿(垂钓/过场中 welcome 不瞬移)。跨图不渲染裁决单点在 director.update(第 6 参 `RemoteGuestRender { mapId, hue, view }`,mapId 比对后传场景,场景层只认同图供给)。
- **客人侧禁用口径(给 #74)**:会话中组合根四处收口——交互来源恒 null(不抛竿)、nearestTarget 恒 null(浮签/触控钮签/自动切水全歇)、pressed 世界动作全歇(摊位/宝箱/叙物)、位置零落盘(director 门禁)。#74 接垂钓时按「镜像相位」恢复,别放开本地面板(经济归 #75)。
- **reject/断线接线**:hello 校验门 = `src/net/helloGate.ts` 纯函数(版本不符优先于已有客人);reject 后房主 300ms 延时自拆(`NET_REJECT_CLOSE_DELAY_MS`,留投递窗口)、客人自拆抑制对端离开沿(拒绝不走「客人已离开」断线演出);文案 = NET_COPY.rejectVersion/rejectRoomFull(spec §3.5 定稿)。**无头坑(给 #77)**:headless 下直接关标签页不产 SCTP 关闭(onPeerLeft 不触发),reload 才触发——真实浏览器关页行为待真机复核,3s 静默判死(快照即心跳)正是 #77 的硬需求,双保险别省。GAME_VERSION 单源 = protocol.ts(契约测试钉 package.json version,内联版本串已退役)。
- **验证**:998 测(93 文件,+41:helloGate 4/guestAppearance 5/hueTint 4/hostGuest 9/sceneTransition abort 2/director 客人进场 4+跨图 2/scene 客人渲染 5/面板选席 3/文案 2/版本单源 1)+ typecheck + build 全绿;零新增依赖零新增权限。双标签页实测(playwright + chromium-1208,/tmp/starryhook-72-smoke/,不入库):11 项断言全过——外观色板点选落本地键(hue 40)、双端 toast「客人已加入」、回显 hello/welcome、客人直落出生点(72,72)且会话全程零落盘(行走后位置键仍种子值)、房主屏客人角色随 pos 流移动(右行被摊位碰撞挡住 = 同 build 同碰撞数据互证)、房主在河谷时客人不渲染(跨图)、reload 断开 → 「客人已离开」+ 角色摘除 + 房主继续可玩;截图人眼复核(01–08)。**接线勘误**:#71 留了 `netPanel.onSessionOpened` API 但组合根从未调用(toast/自动收起从未生效)——本票接线在会话真正建立沿(hello 放行/welcome 到达),拒绝路径不误报;echo 语义改为整段会话事件日志(onSessionOpened 不再清空)。
- **给 #73 的缝**:frame 已 20Hz 携真实房主位 + 客人竿渲染态 + guestScore,RemoteMirror 直接消费;`RemoteGuestRender` 接口在 worldScene.ts(导演跨图裁决单点),客人侧镜像插值沿 #66 基线(双快照 ~100ms);echo 回显面(HUD 对方区接管后整体删除)与本票新增的 3 条会话 echo 行同弃。
- **给 #74 的缝**:`HostGuestRod.update(dt, holding)` 即输入缝;房主侧捕获沿接线 = main.ts 捕获沿模式复刻(第二 CoreLoop 的 caught 边沿),捕获分流落客人会话包(#74 立骨架);两竿 rng 独立派生已就位(sessionGuestRng),天气/时钟对齐已完成。
- **验证**:998 测/typecheck/build 全绿;三命令结果见 commit;遗留 = ①reject 两路径未双端实测(校验门/文案/自拆时序 unit 覆盖,真机 reject 演出待 #77 会话生命周期一并验)②无头 tab-close 不触发 onPeerLeft(见上,归 #77)③HUD 对方区/断线屏/3s 判死/离开确认归 #73/#77。

## #76 实施结果回写 ⟲(2026-12-08,impl/76-pairing-qr,3 commits 171216a/8802142/8c03b31)

> 原文失,自实现报告与关票决议重建。全文 = [票 #76 决议](https://github.com/jzechen/StarryHook/issues/76)。要点:双向 QR 四步状态机 + 相机/解码接线 + 文案落位;收尾合并解与 #72 五文件冲突(reject 键名随消费方 `rejectVersion`/`rejectRoomFull`,#71 表外三条保留);**Capacitor WebView 扫码前置验收可行**(权限桥通过、屏上 jsQR 实解 986 字符配对码);大码固定 128px 预留低估顶沿 → 顶沿实测入参 + 底部独立预留,QR 展示态转海报壳(桌面 70% 屏宽锚不变)。给 #77/#79 的缝在票面决议。

## #73 实施结果回写 ⟲(2026-12-08,impl/73-frame-mirror,1 commit f172040)

> 原文失,自实现报告与关票决议重建。要点:protocol 扩 `hostPhase`(客人屏对方区三态签下行源);RemoteMirror(CoreView 只读、双快照插值 ~100ms、越界钳制、离散态取段前帧、跨图硬切);opponentZone(色相点 + 名 + 会话得分 + 三态签,urgent 独立哨兵);hueCss 与 tint 同源;对 WIP 的三处修正(非法 as 转换、urgent 类未接线、显隐供给连接事实→会话事实);echo 回显面整体退役。给 #74:客人屏对方得分无下行字段恒 0。

## #74 实施结果回写 ⟲(2026-12-08,impl/74-guest-fishing,2 commits 54a414b/55ad530)

> 原文失,自实现报告与关票决议重建。要点:`input {holding}` 30Hz 心跳 + 电平沿即发;frame 扩 RodRenderState(`hostRod`/`guest.rod`,快照映射单源 rodSnapshot.ts);双端同图(客人屏自己的竿 = guestRodMirror 最新样本直贴不叠插值深度);漂位错开 BOBBER_OFFSET_HOST=-8/GUEST=+8(换图重放,单人 0);捕获分流(房主结算:图鉴/金币落世界,渔获入客人会话包 guestPack,不触 progression);竿镜像每帧 setRodParams;客人 HUD 结构化收口(HudInput + guestHudInput)。冒烟抓修:房主 ticker 误喂本机 holding → 到达沿暂存 netGuestInputLevel。给 #75:包 API/落账点/执行器收编清单在票面决议。

## #75 实施结果回写 ⟲(2026-12-08,impl/75-intent-economy,2 commits 0f19e9f/b7cf1c2)

> 原文失,自实现报告与关票决议重建。要点:执行器单点 src/net/intentExecutor.ts(意图七型 + outcome 单源 + markDirty 唯一脏标点/全仓唯一 world 发送点;房主进程内直调、客人 intent 上行代执行);world 快照全字段 worldSnapshot.ts(+hostRodUnlocked + weather);客人侧 worldMirror + economyViews 五口结构化视图;鱼饵共享装备位 HostGuestRod.setBaitEffectSource;宝箱已开态各记各的(客人份 = 会话集);economyWiring deliverOrderOutcome/grantChestLoot 退役单源迁执行器;BackpackStore 增 clear;同品质扣包「交付者优先」。冒烟抓修:客人开宝箱原为本地执行 → 改走意图上行。给 #77 四条缝在票面决议。

## #77 实施结果回写 ⟲(2026-12-08,impl/77-lifecycle,1 commit 55b4d29)

> 原文失,自实现报告与关票决议重建。要点:silenceWatchdog(3s,注入时钟;判死门 = 对端快照流已开跑,配对期归面板超时);断线收口统一 onGuestGone/onHostGone;disconnectOverlay 断开屏四件套(spec §4.3 逐字)+「返回加入」回联机面板未联机态;leaveSummary 一次确认摘要;自然脱钩 = 状态机属性(零新增核心转移);房主拆线沿补 netPanel.onSessionEnded()(#72 遗留)。**实测修正 #72 结论:playwright page.close() 会触发 SCTP 关闭沿**,「直接关页不产关闭」不复现;watchdog 主验证用「上行冻结」(通道保持、pos/input 全吞)。给 #79 清单在票面决议。

## code-review 修复回写 ⟲(2026-12-08,fix/multiplayer-review-findings,3 commits d160996/2af352b/5434cb4)

> 原文失,自实现报告与票面重建。7 条发现(2 important:worldScene 远端鱼线/涟漪被本方 clear 抹掉、hostGuest 客人竿未绑世界碰撞被钳进 480×270;5 nit:漂位残留 −8/订单进度不读合并包/客人垂钓 SFX 边沿只挂本机 core/「客人已加入」内联串/pos mapId 未过 isKnownMapId)全部先红后绿修复;追加收口:客人竿水域绑定(rebind 一次绑全 = 碰撞 + 水域,deriveWaterArea 随图对齐,仅 idle 接受语义保持在核心侧)。**教训段**:①共享 Graphics 的 clear 时序与内容型断言;②第二实例装配镜像口诀「rebind 一次绑全」,后续新增注入优先扩 rebind 单点;③水域错不炸、只错分布,更难被冒烟发现——新第二实例注入必须走契约测试(CODING_STANDARDS 已立规)。

## noUncheckedIndexedAccess 迁移回写 ⟲(2026-12-09,fix/typed-index-access,1 commit 140aa7e)

> 原文失,自实现报告重建。48 错(源码 16:守卫/收窄 10 + 契约断言 5;textures 新增 atlasRow() 断言函数;测试 32 从宽);可达路径零行为改变(唯一差异 = 图集行失配从渲染期炸改加载期抛)。给后续票:新代码索引访问须收窄,注册表优先 get() 访问器。

## #79 壳内双人建连实测回写(2026-12-09,agent 侧,树 140aa7e)

- **本机跨端真实建连可行**:桌面 Chromium(房主)↔ 模拟器 WebView(客人,CDP 直连)经配对码三步完成真实 WebRTC 建连——ICE 跨模拟器 slirp NAT 实测可达(客人出向 binding 到房主原始 LAN 候选,回程经 NAT 映射收口);房主侧 `--disable-features=WebRtcHideLocalIpsWithMdns` 吐原始 IP 候选(mDNS .local 在模拟器 DNS 不可解析)。**两台真机仍是 #79 的人类环节**,此法只替代「壳内建连」的自动化验证。
- **壳内实测结论**:frame 下行 → 客人屏对方区(「● 房主 0 空闲」)+ 远端房主角色渲染在钓位;房主蓄力 → 客人屏状态签「空闲→垂钓中→空闲」实时翻;客人模式/重开入口灰化;secure context ✓。
- **无头驾驶技巧**:①模拟器 WebView CDP 桥 = `adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>`(`/proc/net/unix` 的 `@` 前缀要剥掉;转发失效先重绑);②playwright `connectOverCDP` 对 Android WebView 握手挂起 → 用裸 CDP WebSocket(node 内置)+ Runtime.evaluate;③合成按键 = `window.dispatchEvent(new KeyboardEvent('keydown',{code}))`(keys Set 在 window 监听,吃合成事件);④**闭环走位**:读 `starryhook:player-position` 存档拿真实坐标逐步修正,盲走不可靠(直行 y=72 撞房体、沿 y=248 西行撞 (392,248) deco,西岸钓位 (408,248) 正路 = 泥路 y≈212 右行再直下);⑤客人粘贴 offer 后**要点「连接」才生成 answer**(状态行文案即提示)。
- 冒烟脚本 `/tmp/starryhook-79-pair/pair.mjs`(不入库);构建三拍自最终树复产 APK 12MB。

## 安卓热启动(live-reload)排查备忘(2026-12-09,票 #65/#79 回写延伸)

- **`cap run -l` 不起任何 HTTP 服务器**(读 CLI `dist/tasks/run.js` 定谳):它只把
  `server.url` 注入壳配置并打印提示行,dev 服务必须自己起。默认 URL = 局域网 IP:3000,
  谁在监听谁应答——本机曾因 api-platform 常驻 `:3000` 导致壳内加载出别人的页面。
- **正解**(已固化 `scripts/android.sh hot`):自己起 `vite --host 127.0.0.1 --port 4175`
  → `adb reverse tcp:4175 tcp:4175` → `cap run android -l --host localhost --port 4175
  --forwardPorts 4175:4175 --target-name "Medium Phone API 36.1"`。
- 三个连带坑:①vite 默认 host `localhost` 在 macOS 被 node 解析成 ::1(仅 IPv6),
  而 adb reverse 拨 127.0.0.1 → 隧道到宿主侧扑空,必须显式 127.0.0.1;②localhost
  URL 天然安全上下文,热更模式里双人联机也可测;③`--target-name` 用**显示名**
  「Medium Phone API 36.1」(非 AVD id),可跳过交互式设备选择。

## #82 iOS 壳实施结果回写(2026-12-10,ios-shell@a272093,并入 shell-ios-desktop)

- **iOS 壳内 Pixi 素材全挂的根因**(与安卓四坑同级的必留痕):Pixi 的
  `path.isUrl` 只认 `/^https?:/`,自定义 scheme `capacitor://` 判假 →
  `rootname` 走 `getProtocol` 分支**丢 host** → 根相对 `/sprites/x.png` 被
  `toAbsolute` 解析成 `capacitor://sprites/x.png`(无 host),fetch 全数
  `TypeError: Load failed`,且因并发表现为「每次挂不同的文件」。**web(http/https)
  与安卓壳(androidScheme https)天然免疫**。正解(已固化 `src/render/textures.ts`
  单点):自定义 scheme 下给 `Assets.load` 喂全量 URL(`${location.origin}${path}`,
  isAbsolute 判真原样透传)+ `Assets.init({ preferences: { preferWorkers: false } })`
  双保险(worker 内 fetch capacitor:// 不可路由;preferences 必须随 init 走——
  解析器注册发生在 init 期,模块顶层 setPreferences 先于注册执行会被吞掉,实测定谳)。
- **构建三拍**:`pnpm build → cap sync ios → xcodebuild -scheme App -sdk
  iphonesimulator`(已固化 `scripts/ios.sh` build)。坑:必须先 cap sync——SPM 壳
  资源拷贝在 sync 期落位,直接 xcodebuild 报 "public/capacitor.config.json
  couldn't be opened" 且 Ld 挂。原生依赖走 SPM(`cap add ios --packagemanager
  SPM`),免 CocoaPods 仓库抖动;JBR/gradle 依赖在 iOS 侧不存在。
- **热启动**:iOS 模拟器与本机共享网络栈,`cap run ios -l` 注入 `http://localhost:4175`
  **无需 adb reverse 隧道**(安卓坑⑤不存在);vite 照旧自起(host 127.0.0.1 钉死)。
  live reload 的 http 靠 Info.plist `NSAllowsLocalNetworking` 放行(仅本地回环,
  收窄于 NSAllowsArbitraryLoads)。HMR 端到端实测:改 `src/ui/hud.ts` 提示文案,
  模拟器内即时生效(vite page reload → webview)。**运维坑**:port 4175 被占时
  vite 会静默失败而 cap run 照常部署——壳内连上的是**别人/旧检出**的 dev 服务
  (上次安卓 hot 泄漏的 vite 孤儿进程,`lsof -nP -i :4175` 先清场再起)。
- **配置落位**:`cap add ios` 自带 appId com.starryhook.game;横屏锁 = Info.plist
  `UISupportedInterfaceOrientations` 仅 Landscape*(对齐安卓
  screenOrientation=landscape);`NSCameraUsageDescription`/`NSLocalNetworkUsageDescription`
  中文用途声明(扫码配对/本地联机,spec #69 §3.1/§8)。
- **冒烟**:iPhone 17 Pro(iOS 26.2 模拟器)安装/启动/渲染/横屏/HMR 全过,
  .app 14MB;截图在票 #82。**人类环节**:真机签名与冒烟(Xcode 签名团队/
  信任证书/同 Wi-Fi 联机)、GUI Simulator 或真机触控/手势细验(无头 simctl 无
  输入注入;触控层 UI 已确认按 pointer:coarse 正确构造)。Windows/Linux 桌面
  打包归 #83 后续 CI。

## #83 桌面壳(Tauri v2)实施结果回写(2026-12-10,desktop-shell@6d11318,并入 shell-ios-desktop)

- **Pixi isUrl 根因(#82)跨 scheme 通用**:`tauri://` 自定义协议(WKURLSchemeHandler,
  release 内嵌 frontendDist)与 capacitor:// 同病同治——#82 的 assetUrl
  (自定义 scheme 下喂全量 URL)对两端一次性生效,无桌面侧专属补丁。
- **无头验证技巧**(锁屏/Mac 不可视时):main.ts 临时探针
  `main().then(() => fetch('http://127.0.0.1:9911/boot?proto='+location.protocol))`
  + 本地 node 监听器收请求——release 壳实收 `proto=tauri:&ok=1` 证明 webview
  建窗、内嵌页加载、全部素材解码通过;dev 循环同法收 `proto=http:&ok=1`,
  改 hud.ts 后探针再触发 = HMR 端到端。探针已删,手法留痕备复用。
- **三拍差异与理由**:desktop.sh build/hot 不自管 vite——Tauri 把 web 构建
  (beforeBuildCommand)与 dev 服务(beforeDevCommand)收编进自己管线,子进程
  生命周期退出即收摊,脚本无需 trap;端口 4175 + host 127.0.0.1 钉端口纪律延续。
- **配置落位**:identifier com.starryhook.game(与 Capacitor appId 一致);
  窗口 1024x576 min 640x360 居中(游戏 16:9);CSP null(纯前端无 IPC,默认拒绝面
  已最小);图标 tauri icon 自 assets/logo.svg(仍占位);tauri-plugin-log 仅 debug。
- **冒烟**:release .app 17.5MB / .dmg 10.4MB;tauri dev 增量编译快(共享缓存)。
  **人类环节**:锁屏下 macOS 窗口视觉细验(截图被锁屏挡,进程/探针已证)、
  公证与签名(Apple Developer)、Windows/Linux 交叉构建(CI 环节)。
- **锁屏运维注意**:screencapture 全黑 ≠ 应用故障,先 `caffeinate -u -t 3` 唤醒
  再截;若机器锁着,视觉验证转人工(见上)。
