import { beforeEach, describe, expect, it, vi } from 'vitest'
import { JOYSTICK_POS_KEY } from './joystickPlacement'
import { TouchControls, type TouchControlsDeps } from './touchControls'
import { memoryStorage } from '../testing/memoryStorage'

/**
 * 触控控件层(票 #78,spec #69 §6):DOM 覆盖(触摸只走控件层,画布点按无动作)。
 *
 * 测试环境为 node(无 DOM):控件层只消费 document.createElement / head·body
 * appendChild 的最小子集 + window 监听,以最小桩替身承接(沿 shopPanel.test.ts
 * 的桩替换哲学)。行为断言全部走公开缝:sample() 的输入供给与 DOM 可见结果
 * (显隐类/浮签文案/摇帽位移/持久化写入),不触私有字段。
 *
 * 交互语义(票面「按住摇杆座直接拖」的两面,分面不冲突):
 * - 摇帽(knob)= 转向:按住拖动给方向分量(死区/行程见 joystick.ts);
 * - 座环(seat)= 改位:按住直接拖、座 1:1 跟随(增量拖拽,不跳指);
 *   双击座(轻点容差内两击)= 复位默认左下。
 */

/** 控件层用到的最小元素子集:样式写回 + 类切换 + 监听收容 + 子女收容 */
class StubElement {
  readonly children: StubElement[] = []
  readonly style: Record<string, string> = {}
  readonly classes = new Set<string>()
  readonly listeners = new Map<string, ((e: unknown) => void)[]>()
  textContent = ''
  className = ''
  rect = { left: 0, top: 0, width: 128, height: 128 }

  get classList(): {
    add: (c: string) => void
    remove: (c: string) => void
    toggle: (c: string, force?: boolean) => void
    contains: (c: string) => boolean
  } {
    const classes = this.classes
    return {
      add: c => classes.add(c),
      remove: c => classes.delete(c),
      toggle: (c, force) => {
        const on = force ?? !classes.has(c)
        if (on) classes.add(c)
        else classes.delete(c)
      },
      contains: c => classes.has(c),
    }
  }

  addEventListener(type: string, handler: (e: unknown) => void): void {
    const list = this.listeners.get(type) ?? []
    list.push(handler)
    this.listeners.set(type, list)
  }

  appendChild(el: StubElement): StubElement {
    this.children.push(el)
    return el
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return this.rect
  }

  dispatch(type: string, event: Record<string, unknown>): void {
    for (const handler of this.listeners.get(type) ?? []) handler(event)
  }
}

let head: StubElement
let body: StubElement
let windowListeners: Map<string, ((e: unknown) => void)[]>
let coarsePointer: boolean
let clockMs: number

beforeEach(() => {
  head = new StubElement()
  body = new StubElement()
  windowListeners = new Map()
  coarsePointer = false
  clockMs = 1000
  vi.stubGlobal('document', {
    createElement: (): StubElement => new StubElement(),
    head,
    body,
  })
  vi.stubGlobal('window', {
    innerWidth: 800,
    innerHeight: 450,
    matchMedia: (query: string) => ({ matches: query === '(pointer: coarse)' && coarsePointer }),
    addEventListener: (type: string, handler: (e: unknown) => void): void => {
      const list = windowListeners.get(type) ?? []
      list.push(handler)
      windowListeners.set(type, list)
    },
  })
})

/** 派发窗口级指针事件(控件层的 move/up 都挂在 window 上路由) */
function dispatchWindow(type: string, event: Record<string, unknown>): void {
  for (const handler of windowListeners.get(type) ?? []) handler(event)
}

/** 指针事件公共字段(桩:应用不校验 isTrusted) */
function pointerEvent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    pointerId: 1,
    clientX: 0,
    clientY: 0,
    pointerType: 'touch',
    preventDefault: (): void => {},
    stopPropagation: (): void => {},
    ...overrides,
  }
}

