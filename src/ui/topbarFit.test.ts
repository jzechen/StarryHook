import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * 顶栏单行紧凑档回归(2026-12-09 实机缺陷):真机 Medium Phone API 36 的
 * WebView 视口宽 914 CSS px(dpr 2.625,物理 2400×954),紧凑档断点曾是
 * 900px——设备宽度恰好落在阈值之上,全部档位被跳过,顶栏以基础布局溢出
 * 47.9px,静音钮被裁出屏。断点阶梯已重排为 1024/800/680。
 *
 * 本测试钉住:阶梯最大断点必须 ≥ 914(实机宽度);断点收缩会让该宽度再次
 * 裸奔。CSS 无法在 vitest 内渲染,以「断点覆盖实机宽度」为最小接缝——不完美
 * (不测布局宽度本身),但能拦住本次这类「阈值低于设备」的回归。
 */

/** 实测视口宽(CSS px):Medium Phone API 36 模拟器,Android WebView */
const DEVICE_WIDTH_PX = 914

const css = readFileSync(fileURLToPath(new URL('../../index.html', import.meta.url)), 'utf8')

describe('顶栏紧凑档断点阶梯(topbarFit)', () => {
  const thresholds = [...css.matchAll(/@media \(max-width: (\d+)px\)/g)].map(m => Number(m[1]))
  it('index.html 存在紧凑档阶梯(≥2 档)', () => {
    expect(thresholds.length).toBeGreaterThanOrEqual(2)
  })
  it(`最大断点覆盖实机宽度 ${DEVICE_WIDTH_PX}px(阈值低于设备宽 = 档位全跳过回归)`, () => {
    const max = Math.max(...thresholds)
    expect(max).toBeGreaterThanOrEqual(DEVICE_WIDTH_PX)
  })
  it('阶梯单调递减(从宽到窄逐级收紧)', () => {
    for (let i = 1; i < thresholds.length; i++) {
      expect(thresholds[i]!).toBeLessThan(thresholds[i - 1]!)
    }
  })
})
