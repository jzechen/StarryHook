import { describe, expect, it } from 'vitest'
import { hueTint } from './hueTint'

/**
 * 色相 → tint 颜色(票 #72,spec §1.1 外观色相区分):客人角色精灵按外观
 * 色相着色(房主角色不 tint = 原色,双端同图可辨)。
 */
describe('hueTint(色相 → Pixi tint 整型色值)', () => {
  const channels = (rgb: number): { r: number; g: number; b: number } => ({
    r: (rgb >> 16) & 0xff,
    g: (rgb >> 8) & 0xff,
    b: rgb & 0xff,
  })

  it('红 0:R 通道最大;绿 120:G 通道最大;蓝 240:B 通道最大', () => {
    const red = channels(hueTint(0))
    const green = channels(hueTint(120))
    const blue = channels(hueTint(240))
    expect(red.r).toBeGreaterThan(red.g)
    expect(red.r).toBeGreaterThan(red.b)
    expect(green.g).toBeGreaterThan(green.r)
    expect(green.g).toBeGreaterThan(green.b)
    expect(blue.b).toBeGreaterThan(blue.r)
    expect(blue.b).toBeGreaterThan(blue.g)
  })

  it('色相主通道按 120° 步进轮转(40 = 偏橙,R 主导)', () => {
    const amber = channels(hueTint(40))
    expect(amber.r).toBeGreaterThan(amber.g)
    expect(amber.g).toBeGreaterThan(amber.b)
  })

  it('同色相幂等;任意输入落在合法域内', () => {
    expect(hueTint(120)).toBe(hueTint(120))
    for (const hue of [-720, -30, 0, 359, 360, 725, Number.NaN]) {
      const v = hueTint(hue)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(0xffffff)
      expect(Number.isInteger(v)).toBe(true)
    }
  })

  it('中间色相不塌成纯色(明度与饱和留出辨识度,非 0/非满通道)', () => {
    const cyan = channels(hueTint(180))
    expect(cyan.r).toBeGreaterThan(0)
    expect(cyan.r).toBeLessThan(255)
    expect(cyan.g).toBeGreaterThan(0)
    expect(cyan.b).toBeGreaterThan(0)
  })
})
