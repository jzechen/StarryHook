import { describe, expect, it } from 'vitest'
import {
  JOYSTICK_POS_KEY,
  JOYSTICK_SIZE_PX,
  clampJoystickPlacement,
  isDoubleTap,
  parseJoystickPlacement,
} from './joystickPlacement'

/**
 * 摇杆位置自定义(票 #78,spec #69 §6):自由拖拽改位 + 双击复位默认左下;
 * 位置存设备本地键(与外观偏好同款待遇——设备本地非世界态,客人也可持久,
 * 不违零落档)。键名沿 `starryhook:*` 既有命名族。
 */
describe('摇杆位置持久化 joystickPlacement(票 #78 spec §6)', () => {
  it('设备本地键名 = starryhook:joystick-pos(单源常量,#79 真机验收按此查 localStorage)', () => {
    expect(JOYSTICK_POS_KEY).toBe('starryhook:joystick-pos')
  })

  it('座尺寸 128px(原型验证值:座 128 / 摇帽 54)', () => {
    expect(JOYSTICK_SIZE_PX).toBe(128)
  })

  describe('parseJoystickPlacement(损坏快照降级,沿 kv 先例)', () => {
    it('合法 {x,y} 数值快照原样读回', () => {
      expect(parseJoystickPlacement('{"x":120.5,"y":300}')).toEqual({ x: 120.5, y: 300 })
    })

    it('空串/null → null(无自定义 = 默认左下)', () => {
      expect(parseJoystickPlacement(null)).toBeNull()
      expect(parseJoystickPlacement('')).toBeNull()
    })

    it('坏 JSON / 缺字段 / 非数值 / NaN / Infinity → null(整份丢弃不部分采用)', () => {
      expect(parseJoystickPlacement('not json')).toBeNull()
      expect(parseJoystickPlacement('{"x":1}')).toBeNull()
      expect(parseJoystickPlacement('{"x":"1","y":2}')).toBeNull()
      expect(parseJoystickPlacement('{"x":NaN,"y":2}')).toBeNull()
      expect(parseJoystickPlacement('{"x":1,"y":Infinity}')).toBeNull()
      expect(parseJoystickPlacement('[1,2]')).toBeNull()
    })
  })

  describe('clampJoystickPlacement(整座留在视口内:旋转/缩放后不越界)', () => {
    const SIZE = 128

    it('视口内的位置原样保留', () => {
      expect(clampJoystickPlacement(400, 200, 800, 450)).toEqual({ x: 400, y: 200 })
    })

    it('拖出左/上边缘:座边缘贴回视口内(中心 ≥ 半座)', () => {
      expect(clampJoystickPlacement(10, 10, 800, 450)).toEqual({ x: SIZE / 2, y: SIZE / 2 })
    })

    it('拖出右/下边缘:座边缘贴回视口内(中心 ≤ 视口 − 半座)', () => {
      expect(clampJoystickPlacement(790, 440, 800, 450)).toEqual({ x: 800 - SIZE / 2, y: 450 - SIZE / 2 })
    })

    it('视口比座还小:钳到视口中心(不抛错、不出负)', () => {
      expect(clampJoystickPlacement(50, 50, 100, 80)).toEqual({ x: 50, y: 40 })
    })
  })

  describe('isDoubleTap(双击复位判定:同点连续两击)', () => {
    const GAP = 300

    it('间隔 ≤ 300ms 算双击', () => {
      expect(isDoubleTap(1000, 1300, GAP)).toBe(true)
      expect(isDoubleTap(1000, 1299.9, GAP)).toBe(true)
    })

    it('间隔 > 300ms 不算(双击窗口外是两次独立点按)', () => {
      expect(isDoubleTap(1000, 1300.1, GAP)).toBe(false)
    })

    it('无上一次点按(null)/时间倒流(时钟回拨)都不算双击', () => {
      expect(isDoubleTap(null, 1300, GAP)).toBe(false)
      expect(isDoubleTap(2000, 1000, GAP)).toBe(false)
    })
  })
})
