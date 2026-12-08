import type { LoopPhase } from '../core/types'
import { hueCss } from '../render/hueTint'

/**
 * 顶栏对方区(票 #73,spec #69 §4.1):联机中顶栏文本流新员——色相小圆点 +
 * 对方显示名 + 会话得分,尾部挂三态状态短签;单人整元素隐藏;对方跨场景
 * (世界不渲染)时对方区照常显示(frame 跨图照发)。
 *
 * 写回纪律沿顶栏 span 族哨兵先例(Hud):内容变化才写 DOM,不逐帧重写;
 * 首刷哨兵为 undefined(从未写过),与「空串是合法文案」的徽章先例同款考量
 * ——首帧必写一次,之后同值零写入。
 */

/**
 * 三态状态短签(spec §4.1 定稿映射):idle→「空闲」;charging/waiting→
 * 「垂钓中」;bite/minigame→「上钩!」。结算瞬态(caught/escaped)不引入
 * 第四签——竿仍未收,归「垂钓中」桶,回 idle 翻「空闲」。
 */
export function opponentStatusText(phase: LoopPhase): '空闲' | '垂钓中' | '上钩!' {
  switch (phase) {
    case 'idle':
      return '空闲'
    case 'bite':
    case 'minigame':
      return '上钩!'
    default:
      // charging / waiting / caught / escaped:竿在手(结算瞬态短暂,不作区分)
      return '垂钓中'
  }
}

/** 对方区一帧供给;null = 单人(整元素隐藏) */
export interface OpponentZoneState {
  /** 对方外观色相(0..359);null = 无外观(房主,原色)——圆点走画布面中性令牌 */
  hue: number | null
  /** 对方显示名(GLOSSARY 口径:房主屏「客人」/ 客人屏「房主」,不读存档名) */
  name: string
  /** 对方会话得分(本票恒 0:房主屏 = frame.guestScore,客人屏源在协议外,垂钓票联动) */
  score: number
  /** 三态状态短签(opponentStatusText 派生) */
  status: string
}

export class OpponentZone {
  private readonly root: HTMLElement
  private readonly dotEl: HTMLElement
  private readonly nameEl: HTMLElement
  private readonly scoreEl: HTMLElement
  private readonly statusEl: HTMLElement
  /** 哨兵:undefined = 从未写过(首帧必写);hue 同形(null 是合法值,不能当哨兵) */
  private lastHue: number | null | undefined = undefined
  private lastName: string | undefined = undefined
  private lastScore: number | undefined = undefined
  private lastStatus: string | undefined = undefined
  /** urgent 独立哨兵(false 是合法态不能当哨兵;签变化不连坐类面) */
  private lastUrgent: boolean | undefined = undefined
  private lastHidden: boolean | undefined = undefined

  constructor() {
    this.root = document.getElementById('opponent-zone')!
    this.dotEl = document.getElementById('opponent-dot')!
    this.nameEl = document.getElementById('opponent-name')!
    this.scoreEl = document.getElementById('opponent-score')!
    this.statusEl = document.getElementById('opponent-status')!
  }

  /** 每帧供给:显隐 + 各字段变化才写回(顶栏 span 族哨兵先例) */
  update(state: OpponentZoneState | null): void {
    const hidden = state === null
    if (hidden !== this.lastHidden) {
      this.root.hidden = hidden
      this.lastHidden = hidden
    }
    if (!state) return
    if (state.hue !== this.lastHue) {
      // 动态色相 = 现算 CSS 色(与角色 hueTint 同源换算,见 hueCss);
      // 无外观(房主)走画布面中性令牌,不写字面色值(#48 纪律)
      this.dotEl.style.background = state.hue === null ? 'var(--ui-canvas-text)' : hueCss(state.hue)
      this.lastHue = state.hue
    }
    if (state.name !== this.lastName) {
      this.nameEl.textContent = state.name
      this.lastName = state.name
    }
    if (state.score !== this.lastScore) {
      this.scoreEl.textContent = String(state.score)
      this.lastScore = state.score
    }
    if (state.status !== this.lastStatus) {
      this.statusEl.textContent = state.status
      this.lastStatus = state.status
    }
    // 「上钩!」沿 hint 同款 urgent 脉冲(hud.ts 先例);urgent 态独立哨兵——
    // 同态零写,签在非 urgent 桶内互翻(空闲↔垂钓中)不连坐类面
    const urgent = state.status === '上钩!'
    if (urgent !== this.lastUrgent) {
      this.statusEl.classList.toggle('urgent', urgent)
      this.lastUrgent = urgent
    }
  }
}
