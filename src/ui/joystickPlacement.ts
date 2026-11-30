/**
 * 摇杆位置自定义(票 #78,spec #69 §6):自由拖拽改位 + 双击复位默认左下。
 *
 * 位置存设备本地键(与外观偏好同款待遇——设备本地非世界态,客人也可持久,
 * 不违零落档);键名沿 `starryhook:*` 既有命名族。损坏快照整份丢弃降级默认
 * (沿 kv 快照先例:坏档不抛错、不部分采用)。
 *
 * 默认位走 CSS(safe-area-inset 直接 CSS,spec §6);自定义位 = 座中心在视口
 * 坐标系的绝对像素(inline style),恢复时钳回当前视口(旋转/缩放不越界)。
 *
 * 纯函数、零 DOM;拖拽/双击的事件路由在 touchControls.ts。
 */

/** 摇杆位置设备本地键(设备 localStorage,非世界存档) */
export const JOYSTICK_POS_KEY = 'starryhook:joystick-pos'

/** 摇杆座边长(像素;原型验证值:座 128 / 摇帽 54) */
export const JOYSTICK_SIZE_PX = 128

/** 双击复位窗口(毫秒;同座连续两击 ≤ 300ms 算双击) */
export const JOYSTICK_DOUBLE_TAP_MS = 300

/** 摇杆座中心位置(视口像素坐标) */
export interface JoystickPlacement {
  readonly x: number
  readonly y: number
}

/**
 * 解析持久化快照:合法 `{x, y}` 有限数值 → 位置;空/坏/缺字段 → null(默认位)。
 */
export function parseJoystickPlacement(raw: string | null): JoystickPlacement | null {
  if (raw === null || raw === '') return null
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null
  const record = data as Record<string, unknown>
  const x = record.x
  const y = record.y
  if (typeof x !== 'number' || typeof y !== 'number') return null
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return { x, y }
}

/**
 * 钳制座中心:整座留在视口内(拖出边缘贴回;视口比座小钳到视口中心)。
 * 旋转/缩放后恢复自定义位置时同款钳制,不越界(spec §6 安全区/边界纪律)。
 */
export function clampJoystickPlacement(x: number, y: number, vw: number, vh: number): JoystickPlacement {
  const half = JOYSTICK_SIZE_PX / 2
  const lo = Math.min(half, vw / 2)
  const hi = Math.max(vw - half, vw / 2)
  const loY = Math.min(half, vh / 2)
  const hiY = Math.max(vh - half, vh / 2)
  return {
    x: Math.min(Math.max(x, lo), hi),
    y: Math.min(Math.max(y, loY), hiY),
  }
}

/**
 * 双击复位判定:上一次座点按 → 本次座点按,间隔 ≤ 窗口算双击。
 * 无上一次点按、时间倒流(时钟回拨)都不算。
 */
export function isDoubleTap(
  prevTapMs: number | null,
  nowMs: number,
  windowMs: number = JOYSTICK_DOUBLE_TAP_MS,
): boolean {
  if (prevTapMs === null) return false
  const gap = nowMs - prevTapMs
  return gap >= 0 && gap <= windowMs
}
