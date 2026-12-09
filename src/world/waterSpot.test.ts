import { describe, expect, it } from 'vitest'
import { waterEdgeSpot, WATER_SPOT_RADIUS_TILES } from './waterSpot'
import { WORLD_MAPS } from './maps'
import type { MapId } from '../core/types'

/**
 * 水边即钓点(UX 改进):脚部点近水即通用钓位;命名钓位优先级在组合根/客人
 * 查询侧,本模块只钉兜底钓位本身的几何与水域推导。
 * 地图用真实三图(WORLD_MAPS 单源),近/远水样点从水 cell 数据现推,不脆断。
 */

/** 图内离所有水 cell 最远的格点(中心采样;无水图返回 null) */
function farthestPointFromWater(map: (typeof WORLD_MAPS)[MapId]): { x: number; y: number; d: number } | null {
  let best: { x: number; y: number; d: number } | null = null
  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      const x = tx * map.tileWidth + map.tileWidth / 2
      const y = ty * map.tileWidth + map.tileWidth / 2
      let d = Infinity
      for (let sy = 0; sy < map.height; sy++) {
        for (let sx = 0; sx < map.width; sx++) {
          if (map.water[sy * map.width + sx] === 0) continue
          const dx = Math.max(sx * map.tileWidth - x, 0, x - (sx + 1) * map.tileWidth)
          const dy = Math.max(sy * map.tileWidth - y, 0, y - (sy + 1) * map.tileWidth)
          d = Math.min(d, Math.hypot(dx, dy))
        }
      }
      if (d !== Infinity && (best === null || d > best.d)) best = { x, y, d }
    }
  }
  return best
}

/** 任一水 cell 的中心点(有水图必有) */
function waterCellCenter(map: (typeof WORLD_MAPS)[MapId]): { x: number; y: number } {
  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      if (map.water[ty * map.width + tx] !== 0) {
        return { x: tx * map.tileWidth + map.tileWidth / 2, y: ty * map.tileWidth + map.tileWidth / 2 }
      }
    }
  }
  throw new Error('测试前提失败:图内无水 cell')
}

describe('waterEdgeSpot:水边即钓点', () => {
  it('水 cell 内(距离 0)→ 通用钓位,水域 = deriveWaterArea 单源(图级映射)', () => {
    const expectedArea = { village: 'pond', river: 'river', lake: 'lake' } as const
    for (const mapId of ['village', 'river', 'lake'] as const) {
      const map = WORLD_MAPS[mapId]
      const { x, y } = waterCellCenter(map)
      const spot = waterEdgeSpot(map, mapId, x, y)
      expect(spot).not.toBeNull()
      expect(spot!.kind).toBe('spot')
      expect(spot!.name).toBe('水边')
      expect(spot!.area).toBe(expectedArea[mapId])
      expect(spot!.x).toBe(x)
      expect(spot!.y).toBe(y)
      expect(spot!.radiusPx).toBe(WATER_SPOT_RADIUS_TILES * map.tileWidth)
    }
  })

  it('判定半径与交互点默认触发半径同口径(1.5 tile)', () => {
    expect(WATER_SPOT_RADIUS_TILES).toBe(1.5)
  })

  it('图内离水最远的格点(超判定半径)→ null(不放出通用钓位)', () => {
    for (const mapId of ['village', 'river', 'lake'] as const) {
      const map = WORLD_MAPS[mapId]
      const far = farthestPointFromWater(map)
      if (far === null) continue // 无水图:waterCellCenter 前提已另行兜底
      const spot = waterEdgeSpot(map, mapId, far.x, far.y)
      if (far.d > WATER_SPOT_RADIUS_TILES * map.tileWidth) expect(spot).toBeNull()
    }
  })
})
