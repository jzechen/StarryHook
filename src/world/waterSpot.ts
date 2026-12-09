import type { MapId } from '../core/types'
import type { InteractionSpotDef } from './interactions'
import { deriveWaterArea } from './maps'
import type { WorldMapData } from './worldMap'
import { waterDistancePx } from './waterDistance'

/**
 * 水边即钓点(UX 改进):玩家脚部点附近有水即构成钓位,不再依赖地图物件层的
 * 固定钓位——水域边界处处可抛竿。
 *
 * 分工:命名钓位(spot 物件)在触发半径内时由调用方**优先**采用(保留钓位名
 * 与 spotMul 钓位微差,票 #38 机制不变);本模块只在其之外补一个无修饰的通用
 * 钓位。通用钓位坐标 = 玩家脚部点(浮签跟随人),所属水域 = deriveWaterArea
 * 单源推导(与 director 入图/客人竿 rebind 同缝)。
 *
 * 距离来源 = waterDistancePx(世界层距离唯一来源,近水水声同源);判定半径与
 * 交互点默认触发半径同口径(DEFAULT_RADIUS_TILES)。
 */

/** 水边钓位判定半径(tile;与交互点默认触发半径同口径) */
export const WATER_SPOT_RADIUS_TILES = 1.5

/** 通用钓位浮签名(命名钓位在范围内时不走此兜底) */
export const WATER_SPOT_NAME = '水边'

/**
 * 脚部点 (x, y) → 通用水边钓位;判定半径内无水返回 null(无水图恒 null)。
 * 每帧调用成本 = 逐水 cell 矩形距离(waterDistancePx,百级 cell,可忽略)。
 */
export function waterEdgeSpot(map: WorldMapData, mapId: MapId, x: number, y: number): InteractionSpotDef | null {
  const radiusPx = WATER_SPOT_RADIUS_TILES * map.tileWidth
  if (waterDistancePx(map, x, y) > radiusPx) return null
  return {
    kind: 'spot',
    name: WATER_SPOT_NAME,
    x,
    y,
    radiusPx,
    area: deriveWaterArea(mapId, x, y),
  }
}
