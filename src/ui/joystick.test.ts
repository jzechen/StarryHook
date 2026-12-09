import { describe, expect, it } from 'vitest'
import { JOY_DEAD_PX, JOY_TRAVEL_PX, joystickDirection } from './joystick'

/**
 * 虚拟摇杆几何(票 #78,spec #69 §6):固定座 + 方向分量(核心恒速,方向归一)。
 * 参数基线 = 原型验证值平移(prototype/touch-schemes 的 JOY_DEAD=10 / JOY_MAX=44,
 * 只取参数不搬实现);斜向 = 纯方向归一(笔记 #34 结论:宽高比折算已废,
 * UpdateInput 契约 = 「已归一化方向分量」)。
 *
 * 独立字面量钉死:死区 10px / 最大行程 44px 是票面验收数字,改任何一侧都会被抓住。
 */
const DEAD = 10
const TRAVEL = 44

describe('虚拟摇杆几何 joystickDirection(票 #78 spec §6)', () => {
  it('参数基线:死区 10px、最大行程 44px(原型验证值,字面量钉死)', () => {
    expect(JOY_DEAD_PX).toBe(DEAD)
    expect(JOY_TRAVEL_PX).toBe(TRAVEL)
  })

  it('死区内(< 10px)无方向分量,摇帽归中', () => {
    expect(joystickDirection(100, 100, 105, 100)).toEqual({ dx: 0, dy: 0, knobX: 0, knobY: 0 })
    expect(joystickDirection(100, 100, 100, 109.9)).toEqual({ dx: 0, dy: 0, knobX: 0, knobY: 0 })
  })

  it('恰在死区边界(10px)仍视为死区(无方向)', () => {
    expect(joystickDirection(100, 100, 110, 100)).toEqual({ dx: 0, dy: 0, knobX: 0, knobY: 0 })
  })

  it('超出死区即出方向:正东 = (1, 0)', () => {
    const d = joystickDirection(100, 100, 111, 100)
    expect(d.dx).toBeCloseTo(1, 10)
    expect(d.dy).toBeCloseTo(0, 10)
  })

  it('斜向 = 纯方向归一(无宽高比折算):45° 给 (0.7071, 0.7071),合向量恒 1', () => {
    const d = joystickDirection(100, 100, 130, 130)
    expect(d.dx).toBeCloseTo(Math.SQRT1_2, 10)
    expect(d.dy).toBeCloseTo(Math.SQRT1_2, 10)
    expect(Math.hypot(d.dx, d.dy)).toBeCloseTo(1, 10)
  })

  it('任意角度方向分量都是单位向量(方向只管方向,速度核心恒定)', () => {
    for (const [px, py] of [
      [160, 100],
      [100, 40],
      [141, 159],
      [70, 130],
      [150, 150],
    ] as const) {
      const d = joystickDirection(100, 100, px, py)
      expect(Math.hypot(d.dx, d.dy)).toBeCloseTo(1, 10)
    }
  })

  it('摇帽行程钳制在 44px:推到底摇帽停在最大行程,方向不变', () => {
    const d = joystickDirection(100, 100, 300, 100)
    expect(d.dx).toBeCloseTo(1, 10)
    expect(d.knobX).toBe(TRAVEL)
    expect(d.knobY).toBeCloseTo(0, 10)
  })

  it('行程内摇帽跟手:位移原样(不超过 44px 不钳)', () => {
    const d = joystickDirection(100, 100, 130, 100)
    expect(d.knobX).toBeCloseTo(30, 10)
    expect(d.knobY).toBeCloseTo(0, 10)
  })

  it('斜向推满:摇帽沿方向钳在 44px(3-4-5 三角验证)', () => {
    // 指针在 (124, 132):偏移 (24, 32),长度 40(3-4-5),方向 (0.6, 0.8)
    const d = joystickDirection(100, 100, 124, 132)
    expect(d.dx).toBeCloseTo(0.6, 10)
    expect(d.dy).toBeCloseTo(0.8, 10)
    expect(d.knobX).toBeCloseTo(24, 10) // 40 < 44,不钳
    expect(d.knobY).toBeCloseTo(32, 10)
    // 推到 (220, 260):偏移 (120, 160),长度 200,方向同;摇帽 = 方向 × 44
    const far = joystickDirection(100, 100, 220, 260)
    expect(far.dx).toBeCloseTo(0.6, 10)
    expect(far.dy).toBeCloseTo(0.8, 10)
    expect(far.knobX).toBeCloseTo(26.4, 10) // 0.6 × 44
    expect(far.knobY).toBeCloseTo(35.2, 10) // 0.8 × 44
  })

  it('指针 = 座中心(零位移)按死区处理,不出 NaN', () => {
    expect(joystickDirection(100, 100, 100, 100)).toEqual({ dx: 0, dy: 0, knobX: 0, knobY: 0 })
  })
})
