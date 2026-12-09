import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '../testing/memoryStorage'
import { PanelExclusion } from './panelExclusion'
import {
  JOYSTICK_REPOSITION_KEY,
  SettingsPanel,
  parseRepositionEnabled,
} from './settingsPanel'

/**
 * 设置面板(UX 改进):摇杆改位开关(默认关)+ 设备本地持久化。
 * 测试环境为 node(无 DOM):最小元素替身沿 orderPanel.test
 * (addEventListener 捕获 + click() 驱动)。
 */

/** 面板用到的最小元素子集:点击捕获 + 文本/显隐写回 */
class StubElement {
  readonly children: StubElement[] = []
  hidden = false
  textContent = ''
  className = ''
  type = ''
  private handlers: Record<string, (() => void)[]> = {}
  addEventListener(event: string, handler: () => void): void {
    ;(this.handlers[event] ??= []).push(handler)
  }
  click(): void {
    for (const handler of this.handlers['click'] ?? []) handler()
  }
  blur(): void {}
  append(...els: StubElement[]): void {
    this.children.push(...els)
  }
  contains(el: StubElement): boolean {
    if (el === this) return true
    return this.children.some(c => c.contains(el))
  }
}

let byId: Map<string, StubElement>

beforeEach(() => {
  byId = new Map()
  // owns() 的 instanceof 判定:桩环境无内置 Node,桩成 StubElement 本类
  vi.stubGlobal('Node', StubElement)
  vi.stubGlobal('document', {
    getElementById: (id: string): StubElement => {
      let el = byId.get(id)
      if (!el) {
        el = new StubElement()
        byId.set(id, el)
      }
      return el
    },
    createElement: (): StubElement => new StubElement(),
    activeElement: null,
  })
})

function makePanel(storage = memoryStorage()): { panel: SettingsPanel; storage: ReturnType<typeof memoryStorage> } {
  const panel = new SettingsPanel(storage)
  return { panel, storage }
}

describe('摇杆改位开关快照解析(parseRepositionEnabled)', () => {
  it("'1' = 开;null/空/其他任意值 = 关(损坏按默认关降级)", () => {
    expect(parseRepositionEnabled('1')).toBe(true)
    expect(parseRepositionEnabled(null)).toBe(false)
    expect(parseRepositionEnabled('')).toBe(false)
    expect(parseRepositionEnabled('0')).toBe(false)
    expect(parseRepositionEnabled('true')).toBe(false)
    expect(parseRepositionEnabled('on')).toBe(false)
  })
})

describe('SettingsPanel:开关口径', () => {
  it('默认关:未持久化时 repositionEnabled 为 false', () => {
    const { panel } = makePanel()
    expect(panel.repositionEnabled()).toBe(false)
  })

  it('开启即持久化(设备本地键),重开面板读回真实状态', () => {
    const storage = memoryStorage()
    const { panel } = makePanel(storage)
    byId.get('settings-joystick-reposition')!.click()
    expect(panel.repositionEnabled()).toBe(true)
    expect(storage.get(JOYSTICK_REPOSITION_KEY)).toBe('1')
    // 新实例(模拟重开/刷新)读回开启态
    const reopened = new SettingsPanel(storage)
    expect(reopened.repositionEnabled()).toBe(true)
  })

  it('再点一次关闭并落盘 0;尾签随状态写回(开/关)', () => {
    const { panel, storage } = makePanel()
    const toggle = byId.get('settings-joystick-reposition')!
    const stateEl = byId.get('settings-joystick-state')!
    toggle.click()
    expect(stateEl.textContent).toBe('开')
    toggle.click()
    expect(panel.repositionEnabled()).toBe(false)
    expect(storage.get(JOYSTICK_REPOSITION_KEY)).toBe('0')
    expect(stateEl.textContent).toBe('关')
  })

  it('入口点按开合面板;经 PanelExclusion 互斥(打开即收起其余面板)', () => {
    const exclusion = new PanelExclusion()
    const other = { close: vi.fn() }
    exclusion.register(other)
    const panel = new SettingsPanel(memoryStorage(), exclusion)
    byId.get('settings-entry')!.click()
    expect(panel.isOpen()).toBe(true)
    expect(other.close).toHaveBeenCalled()
    byId.get('settings-entry')!.click()
    expect(panel.isOpen()).toBe(false)
  })

  it('owns:点按面板内判真、面板外/空判假(组合根点面板外关闭的判定缝)', () => {
    const { panel } = makePanel()
    const panelEl = byId.get('settings-panel')!
    const outside = byId.get('hud')!
    expect(panel.owns(panelEl as unknown as EventTarget)).toBe(true)
    expect(panel.owns(outside as unknown as EventTarget)).toBe(false)
    expect(panel.owns(null)).toBe(false)
  })
})
