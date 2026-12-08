import type { KvStorage } from '../core/collection'

/**
 * 客人外观(票 #72,spec #69 §1.1 模型总纲 + §2.4 加入流程):
 * 加入屏本地先选外观(色相变体,沿用 fish-atlas 色相变体先例),设备本地键
 * 记住偏好——「客人零落档」的唯一例外(spec §3.2:外观偏好除外,与摇杆位置
 * 同款待遇,票 #78)。偏好只存色相数值;显示名固定「客人」+ 外观色区分,
 * 不做自填名字。损坏/表外值一律降级缺省,不抛错(kvSnapshot 先例)。
 */

/** 设备本地键(非世界态,客人设备也可持久) */
export const GUEST_APPEARANCE_KEY = 'starryhook:guest-appearance'

/**
 * 外观色相变体(加入屏色板序):取两两可辨的色相档;渲染侧经 hueTint 上色。
 * 缺省 160 沿 #71 回显面的占位色相(升级为缺省偏好,连续性不破)。
 */
export const APPEARANCE_HUES: readonly number[] = [0, 40, 120, 160, 220, 300]

/** 无偏好/偏好损坏时的缺省色相 */
export const DEFAULT_APPEARANCE_HUE = 160

/** 读取外观偏好:损坏/表外 → 缺省色相(结构化校验,不信任存量) */
export function loadAppearanceHue(storage: KvStorage): number {
  let raw: string | null = null
  try {
    raw = storage.get(GUEST_APPEARANCE_KEY)
  } catch {
    return DEFAULT_APPEARANCE_HUE
  }
  if (raw === null || raw === '') return DEFAULT_APPEARANCE_HUE
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed === 'number' && (APPEARANCE_HUES as readonly unknown[]).includes(parsed)) {
      return parsed
    }
  } catch {
    // 损坏快照按无偏好处理
  }
  return DEFAULT_APPEARANCE_HUE
}

/** 保存外观偏好(变动即写;写入失败静默,不影响游戏,localStorage 适配器先例) */
export function saveAppearanceHue(storage: KvStorage, hue: number): void {
  try {
    storage.set(GUEST_APPEARANCE_KEY, JSON.stringify(hue))
  } catch {
    // 写入失败不影响游戏(隐私模式/配额,沿既有 kv 纪律)
  }
}
