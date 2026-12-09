/**
 * 视口信箱数学(ADR-0002):固定逻辑分辨率 480×270,整数倍缩放 + 居中信箱。
 * 纯函数,不触碰 DOM / PixiJS;应用侧见 applyViewportToCanvas()。
 */

/** 逻辑分辨率:16:9,30×17 个 16x16 tile 天然铺满 */
export const LOGICAL_WIDTH = 480
export const LOGICAL_HEIGHT = 270

/** 视口适配结果:画布覆盖全窗(长边方向溢出裁切),偏移取整防缝隙 */
export interface ViewportFit {
  /** 缩放倍数(>=1;窗口再小也钳到 1x,见下) */
  scale: number
  /** 画布左/上偏移(覆盖式居中,溢出方向为负值,被窗口裁掉) */
  offsetX: number
  offsetY: number
  /** 画布 CSS 尺寸 = 逻辑尺寸 × scale */
  width: number
  height: number
}

/**
 * 由窗口尺寸计算缩放倍数与偏移(覆盖式裁切)。
 *
 * 缩放 = max(窗宽/逻辑宽, 窗高/逻辑高),保持比例、铺满全窗、**零留边**
 * (UX 改进,2026-12-09 实机验收定案:窗口长宽比 ≠ 16:9 时,长边方向对称
 * 溢出被窗口裁掉;相机跟随玩家,世界 960×416 大于视口,裁掉的只是单屏
 * 可见范围的边角。整数倍约束的修订史见 ADR-0002:先整数倍 → 分数倍信箱
 * → 覆盖式裁切)。
 *
 * 降级策略:窗口比逻辑分辨率还小时,rawScale < 1,钳到 1x——
 * 像素清晰优先,画布保持 480×270 居中,四周对称溢出被窗口裁掉。
 */
export function computeViewportFit(
  windowWidth: number,
  windowHeight: number,
  logicalWidth: number,
  logicalHeight: number,
): ViewportFit {
  const rawScale = Math.max(windowWidth / logicalWidth, windowHeight / logicalHeight)
  const scale = Math.max(1, rawScale)
  const width = logicalWidth * scale
  const height = logicalHeight * scale
  return {
    scale,
    offsetX: Math.floor((windowWidth - width) / 2),
    offsetY: Math.floor((windowHeight - height) / 2),
    width,
    height,
  }
}

/**
 * 把 fit 结果落到 canvas 的 CSS 上(整数倍缩放 + 居中信箱)。
 * DOM 侧副作用,不做单测(仓库既定约定);数学已由 computeViewportFit 锁定。
 * nearest-neighbor 采样由 index.html 的 image-rendering 提供,此处只管几何。
 */
export function applyViewportToCanvas(canvas: HTMLCanvasElement, windowWidth: number, windowHeight: number): void {
  const fit = computeViewportFit(windowWidth, windowHeight, LOGICAL_WIDTH, LOGICAL_HEIGHT)
  canvas.style.position = 'absolute'
  canvas.style.width = `${fit.width}px`
  canvas.style.height = `${fit.height}px`
  canvas.style.left = `${fit.offsetX}px`
  canvas.style.top = `${fit.offsetY}px`
}
