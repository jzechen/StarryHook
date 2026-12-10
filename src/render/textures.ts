import { Assets, Rectangle, Texture } from 'pixi.js'
import { FISH } from '../core/fishCatalog'
import type { Facing } from '../core/types'
import { FISH_FRAME_COUNT, FISH_FRAME_SIZE } from './fishAtlas'

/**
 * 场景纹理:素材文件 → 图集切片的唯一入口(ADR-0002 精灵化)。
 *
 * 素材来源与许可(全部 CC0,署名与派生规则详见 public/sprites/README.md):
 * - water-flow.png      OGA「Animated flowing water 2d 16x16」13 帧流水条(原样)
 * - shoreline-waves.png 派生自 OGA「16x16 Shoreline Wave Animation Tiles」BASE 行
 *                       8 帧(品红键色与泥土像素置透明,只留白色泡沫,旋转出四边贴图)
 * - grass.png           派生自 OGA「16x16 tileset: water, grass and sand」(1,0) 纯草块,整体压暗
 * - character.png       派生自 OGA「Character sprite + walk animation」ch003.png
 *                       (32x32 四向行走帧逐帧 2x2 不透明众数降采样为 16x16,
 *                       生成器 scripts/generate-character-sprite.mjs)
 * - tiny-town.png       Kenney「Tiny Town」packed 表(原样,票 #34):12 列 × 11 行,
 *                       行优先编号 tile_N = packed (N÷12, N%12)(调研留痕:票 #26)
 * - tiny-dungeon.png    Kenney「Tiny Dungeon」packed 表(原样,票 #41):同 12 列 × 11 行
 *                       行优先编号;本票只取宝箱两态帧(89 = 闭箱 / 90 = 开箱,见下)
 * - farmer.png          派生自 Kenney「Tiny Farm」packed 表 tile 0109(票 #49):
 *                       摊位农夫立绘,实底键出 + 剪影描边(规则见 public/sprites/README.md,
 *                       生成器 scripts/generate-farmer-sprite.mjs)
 * - scene-atlas.png     自绘浮标图集(scripts/generate-bobber-atlas.mjs 生成,无第三方版权)
 * - fish-atlas.png      自绘鱼精灵图集(scripts/generate-fish-atlas.mjs 生成,无第三方版权)
 *
 * 基线像素密度:16x16(spec #8 统一约定),480×270 = 30×17 tile。
 */

/** 逻辑分辨率下的 tile 边长(像素) */
export const TILE = 16

// iOS 壳(WKWebView)环境适配(票 #82 实测定谳):Pixi 的 path 工具 isUrl 只认
// http(s)(/lib/utils/path.js),自定义 scheme(capacitor://)下 isUrl 判假,
// rootname 走 getProtocol 分支丢掉 host——根相对路径 /sprites/x.png 被 toAbsolute
// 解析成 capacitor://sprites/x.png(无 host),fetch 全数 TypeError: Load failed,
// 且因并发表现为「每次挂不同的文件」。web(http/https)与安卓壳(androidScheme
// https)不受影响。正解 = 自定义 scheme 下给 Assets 喂全量 URL(isAbsolute 判真,
// 原样透传);另关 preferWorkers(worker 内 fetch capacitor:// 不可路由,双保险)。
// 实现注记:preferences 必须进 Assets.init(解析器注册发生在 init 期,模块顶层
// setPreferences 先于注册执行会被吞掉,#82 实测定谳)。textures.ts 是全仓唯一的
// Assets 消费方,故用模块旗标自管 init 恰好一次。
const CUSTOM_SCHEME = typeof location !== 'undefined' && location.protocol !== 'http:' && location.protocol !== 'https:'

/** 根相对素材路径 → Assets.load 可用 URL(自定义 scheme 下补全量,web/安卓原样) */
function assetUrl(path: string): string {
  return CUSTOM_SCHEME ? `${location.origin}${path}` : path
}

let assetsInitialized: Promise<void> | null = null

/** 首次加载前初始化 Pixi Assets(iOS 自定义 scheme 下关 worker,见上注) */
function initAssets(): Promise<void> {
  assetsInitialized ||= (async () => {
    await Assets.init(CUSTOM_SCHEME ? { preferences: { preferWorkers: false } } : {})
  })()
  return assetsInitialized
}

