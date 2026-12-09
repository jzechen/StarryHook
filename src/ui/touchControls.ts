/**
 * 触控控件层(票 #78,spec #69 §6):DOM 覆盖层——固定虚拟摇杆 + 右下动作钮。
 *
 * 职责边界(触摸只走控件层,画布点按无动作):
 * - 摇杆只供「方向分量」(核心恒速,方向归一,数学单源在 joystick.ts);
 * - 动作钮 = 按住(holding),与桌面端 E/空格/鼠标按住同一动作键通道
 *   (GLOSSARY 动作键;蓄力=按住与桌面端语义逐位一致,核心循环零改动);
 * - 面板打开时控件全隐(组合根经 panelOpen 注入;main.ts openPanel 列表挂点);
 * - 位置自定义(UX 改进收口):默认关闭,设置面板「摇杆改位」开启后才允许
 *   按住座环拖拽改位(增量拖拽不跳指)+ 双击座复位默认左下;位置存设备本地键
 *   (joystickPlacement,与外观偏好同款待遇,客人也可持久);
 *   摇帽 = 转向面,座环 = 改位面,两指可并行;
 * - 动作钮固定右下,不开放自定义;浮签随最近交互点变文案(actionLabel 注入);
 * - safe-area-inset 与横屏提示直接 CSS(样式随本模块自注入,index.html 零改动);
 * - 仅触屏环境启用:pointer: coarse 判定 + 首次触摸兜底(桌面输入路径不受扰)。
 *
 * 事件路由 = window 级 move/up/cancel 按 pointerId 分派(触屏指针有隐式捕获,
 * move/up 仍冒泡到 window;原型 prototype/touch-schemes 验证过的路由形态)。
 * DOM 只做事件路由与样式写回,手感与放置数学全部在纯函数。
 */

import type { KvStorage } from '../core/kvSnapshot'
import { joystickDirection } from './joystick'
import {
  JOYSTICK_POS_KEY,
  clampJoystickPlacement,
  isDoubleTap,
  parseJoystickPlacement,
  type JoystickPlacement,
} from './joystickPlacement'

/** 每帧供给组合根的触控输入(方向已归一;holding = 动作钮电平) */
export interface TouchSample {
  readonly dx: number
  readonly dy: number
  readonly holding: boolean
}

export interface TouchControlsDeps {
  /** 已开面板(组合根 openPanel 列表):面板打开时控件全隐 */
  panelOpen: () => boolean
  /** 动作钮浮签文案(最近交互点动作短词;null = 无交互点,回落「动作」) */
  actionLabel: () => string | null
  /** 设备本地持久化(摇杆位置;缺省 = 纯内存,不持久) */
  storage?: KvStorage
  /** 时钟(双击判定;缺省 performance.now,测试注入) */
  now?: () => number
  /**
   * 座环改位门禁(UX 改进):拖座改位 / 双击复位只在设置面板显式开启后生效
   * (默认关,防误触);缺省恒 false。摇帽转向不受此门禁。
   */
  repositionEnabled?: () => boolean
}

/** 轻点容差(像素):座上按住几乎未动 = 轻点(算双击),位移更大 = 改位(持久) */
const SEAT_TAP_SLOP_PX = 6

/** 无交互点时的动作钮默认文案 */
const DEFAULT_ACTION_LABEL = '动作'

/** 横屏提示文案(竖屏才显示;沿原型已验证结论的口径) */
const PORTRAIT_HINT_TEXT = '请横屏游玩(手感以横屏为准)'

