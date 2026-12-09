import type { KvStorage } from '../core/kvSnapshot'
import { PanelExclusion } from './panelExclusion'

/**
 * 设置面板(UX 改进):设备本地偏好的入口面板,首项「摇杆改位」开关。
 *
 * 背景:摇杆座拖拽改位原先常开(票 #78),实测易误触——现默认关闭,只有在本
 * 面板显式开启后才允许拖座改位 / 双击座复位(开关状态由 touchControls 消费)。
 *
 * 开关状态存设备本地键(与摇杆位置同款待遇——设备本地非世界态,客人也可持久);
 * 损坏/缺省按「关」降级。纯 UI 偏好,不触玩法状态:无阶段门禁、不随阶段自动
 * 收起,仅经 PanelExclusion 与其余面板互斥。关闭口径:点面板外(组合根)+
 * ESC + 再入口点按;与其它面板族同构(isOpen/close/owns)。
 */

/** 摇杆改位开关设备本地键(设备 localStorage,非世界存档) */
export const JOYSTICK_REPOSITION_KEY = 'starryhook:joystick-reposition'

/**
 * 解析持久化开关快照:'1' = 开;空/缺/其他任意值 = 关(损坏按默认关降级,
 * 沿 kv 快照先例:坏档不抛错、不部分采用)。
 */
export function parseRepositionEnabled(raw: string | null): boolean {
  return raw === '1'
}

export class SettingsPanel {
  private entryBtn: HTMLButtonElement
  private panelEl: HTMLElement
  private toggleBtn: HTMLButtonElement
  private stateEl: HTMLElement
  private open = false
  private repositionOn: boolean

  constructor(
    // 设备本地持久化(开关状态;缺省 = 纯内存,不持久)
    private storage?: KvStorage,
    // 面板互斥协调器:构造时自注册,打开时经它收起其余面板
    private exclusion?: PanelExclusion,
  ) {
    this.exclusion?.register(this)
    this.entryBtn = document.getElementById('settings-entry') as HTMLButtonElement
    this.panelEl = document.getElementById('settings-panel')!
    this.toggleBtn = document.getElementById('settings-joystick-reposition') as HTMLButtonElement
    this.stateEl = document.getElementById('settings-joystick-state')!
    this.repositionOn = parseRepositionEnabled(this.storage?.get(JOYSTICK_REPOSITION_KEY) ?? null)

    this.entryBtn.addEventListener('click', () => {
      this.setOpen(!this.open)
      // 移除按钮焦点,避免之后按空格误触开关(与既有面板入口同理由)
      ;(document.activeElement as HTMLElement | null)?.blur()
    })
    this.toggleBtn.addEventListener('click', () => {
      this.setReposition(!this.repositionOn)
      this.toggleBtn.blur()
    })
    this.render()
  }

  /** 摇杆改位是否已开启(touchControls 座环拖拽/双击复位的门禁读数;默认关) */
  repositionEnabled(): boolean {
    return this.repositionOn
  }

  /** 是否打开(组合根「点击面板外关闭」/ESC 关面板用) */
  isOpen(): boolean {
    return this.open
  }

  /** 供互斥协调器收起(其余面板打开时;对已收起面板幂等) */
  close(): void {
    this.setOpen(false)
  }

  /** 点按是否落在本面板内(组合根「点击面板外关闭」判定用) */
  owns(target: EventTarget | null): boolean {
    return target instanceof Node && this.panelEl.contains(target)
  }

  private setReposition(on: boolean): void {
    this.repositionOn = on
    // '1'/'0' 直写(读侧 parseRepositionEnabled 单源);写入失败不影响游戏
    this.storage?.set(JOYSTICK_REPOSITION_KEY, on ? '1' : '0')
    this.render()
  }

  /** 开关态写回(尾签「开/关」;当前值即渲染值,无签名守卫——低频操作) */
  private render(): void {
    this.stateEl.textContent = this.repositionOn ? '开' : '关'
  }

  private setOpen(open: boolean): void {
    this.open = open
    this.panelEl.hidden = !open
    // 打开时通知协调器收起其余面板;收起不通知(协调器只认打开,互斥不递归)
    if (open) this.exclusion?.notifyOpened(this)
  }
}