/** 流水条帧数(water-flow.png 208×16) */
export const WATER_FRAME_COUNT = 13
/** 岸线波纹帧数(shoreline-waves.png 单边 8 帧) */
export const WAVE_FRAME_COUNT = 8
/** 角色每向帧数(character.png 每向 4 帧,帧 0 = 待机) */
export const PLAYER_FRAME_COUNT = 4
/** Kenney Tiny Town packed 表列数(village.json tileset 契约同源,票 #34) */
export const TOWN_COLUMNS = 12
/** Kenney Tiny Town packed 表 tile 总数(12 列 × 11 行) */
export const TOWN_TILE_COUNT = 132
/** Kenney Tiny Dungeon 宝箱闭箱帧(tile id,行优先 packed 编号,票 #41) */
export const CHEST_TILE_CLOSED = 89
/** Kenney Tiny Dungeon 宝箱开箱帧(盖板掀起 = 空箱外观,票 #41) */
export const CHEST_TILE_OPEN = 90
/** 鱼精灵每鱼帧数(fish-atlas.png,帧 0 = 常态 / 帧 1 = 游动) */
export { FISH_FRAME_COUNT } from './fishAtlas'

/** 角色朝向(核心状态,票 #35 迁至 core/types;此处沿用其行序契约:下/上/左/右) */
export type { Facing }
/** 岸线波纹贴边(shoreline-waves.png 行序:上/右/下/左,土侧朝外) */
export type WaveEdge = 'top' | 'right' | 'bottom' | 'left'

export interface SceneTextures {
  /** 池水流动帧(按周期轮换 = 流水动画) */
  waterFrames: Texture[]
  /**
   * OGA 草块(press 暗化派生):pondScene 时代的整屏基底;世界场景(票 #34)
   * 改用 townTiles[0] Kenney 平草后暂无消费方,素材与切片保留(派生管线不删,
   * 票 #42 主题化/调色复检可能复用)。
   */
  grassTile: Texture
  /** 岸线波纹:每条边一组泡沫动画帧 */
  waveFrames: Record<WaveEdge, Texture[]>
  /** 角色:每向一组行走帧(帧 0 = 待机) */
  playerFrames: Record<Facing, Texture[]>
  /** Kenney Tiny Town packed 表切片(下标 = tile id,行优先;世界地图渲染用,票 #34) */
  townTiles: Texture[]
  /** 宝箱两态帧(票 #41,spec §4.5):闭箱 / 开箱(空箱外观),由已开态切换 */
  chestFrames: { closed: Texture; open: Texture }
  /** 摊位农夫立绘(票 #49):Tiny Farm tile 0109 派生件,16×16 透明底,朝下 */
  farmerStand: Texture
  /** 浮标:单个精灵贴图 */
  bobber: Texture
  /** 鱼精灵:每种鱼 2 帧游动动画(帧 0 = 常态),按鱼种 id 取用(票 #53 行序契约) */
  fishFrames: Record<string, Texture[]>
}

/** 从纹理源切出单帧 */
function slice(source: Texture['source'], frame: Rectangle): Texture {
  return new Texture({ source, frame })
}

/** 横向条带切片:单行 count 帧,每帧 frameW×frameH */
function sliceStrip(source: Texture['source'], count: number, frameW: number, frameH: number): Texture[] {
  return Array.from({ length: count }, (_, i) => slice(source, new Rectangle(i * frameW, 0, frameW, frameH)))
}

/** 网格切片:rows 行 × 每行 count 帧,行序自上而下 */
function sliceGrid(
  source: Texture['source'],
  rows: number,
  count: number,
  frameW: number,
  frameH: number,
): Texture[][] {
  return Array.from({ length: rows }, (_, r) =>
    Array.from({ length: count }, (_, c) =>
      slice(source, new Rectangle(c * frameW, r * frameH, frameW, frameH)),
    ),
  )
}

/**
 * 图集行序契约断言:行缺失 = 图集行数与行序表失配(素材再生成与行序表脱节),
 * 加载期即抛错挡在启动,而不是渲染期错帧/取 undefined(先例:fishRows[index]!)。
 */