const CONTROLS_CSS = `
  .touch-root { position: fixed; inset: 0; pointer-events: none; z-index: 1500;
    font-family: 'Fusion Pixel 12px Proportional SC', monospace; user-select: none; -webkit-user-select: none;
    -webkit-tap-highlight-color: transparent; }
  .touch-root * { box-sizing: border-box; }
  /* 仅触屏启用(.on);面板打开时控件全隐(spec §6;挂点 = 组合根 panelOpen) */
  .touch-joystick, .touch-action { display: none; }
  .touch-root.on .touch-joystick { display: block; }
  .touch-root.on .touch-action { display: flex; }
  .touch-root.panel-open .touch-joystick, .touch-root.panel-open .touch-action { display: none; }
  /* 固定摇杆:默认左下,safe-area 留白直接 CSS(自定义位走 inline left/top) */
  .touch-joystick { position: fixed; left: max(18px, env(safe-area-inset-left)); bottom: max(18px, env(safe-area-inset-bottom));
    width: 128px; height: 128px; border-radius: 50%; pointer-events: auto; touch-action: none;
    background: rgba(255, 255, 255, 0.10); border: 2px solid rgba(255, 255, 255, 0.35); }
  .touch-joystick-knob { position: absolute; left: 50%; top: 50%; width: 54px; height: 54px; border-radius: 50%;
    background: rgba(255, 255, 255, 0.45); border: 2px solid rgba(255, 255, 255, 0.7);
    transform: translate(-50%, -50%); pointer-events: auto; touch-action: none; }
  /* 动作钮:固定右下(safe-area 留白),不开放自定义;边框/字色走主题画布面令牌 */
  .touch-action { position: fixed; right: max(18px, env(safe-area-inset-right)); bottom: max(24px, env(safe-area-inset-bottom));
    width: 84px; height: 84px; border-radius: 50%; pointer-events: auto; touch-action: none;
    align-items: center; justify-content: center;
    font: inherit; font-size: 17px; color: var(--ui-canvas-text, #f2e7cf);
    background: rgba(136, 102, 68, 0.85); border: 2px solid var(--ui-border-accent, #886644);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5); }
  .touch-action.held { background: rgba(255, 215, 122, 0.9); color: var(--ui-text, #4a3423); }
  .touch-action.dim { opacity: 0.45; }
  /* 横屏提示(票 #78:横屏提示沿原型已验证结论;竖屏才显示) */
  .touch-portrait { display: none; position: fixed; left: 0; right: 0; bottom: max(6px, env(safe-area-inset-bottom));
    padding: 6px; text-align: center; pointer-events: none; font-size: 12px;
    color: var(--ui-canvas-accent, #ffd77a); text-shadow: var(--ui-canvas-text-shadow, 0 1px 3px rgba(0, 0, 0, .55)); }
  @media (orientation: portrait) { .touch-root.on .touch-portrait { display: block; } }
`

/** 无方向无动作的空采样(未启用时每帧返回,桌面输入路径零影响) */
const IDLE_SAMPLE: TouchSample = { dx: 0, dy: 0, holding: false }

export class TouchControls {
  private readonly deps: TouchControlsDeps
  private readonly rootEl: HTMLElement
  private readonly joyEl: HTMLElement
  private readonly knobEl: HTMLElement
  private readonly actionEl: HTMLElement
  private readonly now: () => number

  private enabled = false
  /** 动作钮电平(蓄力/收竿/小游戏与桌面端同一 holding 通道,组合根并入后消费) */
  private actionHeld = false
  private actionPointerId: number | null = null
  /** 摇杆转向会话:原点 = 按下时刻的座中心 */
  private joyPointerId: number | null = null
  private joyOriginX = 0
  private joyOriginY = 0
  private joyDx = 0
  private joyDy = 0
  /** 座位拖拽会话:增量拖拽(座中心 = 按下时中心 + 指针位移,钳回视口) */
  private seatPointerId: number | null = null
  private seatPressX = 0
  private seatPressY = 0
  private seatStartCX = 0
  private seatStartCY = 0
  private seatDeltaX = 0
  private seatDeltaY = 0
  private seatMoved = 0
  /** 双击复位判定基准:上一次座轻点时刻 */
  private lastSeatTapMs: number | null = null

