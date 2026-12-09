import { describe, expect, it } from 'vitest'
import { computeViewportFit, LOGICAL_HEIGHT, LOGICAL_WIDTH } from './viewport'

describe('视口覆盖式 fit(接缝:纯函数)', () => {
  /** 期望值全部为独立字面量(手算/独立推得),不与实现共用公式 */
  const CASES: {
    name: string
    win: [number, number]
    scale: number
    offset: [number, number]
    size: [number, number]
  }[] = [
    { name: '标准 16:9 窗口 960×540:2x 满铺,零裁切', win: [960, 540], scale: 2, offset: [0, 0], size: [960, 540] },
    { name: '宽窗 1920×540:4x 铺满宽度,上下各裁 270', win: [1920, 540], scale: 4, offset: [0, -270], size: [1920, 1080] },
    { name: '21:9 超宽屏 2560×1080:5.333x 铺满宽度,上下各裁 180', win: [2560, 1080], scale: 2560 / 480, offset: [0, -180], size: [2560, 1440] },
    { name: '竖窗 540×960:3.556x 铺满高度,左右各裁 584', win: [540, 960], scale: 960 / 270, offset: [-584, 0], size: [480 * (960 / 270), 960] },
    { name: '16:10 窗 1280×800:2.963x 铺满高度,左右各裁 72', win: [1280, 800], scale: 800 / 270, offset: [-72, 0], size: [480 * (800 / 270), 800] },
    { name: '手机横屏 914×363(实机 Medium Phone API 36):1.904x 铺满,零留边', win: [914, 363], scale: 914 / 480, offset: [0, -76], size: [914, 270 * (914 / 480)] },
    { name: '差一个像素到 2x 的 959×539:分数铺满全窗', win: [959, 539], scale: 959 / 480, offset: [0, -1], size: [959, 270 * (959 / 480)] },
    { name: '恰好等于逻辑分辨率 480×270:1x 满铺', win: [480, 270], scale: 1, offset: [0, 0], size: [480, 270] },
    { name: '超大 4K 窗 3840×2160:8x 满铺', win: [3840, 2160], scale: 8, offset: [0, 0], size: [3840, 2160] },
    { name: '小于逻辑分辨率 320×200:降级钳 1x,居中负偏移(溢出裁切)', win: [320, 200], scale: 1, offset: [-80, -35], size: [480, 270] },
  ]

  for (const c of CASES) {
    it(c.name, () => {
      const fit = computeViewportFit(c.win[0], c.win[1], LOGICAL_WIDTH, LOGICAL_HEIGHT)
      expect(fit.scale).toBeCloseTo(c.scale, 10)
      expect(fit.offsetX).toBe(c.offset[0])
      expect(fit.offsetY).toBe(c.offset[1])
      expect(fit.width).toBeCloseTo(c.size[0], 10)
      expect(fit.height).toBeCloseTo(c.size[1], 10)
    })
  }

  it('极端小窗 1×1 不崩,仍钳 1x 且偏移取整', () => {
    const fit = computeViewportFit(1, 1, LOGICAL_WIDTH, LOGICAL_HEIGHT)
    expect(fit.scale).toBe(1)
    expect(fit.offsetX).toBe(-240)
    expect(fit.offsetY).toBe(-135)
    expect(fit.width).toBe(480)
    expect(fit.height).toBe(270)
  })

  it('降级红线:任意窗口,画布恒覆盖全窗(零留边)、保持 16:9 比例、倍数恒 >=1', () => {
    for (const [w, h] of [
      [0, 0], [7, 13], [100, 1000], [3000, 300], [639, 359], [479, 269], [914, 363], [1440, 899], [240, 135],
    ] as const) {
      const fit = computeViewportFit(w, h, LOGICAL_WIDTH, LOGICAL_HEIGHT)
      expect(fit.scale).toBeGreaterThanOrEqual(1)
      expect(Number.isFinite(fit.scale)).toBe(true)
      expect(Number.isInteger(fit.offsetX)).toBe(true)
      expect(Number.isInteger(fit.offsetY)).toBe(true)
      // 覆盖式:画布两维都 >= 窗口(溢出方向被窗口裁掉,零留边)
      expect(fit.width).toBeGreaterThanOrEqual(w)
      expect(fit.height).toBeGreaterThanOrEqual(h)
      // 比例保持:宽高比恒 16:9(永不拉伸)
      expect(fit.width / fit.height).toBeCloseTo(LOGICAL_WIDTH / LOGICAL_HEIGHT, 10)
    }
  })
})
