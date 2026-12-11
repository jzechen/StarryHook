import { describe, expect, it } from 'vitest'
import { BOBBER_MIN_DEPTH_PX, BOBBER_REACH_PX, bobberLandingPoint } from './bobberLanding'
import type { WorldMapData } from './worldMap'

/**
 * 浮标落点(水边即钓点后的落点几何,2026-12-11 实机缺陷):
 * 旧口径 = 抛点向「水域包围盒中心」插值——岸边任何位置、任何力度,浮标都
 * 落向同一个包围盒中心附近的固定区域(实机观感「抛竿位置仍在固定钓点」)。
 * 新口径 = 抛点 → 最近水边(waterAimPoint 同一几何)方向入水,力度决定纵深,
 * 射线步进保证落点恒在水内(窄河不越岸)。
 *
 * 夹具:手工 WorldMapData(期望值全部独立手算,不与实现共用公式)。
 */

const TILE = 16

/** 空白底图(water 可变副本,供夹具写水格) */
function blankMap(w: number, h: number): WorldMapData {
  const cells = w * h
  return {
    width: w,
    height: h,
    tileWidth: TILE,
    widthPx: w * TILE,
    heightPx: h * TILE,
    ground: new Array(cells).fill(1),
    water: new Array<number>(cells).fill(0),
    deco: new Array(cells).fill(0),
    tileset: { image: 'test.png', columns: 1, tileCount: 1, firstGid: 1 },
    blocked: new Uint8Array(cells),
    spawn: { x: 8, y: 8 },
    waterRectPx: { x: 0, y: 0, width: 0, height: 0 },
    objects: [],
  }
}

/** 竖河:x ∈ [rx, rx+rw) 列为水,水包围盒由调用方按夹具手填 */
function riverMap(w: number, h: number, rx: number, rw: number): WorldMapData {
  const map = blankMap(w, h)
  const water = map.water as number[]
  for (let y = 0; y < h; y++)
    for (let x = rx; x < rx + rw; x++) water[y * w + x] = 7
  map.waterRectPx = { x: rx * TILE, y: 0, width: rw * TILE, height: h * TILE }
  return map
}

/** 世界像素点落在水 cell 内(测试侧独立实现,不 import 实现侧助手) */
function inWater(map: WorldMapData, px: number, py: number): boolean {
  const tx = Math.floor(px / TILE)
  const ty = Math.floor(py / TILE)
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false
  return map.water[ty * map.width + tx] !== 0
}

describe('bobberLandingPoint(接缝:抛点+力度 → 水内落点)', () => {
  // 竖河 20×12,水列 x=10..12(x ∈ [160, 208) px)
  const map = riverMap(20, 12, 10, 3)
  // 玩家站河西岸:tile (9, 5) 中央 = (152, 88);最近水边 = (160, 88),距 8px
  const CAST = { x: 152, y: 88 }

  it('轻抛(power 0)落点在水内、贴近最近水边(不再飞向包围盒中心)', () => {
    const p = bobberLandingPoint(map, CAST.x, CAST.y, 0)
    expect(inWater(map, p.x, p.y)).toBe(true)
    // 最近水边 x=160,轻抛入水纵深 = MIN_DEPTH,落点横坐标 = 160 + MIN
    expect(p.x).toBe(160 + BOBBER_MIN_DEPTH_PX)
    expect(p.y).toBe(88) // 方向沿「人 → 水边」,纵向不动
  })

  it('满力(power 1)入水更深,但射线步进保证不越出窄河对岸', () => {
    const p = bobberLandingPoint(map, CAST.x, CAST.y, 1)
    expect(inWater(map, p.x, p.y)).toBe(true)
    // 河东岸在 x=208,满力纵深 54px 的名义落点 214 越岸,须被钳在水内
    expect(p.x).toBeLessThan(208)
    expect(p.x).toBeGreaterThan(190) // 且确实深入(半河宽以上)
  })

  it('力度单调:power 越大离抛点越远(同方向)', () => {
    const d = (power: number): number => {
      const p = bobberLandingPoint(map, CAST.x, CAST.y, power)
      return Math.hypot(p.x - CAST.x, p.y - CAST.y)
    }
    expect(d(0)).toBeLessThan(d(0.5))
    expect(d(0.5)).toBeLessThan(d(1))
  })

  it('方向沿「人 → 最近水边」,不朝水域包围盒中心(南岸向北入水)', () => {
    // 横塘:y=5..6 行为水,玩家站南岸 tile (10, 7) 中央 = (168, 120)
    const pond = blankMap(20, 12)
    for (let y = 5; y <= 6; y++)
      for (let x = 0; x < 20; x++) (pond.water as number[])[y * 20 + x] = 7
    pond.waterRectPx = { x: 0, y: 5 * TILE, width: 20 * TILE, height: 2 * TILE }
    const p = bobberLandingPoint(pond, 168, 120, 0.5)
    expect(inWater(pond, p.x, p.y)).toBe(true)
    expect(p.y).toBeLessThan(120) //向北入水
    expect(p.x).toBe(168) //横向不动
    // 旧口径会朝塘包围盒中心 (160, 96) 插值,x 必然偏移;新口径不动
  })

  it('人在唯一水格内(格心外):贴身格质心作瞄准点,落点仍在水内', () => {
    // 唯一水格 = tile (1,1),人站在格内偏位 (20,26):质心 (24,24) ≠ 查询点
    // → 主路径,沿「人 → 质心」入水;单格纵深有限,步进钳在水内
    const pond = blankMap(3, 3);
    (pond.water as number[])[1 * 3 + 1] = 7
    pond.waterRectPx = { x: TILE, y: TILE, width: TILE, height: TILE }
    const p = bobberLandingPoint(pond, 20, 26, 0.5)
    expect(inWater(pond, p.x, p.y)).toBe(true)
  })

  it('无水域(防御路径)回退包围盒中心插值(旧口径兜底)', () => {
    // 全图无水:waterAimPoint 无解;水包围盒给规整值验证旧公式逐位保留
    const dry = blankMap(4, 4)
    dry.waterRectPx = { x: 0, y: 0, width: 4 * TILE, height: 4 * TILE }
    const p = bobberLandingPoint(dry, 32, 32, 0.5)
    // 旧公式:k = 0.55,抛点即盒心 (32,32) → 钳 inset 8px 后仍 (32,32)
    expect(p.x).toBe(32)
    expect(p.y).toBe(32)
  })

  it('纵深常量语义:轻抛贴岸、满力约 3.5 tile(REACH + MIN)', () => {
    expect(BOBBER_MIN_DEPTH_PX).toBeGreaterThan(0)
    expect(BOBBER_REACH_PX).toBe(48)
  })
})
