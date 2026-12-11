import type { WorldMapData } from './worldMap'
import { waterAimPoint } from './waterDistance'

/**
 * 浮标落点(水边即钓点后的落点几何,2026-12-11 实机缺陷修复):
 * 旧口径(渲染层内联)= 抛点向「水域包围盒中心」插值(k = 0.3 + 0.5·力度)——
 * 包围盒中心是固定锚,岸边任何位置、任何力度,浮标都落向同一片区域(观感
 * 「抛竿位置仍在固定钓点」);窄水面上还会朝中心飞越陆地。
 *
 * 新口径 = 抛点 → 最近水边(waterAimPoint,持竿朝向同一几何)的方向入水,
 * 力度只决定入水纵深;从瞄准点沿射线 2px 步进,只接受仍属水 cell 的落点——
 * 窄河满力不越对岸。无最近水边(人在水内/无水)回退旧插值兜底,行为不劣化。
 *
 * 纯函数,渲染层(本机浮标与远端客人浮标)共用;主逻辑不触 PixiJS。
 */

/** 满力额外入水纵深(像素;3 tiles):力度从 0 到 1 的纵深增量 */
export const BOBBER_REACH_PX = 48

/** 轻抛最小入水纵深(像素):再轻也要落进水里,浮标可见 */
export const BOBBER_MIN_DEPTH_PX = 6

/** 射线步进(像素):入水方向的取样粒度(≤ 半 tile,钳岸误差一格以内) */
const STEP_PX = 2

/** 世界像素点是否落在水 cell 内(越界 = 非水) */
function waterAtPoint(map: WorldMapData, px: number, py: number): boolean {
  const tx = Math.floor(px / map.tileWidth)
  const ty = Math.floor(py / map.tileWidth)
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false
  return map.water[ty * map.width + tx] !== 0
}

/** 兜底:旧「包围盒中心插值」口径(原渲染层内联式,逐位保留) */
function legacyRectCenterLanding(
  map: WorldMapData,
  castX: number,
  castY: number,
  power: number,
): { x: number; y: number } {
  const wr = map.waterRectPx
  const k = 0.3 + 0.5 * power
  const inset = 8
  const x = Math.max(wr.x + inset, Math.min(wr.x + wr.width - inset, castX + (wr.x + wr.width / 2 - castX) * k))
  const y = Math.max(wr.y + inset, Math.min(wr.y + wr.height - inset, castY + (wr.y + wr.height / 2 - castY) * k))
  return { x, y }
}

/**
 * 抛点 (castX, castY) + 力度 power(0..1)→ 浮标落点(世界像素,恒在水内;
 * 无水可依时回退旧插值)。每竿一次,成本 = 步进次数(≤ 30 次 cell 查表)。
 */
export function bobberLandingPoint(
  map: WorldMapData,
  castX: number,
  castY: number,
  power: number,
): { x: number; y: number } {
  const aim = waterAimPoint(map, castX, castY)
  if (!aim) return legacyRectCenterLanding(map, castX, castY, power)
  const dx = aim.x - castX
  const dy = aim.y - castY
  const len = Math.hypot(dx, dy)
  // 瞄准点即抛点(零向量,理论不可达:aim 距 0 的 cell 被跳过)→ 原地入水兜底
  const ux = len > 0 ? dx / len : 0
  const uy = len > 0 ? dy / len : 1
  const depth = BOBBER_MIN_DEPTH_PX + Math.max(0, Math.min(1, power)) * BOBBER_REACH_PX
  let x = aim.x
  let y = aim.y
  for (let s = STEP_PX; s <= depth; s += STEP_PX) {
    const cx = aim.x + ux * s
    const cy = aim.y + uy * s
    if (!waterAtPoint(map, cx, cy)) break
    x = cx
    y = cy
  }
  return { x, y }
}
