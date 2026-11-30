import { describe, expect, it } from 'vitest'
import type { KvStorage } from '../core/collection'
import {
  APPEARANCE_HUES,
  DEFAULT_APPEARANCE_HUE,
  GUEST_APPEARANCE_KEY,
  loadAppearanceHue,
  saveAppearanceHue,
} from './guestAppearance'

/**
 * 客人外观偏好(票 #72,spec #69 §1.1/§2.4):加入屏本地先选外观(色相变体),
 * 设备本地键记住偏好——客人零落档的唯一例外(外观偏好为设备本地键,spec §3.2)。
 * 损坏/表外值一律降级回缺省色相,不抛错。
 */

function memKv(initial: Record<string, string> = {}): KvStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial))
  return {
    data,
    get: key => data.get(key) ?? null,
    set: (key, value) => {
      data.set(key, value)
    },
  }
}

describe('外观色相变体(沿用色相变体先例,spec §1.1)', () => {
  it('变体表非空、互异且在 0–359 域内', () => {
    expect(APPEARANCE_HUES.length).toBeGreaterThanOrEqual(2)
    expect(new Set(APPEARANCE_HUES).size).toBe(APPEARANCE_HUES.length)
    for (const hue of APPEARANCE_HUES) {
      expect(hue).toBeGreaterThanOrEqual(0)
      expect(hue).toBeLessThan(360)
    }
  })

  it('缺省色相在变体表内(无偏好时直接可用)', () => {
    expect(APPEARANCE_HUES).toContain(DEFAULT_APPEARANCE_HUE)
  })
})

describe('外观偏好读写(设备本地键,spec §3.2「外观偏好除外」)', () => {
  it('无存档 → 缺省色相', () => {
    expect(loadAppearanceHue(memKv())).toBe(DEFAULT_APPEARANCE_HUE)
  })

  it('save → load 往返一致', () => {
    const kv = memKv()
    const hue = APPEARANCE_HUES[2]!
    saveAppearanceHue(kv, hue)
    expect(loadAppearanceHue(kv)).toBe(hue)
  })

  it('损坏 JSON / 表外色相 / 空串 → 降级缺省,不抛错', () => {
    expect(loadAppearanceHue(memKv({ [GUEST_APPEARANCE_KEY]: 'not json' }))).toBe(DEFAULT_APPEARANCE_HUE)
    expect(loadAppearanceHue(memKv({ [GUEST_APPEARANCE_KEY]: '12345' }))).toBe(DEFAULT_APPEARANCE_HUE)
    expect(loadAppearanceHue(memKv({ [GUEST_APPEARANCE_KEY]: '' }))).toBe(DEFAULT_APPEARANCE_HUE)
    expect(loadAppearanceHue(memKv({ [GUEST_APPEARANCE_KEY]: '"160"' }))).toBe(DEFAULT_APPEARANCE_HUE)
  })
})
