/**
 * 虚拟摇杆几何(票 #78,spec #69 §6):固定座 + 方向分量。
 *
 * 核心恒速,方向归一——摇杆只供「方向分量」,不供速度大小(spec §6);
 * 斜向 = 纯方向归一(笔记 #34 结论:世界像素坐标下无宽高比折算,
 * UpdateInput 契约 = 「已归一化方向分量」,与键盘合成路径同款)。
 * 参数基线 = 原型验证值平移(prototype/touch-schemes,永不并 main,
 * 只取参数与语义):死区 10px、最大行程 44px。
 *
 * 纯函数、零 DOM——手感数学单源,控件层(touchControls.ts)只做事件路由与样式。
 */

/** 死区(像素;票面基线:死区内无方向分量) */
export const JOY_DEAD_PX = 10

/** 最大行程(像素;票面基线:摇帽位移钳制半径) */
export const JOY_TRAVEL_PX = 44

/** 摇杆采样结果:方向分量(单位向量或 0)+ 摇帽位移(观感,已钳行程) */
export interface JoystickDirection {
  /** 归一化方向分量 x(死区内 = 0) */
  readonly dx: number
  /** 归一化方向分量 y(死区内 = 0) */
  readonly dy: number
  /** 摇帽相对座中心的位移 x(像素,≤ 最大行程) */
  readonly knobX: number
  /** 摇帽相对座中心的位移 y(像素,≤ 最大行程) */
  readonly knobY: number
}

const ZERO_DIRECTION: JoystickDirection = { dx: 0, dy: 0, knobX: 0, knobY: 0 }

/**
 * 摇杆方向采样:座中心 + 指针位置 → 方向分量与摇帽位移。
 * 死区(≤ 10px)内无方向(微动不引漂移);超出行程方向不变、摇帽钳在 44px。
 */
export function joystickDirection(
  originX: number,
  originY: number,
  pointerX: number,
  pointerY: number,
): JoystickDirection {
  const vx = pointerX - originX
  const vy = pointerY - originY
  const len = Math.hypot(vx, vy)
  if (len <= JOY_DEAD_PX) return ZERO_DIRECTION
  const dx = vx / len
  const dy = vy / len
  // 摇帽只走到钳制半径(方向已归一,行程长度只影响观感)
  const clamped = Math.min(len, JOY_TRAVEL_PX)
  return { dx, dy, knobX: dx * clamped, knobY: dy * clamped }
}