  constructor(deps: TouchControlsDeps) {
    this.deps = deps
    this.now = deps.now ?? ((): number => performance.now())
    const style = document.createElement('style')
    style.textContent = CONTROLS_CSS
    document.head.appendChild(style)
    this.rootEl = document.createElement('div')
    this.rootEl.className = 'touch-root'
    this.joyEl = document.createElement('div')
    this.joyEl.className = 'touch-joystick'
    this.knobEl = document.createElement('div')
    this.knobEl.className = 'touch-joystick-knob'
    this.actionEl = document.createElement('button')
    this.actionEl.className = 'touch-action'
    this.actionEl.textContent = DEFAULT_ACTION_LABEL
    const hint = document.createElement('div')
    hint.className = 'touch-portrait'
    hint.textContent = PORTRAIT_HINT_TEXT
    this.joyEl.appendChild(this.knobEl)
    this.rootEl.appendChild(this.joyEl)
    this.rootEl.appendChild(this.actionEl)
    this.rootEl.appendChild(hint)
    document.body.appendChild(this.rootEl)
    // 长按控件不弹系统菜单(移动端长按摇杆座拖拽的必要护栏)
    this.rootEl.addEventListener('contextmenu', e => e.preventDefault())

    this.restorePlacement()
    this.bindEvents()
    // 触屏环境(pointer: coarse)开机即启用;漏判由首次触摸兜底(enableOnTouch)
    if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) {
      this.enable()
    }
  }

  /** 启用控件层(幂等;桌面永不调用——matchMedia 不匹配且无触摸事件) */
  enable(): void {
    this.enabled = true
    this.rootEl.classList.add('on')
  }

  /**
   * 每帧采样:输入供给(方向分量 + 动作钮电平)与 DOM 刷新(显隐/浮签)单点。
   * 组合根在 ticker 内、动作键聚合处消费——按下边沿与核心同帧同源,
   * 与桌面端 E/空格/鼠标按住的聚合路径完全一致。
   */
  sample(): TouchSample {
    if (!this.enabled) return IDLE_SAMPLE
    // 面板打开时控件全隐(spec §6);已按住的电平保持——与桌面端「按住 E 开面板、
    // 松开才结束」的同款时序,不在这里另设门禁
    this.rootEl.classList.toggle('panel-open', this.deps.panelOpen())
    const label = this.deps.actionLabel()
    const text = label ?? DEFAULT_ACTION_LABEL
    if (this.actionEl.textContent !== text) this.actionEl.textContent = text
    this.actionEl.classList.toggle('dim', label === null)
    return { dx: this.joyDx, dy: this.joyDy, holding: this.actionHeld }
  }

  /** 恢复自定义位置(损坏快照降级默认位;钳回当前视口,旋转/缩放不越界) */
  private restorePlacement(): void {
    const placement = parseJoystickPlacement(this.deps.storage?.get(JOYSTICK_POS_KEY) ?? null)
    if (placement) this.applyPlacement(clamp(placement))
  }

  /** 座定位写回:有位置 = inline left/top(视口像素);null = 清空回落 CSS 默认左下 */
  private applyPlacement(placement: JoystickPlacement | null): void {
    if (!placement) {
      this.joyEl.style.left = ''
      this.joyEl.style.top = ''
      this.joyEl.style.bottom = ''
      return
    }
    this.joyEl.style.left = `${placement.x - JOYSTICK_SIZE / 2}px`
    this.joyEl.style.top = `${placement.y - JOYSTICK_SIZE / 2}px`
    this.joyEl.style.bottom = 'auto'
  }

  private persistPlacement(placement: JoystickPlacement): void {
    this.deps.storage?.set(JOYSTICK_POS_KEY, JSON.stringify({ x: placement.x, y: placement.y }))
  }

  private bindEvents(): void {
    // 摇帽 = 转向面:原点 = 按下时刻的座中心;stopPropagation 隔开座位拖拽会话
    this.knobEl.addEventListener('pointerdown', (e: PointerEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (this.joyPointerId !== null) return
      this.enable()
      const rect = this.joyEl.getBoundingClientRect()
      this.joyPointerId = e.pointerId
      this.joyOriginX = rect.left + rect.width / 2
      this.joyOriginY = rect.top + rect.height / 2
      this.steer(e.clientX, e.clientY)
    })
    // 座环 = 改位面:增量拖拽(座 1:1 跟随指针位移,不跳指)。
    // 改位门禁(UX 改进):设置面板「摇杆改位」关闭时座环无反应(转向仍走摇帽)
    this.joyEl.addEventListener('pointerdown', (e: PointerEvent) => {
      e.preventDefault()
      if (this.seatPointerId !== null) return
      if (!(this.deps.repositionEnabled?.() ?? false)) return
      this.enable()
      this.seatPointerId = e.pointerId
      this.seatPressX = e.clientX
      this.seatPressY = e.clientY
      const rect = this.joyEl.getBoundingClientRect()
      this.seatStartCX = rect.left + rect.width / 2
      this.seatStartCY = rect.top + rect.height / 2
      this.seatDeltaX = 0
      this.seatDeltaY = 0
      this.seatMoved = 0
    })
    // 动作钮 = 按住电平(松开沿 window up/cancel,与 mouseHold 同款时序)
    this.actionEl.addEventListener('pointerdown', (e: PointerEvent) => {
      e.preventDefault()
      this.actionHeld = true
      this.actionPointerId = e.pointerId
      this.actionEl.classList.add('held')
    })
    window.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') this.enable()
    })
    window.addEventListener('pointermove', e => this.onPointerMove(e))
    window.addEventListener('pointerup', e => this.onPointerEnd(e))
    window.addEventListener('pointercancel', e => this.onPointerEnd(e))
    window.addEventListener('blur', () => this.clearSessions())
  }

  /** 摇杆方向采样 + 摇帽写回(手感数学单源在 joystick.joystickDirection) */
  private steer(clientX: number, clientY: number): void {
    const d = joystickDirection(this.joyOriginX, this.joyOriginY, clientX, clientY)
    this.joyDx = d.dx
    this.joyDy = d.dy
    this.knobEl.style.transform =
      d.knobX === 0 && d.knobY === 0
        ? ''
        : `translate(calc(-50% + ${d.knobX}px), calc(-50% + ${d.knobY}px))`
  }

  private onPointerMove(e: PointerEvent): void {
    if (e.pointerId === this.joyPointerId) {
      this.steer(e.clientX, e.clientY)
      return
    }
    if (e.pointerId === this.seatPointerId) {
      this.seatDeltaX = e.clientX - this.seatPressX
      this.seatDeltaY = e.clientY - this.seatPressY
      this.seatMoved = Math.max(this.seatMoved, Math.hypot(this.seatDeltaX, this.seatDeltaY))
      this.applyPlacement(clamp({ x: this.seatStartCX + this.seatDeltaX, y: this.seatStartCY + this.seatDeltaY }))
    }
  }

  private onPointerEnd(e: PointerEvent): void {
    if (e.pointerId === this.joyPointerId) {
      this.joyPointerId = null
      this.joyDx = 0
      this.joyDy = 0
      this.knobEl.style.transform = ''
      return
    }
    if (e.pointerId === this.actionPointerId) {
      this.actionPointerId = null
      this.actionHeld = false
      this.actionEl.classList.remove('held')
      return
    }
    if (e.pointerId === this.seatPointerId) {
      this.seatPointerId = null
      if (this.seatMoved < SEAT_TAP_SLOP_PX) {
        this.onSeatTap()
        return
      }
      // 拖拽改位收尾:最终位置钳回视口并持久(设备本地键)
      const placement = clamp({ x: this.seatStartCX + this.seatDeltaX, y: this.seatStartCY + this.seatDeltaY })
      this.applyPlacement(placement)
      this.persistPlacement(placement)
    }
  }

  /** 座轻点:双击窗口内的第二击 → 复位默认左下(inline 清空 + 设备键清空) */
  private onSeatTap(): void {
    const nowMs = this.now()
    if (isDoubleTap(this.lastSeatTapMs, nowMs)) {
      this.lastSeatTapMs = null
      this.applyPlacement(null)
      this.deps.storage?.set(JOYSTICK_POS_KEY, '')
      return
    }
    this.lastSeatTapMs = nowMs
  }

  /** 失焦清空输入(与键盘/mouseHold 的 blur 口径一致);座位保持原样 */
  private clearSessions(): void {
    this.actionPointerId = null
    this.actionHeld = false
    this.actionEl.classList.remove('held')
    this.joyPointerId = null
    this.joyDx = 0
    this.joyDy = 0
    this.knobEl.style.transform = ''
    this.seatPointerId = null
  }
}

/** 座边长(像素;与 joystickPlacement 的 JOYSTICK_SIZE_PX 同值,本模块内部换算用) */
const JOYSTICK_SIZE = 128

/** 视口钳制(座整座留在视口内;joystickPlacement 纯函数单源) */
function clamp(placement: JoystickPlacement): JoystickPlacement {
  return clampJoystickPlacement(placement.x, placement.y, window.innerWidth, window.innerHeight)
}
