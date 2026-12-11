import type { WorldMapData } from './worldMap'

/**
 * 玩家脚部点到最近水域的距离(纯函数,票 #44):逐水 cell 取「点到 cell 矩形」
 * 的欧氏距离(矩形内 = 0),多 cell 取最近。距离的**唯一**世界层来源——
 * 近水水声(ambient-water)按此淡入淡出;渲染层/核心不各自再算一份。
 *
 * 无水图返回 Infinity(音量函数按静音兜底);每帧调用成本 = 水 cell 数次
 * 开方(百级,可忽略)。
 */
export function waterDistancePx(map: WorldMapData, x: number, y: number): number {
  const t = map.tileWidth
  let best = Infinity
  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      if (map.water[ty * map.width + tx] === 0) continue
      const dx = Math.max(tx * t - x, 0, x - (tx + 1) * t)
      const dy = Math.max(ty * t - y, 0, y - (ty + 1) * t)
      const d = Math.hypot(dx, dy)
      if (d < best) best = d
    }
  }
  return best
}

/**
 * 最近水 cell 的瞄准点(纯函数,票 #49):持竿「朝水」朝向的世界层参考点。
 * 与 waterDistancePx 同一「点到 cell 矩形」几何,但返回最近矩形的**钳制点**
 * ——持竿朝向由「人物 → 瞄准点」向量经 facingToward 量化,不用再各自算一份距离。
 *
 * 查询点贴身(距离 0)的水 cell(点在其矩形内或边上)不能直接作瞄准点
 * (零向量喂 facingToward 无解),但不该整体跳过:玩家**站在岸线上**恰是
 * 抛竿的常态姿势,跳过贴身格会瞄向侧邻格的钳制点(朝向横翻,2026-12-11
 * 实机缺陷)。规则:贴身 cell 的**质心**(各 cell 中心平均)即「入水方向」
 * 参考点,与查询点不同则采用;重合(如孤格格心站人)再退最近的他 cell
 * 钳制点;全无 → null,调用方保持当前朝向。
 *
 * 每帧成本 = 水 cell 数(百级)。
 */
export function waterAimPoint(map: WorldMapData, x: number, y: number): { x: number; y: number } | null {
  const t = map.tileWidth
  let best = Infinity
  let aim: { x: number; y: number } | null = null
  let touchedSumX = 0
  let touchedSumY = 0
  let touchedCount = 0
  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      if (map.water[ty * map.width + tx] === 0) continue
      const cx = Math.min(Math.max(x, tx * t), (tx + 1) * t)
      const cy = Math.min(Math.max(y, ty * t), (ty + 1) * t)
      const d = Math.hypot(cx - x, cy - y)
      if (d === 0) {
        touchedSumX += (tx + 0.5) * t
        touchedSumY += (ty + 0.5) * t
        touchedCount++
        continue
      }
      if (d < best) {
        best = d
        aim = { x: cx, y: cy }
      }
    }
  }
  if (touchedCount > 0) {
    const gx = touchedSumX / touchedCount
    const gy = touchedSumY / touchedCount
    // 质心与查询点重合(格心站人等退化位)不产生方向,退回他 cell 规则
    if (gx !== x || gy !== y) return { x: gx, y: gy }
  }
  return aim
}