/** 建控件层(面板/浮签/时钟全为可编程桩;改位门禁缺省开——门禁语义另测) */
function makeControls(overrides: Partial<TouchControlsDeps> = {}): {
  controls: TouchControls
  storage: ReturnType<typeof memoryStorage>
  setPanelOpen: (open: boolean) => void
  setActionLabel: (label: string | null) => void
} {
  const storage = memoryStorage()
  let panelOpen = false
  let actionLabel: string | null = null
  const controls = new TouchControls({
    panelOpen: () => panelOpen,
    actionLabel: () => actionLabel,
    storage,
    now: () => clockMs,
    repositionEnabled: () => true,
    ...overrides,
  })
  return {
    controls,
    storage,
    setPanelOpen: open => {
      panelOpen = open
    },
    setActionLabel: label => {
      actionLabel = label
    },
  }
}

/** 取最新建好的 DOM 节点(最后挂到 body 的根层;根内 joy(0) > knob(0)、action(1)) */
function domOf(): { root: StubElement; joy: StubElement; knob: StubElement; action: StubElement } {
  const root = body.children[body.children.length - 1]!
  const joy = root.children[0]!
  const knob = joy.children[0]!
  const action = root.children[1]!
  return { root, joy, knob, action }
}

describe('触控控件层 TouchControls(票 #78 spec §6)', () => {
  it('控件层 = DOM 覆盖:样式注入含 safe-area-inset 与横屏提示(票面条款钉进样式文本)', () => {
    makeControls()
    const css = head.children[0]?.textContent ?? ''
    expect(css).toContain('env(safe-area-inset-left)')
    expect(css).toContain('env(safe-area-inset-bottom)')
    expect(css).toContain('@media (orientation: portrait)')
    // 触摸只走控件层的前提:控件接管触摸手势,不透传给画布(画布滚动/缩放/点按全歇)
    expect(css).toContain('touch-action: none')
  })

  it('桌面(指针粗判不匹配)默认不出现控件;触屏(pointer: coarse)自动启用', () => {
    coarsePointer = false
    const { controls } = makeControls()
    expect(domOf().root.classes.has('on')).toBe(false)
    expect(controls.sample()).toEqual({ dx: 0, dy: 0, holding: false })

    coarsePointer = true
    makeControls()
    expect(domOf().root.classes.has('on')).toBe(true)
  })

  it('无触屏环境首次触摸即启用(触屏笔记本等 matchMedia 漏判的兜底)', () => {
    makeControls()
    expect(domOf().root.classes.has('on')).toBe(false)
    dispatchWindow('pointerdown', pointerEvent({ pointerType: 'touch' }))
    expect(domOf().root.classes.has('on')).toBe(true)
  })

  it('鼠标按下不启用控件层(桌面输入路径不受扰)', () => {
    makeControls()
    dispatchWindow('pointerdown', pointerEvent({ pointerType: 'mouse' }))
    expect(domOf().root.classes.has('on')).toBe(false)
  })

  it('面板打开 → 控件全隐(panel-open 类);关面板恢复', () => {
    const { controls, setPanelOpen } = makeControls()
    const { root } = domOf()
    controls.enable() // 已启用的触屏环境(未启用时控件整体不出现,无 panel-open 可言)
    controls.sample()
    expect(root.classes.has('panel-open')).toBe(false)
    setPanelOpen(true)
    controls.sample()
    expect(root.classes.has('panel-open')).toBe(true)
    setPanelOpen(false)
    controls.sample()
    expect(root.classes.has('panel-open')).toBe(false)
  })

  it('动作钮 = 按住(holding 直供,与桌面端动作键同一通道);松开归零', () => {
    const { controls } = makeControls()
    const { action } = domOf()
    controls.enable()
    expect(controls.sample().holding).toBe(false)
    action.dispatch('pointerdown', pointerEvent())
    expect(controls.sample().holding).toBe(true)
    dispatchWindow('pointerup', pointerEvent())
    expect(controls.sample().holding).toBe(false)
  })

  it('动作钮按住态有 held 视觉类', () => {
    makeControls()
    const { action } = domOf()
    action.dispatch('pointerdown', pointerEvent())
    expect(action.classes.has('held')).toBe(true)
    dispatchWindow('pointerup', pointerEvent())
    expect(action.classes.has('held')).toBe(false)
  })

  it('浮签随最近交互点变文案(抛竿/商店/储物箱/开启/委托/查看);无交互点回落「动作」且降透明', () => {
    const { controls, setActionLabel } = makeControls()
    const { action } = domOf()
    controls.enable()
    setActionLabel('抛竿')
    controls.sample()
    expect(action.textContent).toBe('抛竿')
    expect(action.classes.has('dim')).toBe(false)
    setActionLabel('储物箱')
    controls.sample()
    expect(action.textContent).toBe('储物箱')
    setActionLabel(null)
    controls.sample()
    expect(action.textContent).toBe('动作')
    expect(action.classes.has('dim')).toBe(true)
  })

  it('摇杆方向分量:按住摇帽拖出死区给归一方向;松手归零、摇帽归中', () => {
    const { controls } = makeControls()
    const { knob } = domOf()
    // 座中心 (64, 64)(stub 默认 rect 0,0,128,128);摇帽按下即转向会话
    knob.dispatch('pointerdown', pointerEvent({ clientX: 64, clientY: 64 }))
    dispatchWindow('pointermove', pointerEvent({ pointerId: 1, clientX: 100, clientY: 64 }))
    const s = controls.sample()
    expect(s.dx).toBeCloseTo(1, 10)
    expect(s.dy).toBeCloseTo(0, 10)
    // 摇帽跟手:位移 36px(< 44 行程,不钳)
    expect(knob.style['transform']).toContain('36px')
    dispatchWindow('pointerup', pointerEvent({ pointerId: 1 }))
    const idle = controls.sample()
    expect(idle.dx).toBe(0)
    expect(idle.dy).toBe(0)
    expect(knob.style['transform']).toBe('')
  })

  it('斜向方向分量 = 纯归一(0.7071,无宽高比折算;笔记 #34 契约)', () => {
    const { controls } = makeControls()
    const { knob } = domOf()
    knob.dispatch('pointerdown', pointerEvent({ clientX: 64, clientY: 64 }))
    dispatchWindow('pointermove', pointerEvent({ pointerId: 1, clientX: 94, clientY: 94 }))
    const s = controls.sample()
    expect(s.dx).toBeCloseTo(Math.SQRT1_2, 10)
    expect(s.dy).toBeCloseTo(Math.SQRT1_2, 10)
  })

  it('多点触控:摇帽与动作钮各认各的 pointer(双指并行)', () => {
    const { controls } = makeControls()
    const { knob, action } = domOf()
    knob.dispatch('pointerdown', pointerEvent({ pointerId: 10, clientX: 64, clientY: 64 }))
    action.dispatch('pointerdown', pointerEvent({ pointerId: 20 }))
    dispatchWindow('pointermove', pointerEvent({ pointerId: 10, clientX: 100, clientY: 64 }))
    const s = controls.sample()
    expect(s.dx).toBeCloseTo(1, 10)
    expect(s.holding).toBe(true)
    // 动作钮松手只清 holding,摇杆方向不受扰
    dispatchWindow('pointerup', pointerEvent({ pointerId: 20 }))
    const after = controls.sample()
    expect(after.holding).toBe(false)
    expect(after.dx).toBeCloseTo(1, 10)
  })

  it('非活动指针的 move/up 不串扰(旧 pointerId 事件被忽略)', () => {
    const { controls } = makeControls()
    const { knob } = domOf()
    knob.dispatch('pointerdown', pointerEvent({ pointerId: 1, clientX: 64, clientY: 64 }))
    dispatchWindow('pointerup', pointerEvent({ pointerId: 99 }))
    dispatchWindow('pointermove', pointerEvent({ pointerId: 99, clientX: 200, clientY: 64 }))
    expect(controls.sample().dx).toBe(0)
  })

  it('窗口失焦清空输入(与键盘/mouseHold 的 blur 口径一致)', () => {
    const { controls } = makeControls()
    const { knob, action } = domOf()
    knob.dispatch('pointerdown', pointerEvent({ pointerId: 1, clientX: 64, clientY: 64 }))
    dispatchWindow('pointermove', pointerEvent({ pointerId: 1, clientX: 120, clientY: 64 }))
    action.dispatch('pointerdown', pointerEvent({ pointerId: 2 }))
    expect(controls.sample().holding).toBe(true)
    dispatchWindow('blur', {})
    const s = controls.sample()
    expect(s.holding).toBe(false)
    expect(s.dx).toBe(0)
  })

  it('摇杆自由拖拽改位:按住座环拖动 → 座 1:1 跟随(增量拖拽不跳指)+ 松手持久(设备本地键)', () => {
    const { controls, storage } = makeControls()
    const { joy } = domOf()
    // 座当前中心 (64, 64);按在 (100, 100),拖 (40, 40) → 中心 (104, 104)
    joy.dispatch('pointerdown', pointerEvent({ pointerId: 1, clientX: 100, clientY: 100 }))
    dispatchWindow('pointermove', pointerEvent({ pointerId: 1, clientX: 140, clientY: 140 }))
    dispatchWindow('pointerup', pointerEvent({ pointerId: 1 }))
    expect(joy.style['left']).toBe('40px')
    expect(joy.style['top']).toBe('40px')
    expect(joy.style['bottom']).toBe('auto')
    expect(storage.get(JOYSTICK_POS_KEY)).toBe('{"x":104,"y":104}')
    // 拖座位不改方向分量
    expect(controls.sample().dx).toBe(0)
  })

  it('拖出视口右/下缘:座钳回视口内(旋转/缩放不越界)', () => {
    const { storage } = makeControls()
    const { joy } = domOf()
    // 从中心 (64,64) 拖 (+2000, +2000) → 钳到 (736, 386)(视口 800×450)
    joy.dispatch('pointerdown', pointerEvent({ pointerId: 1, clientX: 100, clientY: 100 }))
    dispatchWindow('pointermove', pointerEvent({ pointerId: 1, clientX: 2100, clientY: 2100 }))
    dispatchWindow('pointerup', pointerEvent({ pointerId: 1 }))
    expect(joy.style['left']).toBe(`${800 - 128}px`)
    expect(joy.style['top']).toBe(`${450 - 128}px`)
    expect(storage.get(JOYSTICK_POS_KEY)).toBe('{"x":736,"y":386}')
  })

  it('自定义位置开机恢复并钳回视口(横竖旋转换图不越界)', () => {
    const storage = memoryStorage()
    storage.set(JOYSTICK_POS_KEY, '{"x":5000,"y":-40}')
    makeControls({ storage })
    const { joy } = domOf()
    // 钳到视口右缘:中心 x ≤ 800 − 64,y ≥ 64
    expect(joy.style['left']).toBe(`${800 - 128}px`)
    expect(joy.style['top']).toBe('0px')
  })

  it('双击座复位默认左下:inline 清空 + 设备键清空', () => {
    const storage = memoryStorage()
    storage.set(JOYSTICK_POS_KEY, '{"x":104,"y":104}')
    makeControls({ storage })
    const { joy } = domOf()
    // 第一击(轻点,无位移)
    joy.dispatch('pointerdown', pointerEvent({ pointerId: 1, clientX: 100, clientY: 100 }))
    dispatchWindow('pointerup', pointerEvent({ pointerId: 1 }))
    clockMs += 200 // ≤ 300ms 窗口
    joy.dispatch('pointerdown', pointerEvent({ pointerId: 2, clientX: 100, clientY: 100 }))
    dispatchWindow('pointerup', pointerEvent({ pointerId: 2 }))
    expect(joy.style['left']).toBe('')
    expect(joy.style['top']).toBe('')
    expect(joy.style['bottom']).toBe('')
    expect(storage.get(JOYSTICK_POS_KEY)).toBe('')
  })

  it('两次轻点间隔超出双击窗口 → 只当两次独立点按,不复位', () => {
    const storage = memoryStorage()
    storage.set(JOYSTICK_POS_KEY, '{"x":104,"y":104}')
    makeControls({ storage })
    const { joy } = domOf()
    joy.dispatch('pointerdown', pointerEvent({ pointerId: 1, clientX: 100, clientY: 100 }))
    dispatchWindow('pointerup', pointerEvent({ pointerId: 1 }))
    clockMs += 400
    joy.dispatch('pointerdown', pointerEvent({ pointerId: 1, clientX: 100, clientY: 100 }))
    dispatchWindow('pointerup', pointerEvent({ pointerId: 1 }))
    expect(joy.style['left']).toBe('40px') // 位置保持
    expect(storage.get(JOYSTICK_POS_KEY)).toBe('{"x":104,"y":104}')
  })

  it('拖拽改位不算轻点:拖完不记双击首击,随后单次轻点不复位', () => {
    const storage = memoryStorage()
    storage.set(JOYSTICK_POS_KEY, '{"x":104,"y":104}')
    makeControls({ storage })
    const { joy } = domOf()
    // 拖拽改位(+60, 0):位移超容差 → 只持久,不算双击首击(中心 = 起始中心 + 位移)
    joy.dispatch('pointerdown', pointerEvent({ pointerId: 1, clientX: 100, clientY: 100 }))
    dispatchWindow('pointermove', pointerEvent({ pointerId: 1, clientX: 160, clientY: 100 }))
    dispatchWindow('pointerup', pointerEvent({ pointerId: 1 }))
    expect(storage.get(JOYSTICK_POS_KEY)).toBe('{"x":124,"y":64}')
    clockMs += 100
    // 随后单次轻点:窗口内没有「首击」,不触发复位
    joy.dispatch('pointerdown', pointerEvent({ pointerId: 1, clientX: 160, clientY: 100 }))
    dispatchWindow('pointerup', pointerEvent({ pointerId: 1 }))
    expect(joy.style['left']).toBe('60px') // 仍是自定义位
    expect(storage.get(JOYSTICK_POS_KEY)).toBe('{"x":124,"y":64}')
  })

  it('改位门禁(UX 改进):未开启时座环按住拖动无效(座不动、不持久化),摇帽转向不受影响', () => {
    const { controls, storage } = makeControls({ repositionEnabled: () => false })
    const { joy, knob } = domOf()
    // 座环:按下拖动松开 → 座保持 CSS 默认位(left 未写 inline),无持久化
    joy.dispatch('pointerdown', pointerEvent({ pointerId: 1, clientX: 100, clientY: 100 }))
    dispatchWindow('pointermove', pointerEvent({ pointerId: 1, clientX: 200, clientY: 200 }))
    dispatchWindow('pointerup', pointerEvent({ pointerId: 1 }))
    expect(joy.style['left']).toBeUndefined()
    expect(storage.get(JOYSTICK_POS_KEY)).toBeFalsy()
    // 摇帽转向不受门禁:同 pointerId 仍可起转向会话并给出方向分量
    knob.dispatch('pointerdown', pointerEvent({ pointerId: 1, clientX: 64, clientY: 64 }))
    dispatchWindow('pointermove', pointerEvent({ pointerId: 1, clientX: 120, clientY: 64 }))
    expect(controls.sample().dx).toBe(1)
    dispatchWindow('pointerup', pointerEvent({ pointerId: 1 }))
    expect(controls.sample().dx).toBe(0)
  })

  it('改位门禁动态生效:运行中开启后座环拖拽即恢复(设置面板开关即时可用)', () => {
    let repositionOn = false
    const { storage } = makeControls({ repositionEnabled: () => repositionOn })
    const { joy } = domOf()
    // 关闭态拖动:无效
    joy.dispatch('pointerdown', pointerEvent({ pointerId: 1, clientX: 100, clientY: 100 }))
    dispatchWindow('pointermove', pointerEvent({ pointerId: 1, clientX: 160, clientY: 100 }))
    dispatchWindow('pointerup', pointerEvent({ pointerId: 1 }))
    expect(storage.get(JOYSTICK_POS_KEY)).toBeFalsy()
    // 开启后同款拖动:生效并持久
    repositionOn = true
    joy.dispatch('pointerdown', pointerEvent({ pointerId: 1, clientX: 100, clientY: 100 }))
    dispatchWindow('pointermove', pointerEvent({ pointerId: 1, clientX: 160, clientY: 100 }))
    dispatchWindow('pointerup', pointerEvent({ pointerId: 1 }))
    expect(storage.get(JOYSTICK_POS_KEY)).toBe('{"x":124,"y":64}')
  })
})