function atlasRow(rows: Texture[][], index: number): Texture[] {
  const row = rows[index]
  if (row === undefined) throw new Error(`场景图集:第 ${index} 行缺失(图集与行序表失配)`)
  return row
}

/** packed 表 tile id → 帧矩形(12 列行优先:tile_N = (N÷12, N%12),票 #26 编号表) */
function chestFrame(tileId: number): Rectangle {
  return new Rectangle((tileId % 12) * TILE, Math.floor(tileId / 12) * TILE, TILE, TILE)
}

/** 加载并切片全部场景素材;main 启动时 await 一次,把结果注入场景(WorldScene) */
export async function loadSceneTextures(): Promise<SceneTextures> {
  // 解析器注册发生在 Assets.init 期,preferences 必须随 init 走(见文件头注记)
  await initAssets()
  const [flow, waveSheet, grass, chars, town, dungeon, farmer, props, fishAtlas] = await Promise.all([
    Assets.load<Texture>(assetUrl('/sprites/water-flow.png')),
    Assets.load<Texture>(assetUrl('/sprites/shoreline-waves.png')),
    Assets.load<Texture>(assetUrl('/sprites/grass.png')),
    Assets.load<Texture>(assetUrl('/sprites/character.png')),
    Assets.load<Texture>(assetUrl('/sprites/tiny-town.png')),
    Assets.load<Texture>(assetUrl('/sprites/tiny-dungeon.png')),
    Assets.load<Texture>(assetUrl('/sprites/farmer.png')),
    Assets.load<Texture>(assetUrl('/sprites/scene-atlas.png')),
    Assets.load<Texture>(assetUrl('/sprites/fish-atlas.png')),
  ])
  const waveRows = sliceGrid(waveSheet.source, 4, WAVE_FRAME_COUNT, TILE, TILE)
  const charRows = sliceGrid(chars.source, 4, PLAYER_FRAME_COUNT, TILE, TILE)
  // 鱼图集:行 = 鱼种(目录序,行序契约见 fishAtlas.ts),列 = 帧;
  // 按目录逐鱼取行,行数 = 目录长度(图集行数与之同步,生成管线契约测试钉定)
  const fishRows = sliceGrid(fishAtlas.source, FISH.length, FISH_FRAME_COUNT, FISH_FRAME_SIZE, FISH_FRAME_SIZE)
  const fishFrames = Object.fromEntries(FISH.map((fish, index) => [fish.id, fishRows[index]!]))
  return {
    waterFrames: sliceStrip(flow.source, WATER_FRAME_COUNT, TILE, TILE),
    grassTile: slice(grass.source, new Rectangle(0, 0, TILE, TILE)),
    // 行序与素材表一致:上/右/下/左(土侧朝外,泡沫朝水内)
    waveFrames: {
      top: atlasRow(waveRows, 0),
      right: atlasRow(waveRows, 1),
      bottom: atlasRow(waveRows, 2),
      left: atlasRow(waveRows, 3),
    },
    // 行序与素材表一致:下/上/左/右
    playerFrames: {
      down: atlasRow(charRows, 0),
      up: atlasRow(charRows, 1),
      left: atlasRow(charRows, 2),
      right: atlasRow(charRows, 3),
    },
    // Kenney packed 表:12 列 × 11 行行优先切片,下标 = tile id(地图 gid − firstGid)
    townTiles: sliceGrid(town.source, TOWN_TILE_COUNT / TOWN_COLUMNS, TOWN_COLUMNS, TILE, TILE).flat(),
    // 宝箱两态帧(票 #41):Tiny Dungeon packed 表按同一 12 列行优先编号取格
    chestFrames: {
      closed: slice(dungeon.source, chestFrame(CHEST_TILE_CLOSED)),
      open: slice(dungeon.source, chestFrame(CHEST_TILE_OPEN)),
    },
    // 摊位农夫立绘(票 #49):Tiny Farm tile 0109 派生件(生成器产物,整贴即帧)
    farmerStand: slice(farmer.source, new Rectangle(0, 0, TILE, TILE)),
    bobber: slice(props.source, new Rectangle(0, 0, TILE, TILE)),
    fishFrames,
  }
}
