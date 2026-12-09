import { NET_COPY } from '../net/netCopy'

/**
 * 客人断开屏(票 #77,spec #69 §4.3「离场演出」定稿):房主断线(含主动
 * 结束联机 / 直接关闭 / 3s 静默判死)时盖住客人画面的全屏四件套——
 * 标题「连接已断开」+ 副句「与房主的连接已断开,本次联机结束」+ 提示行
 * 「未寄存的渔获已散失,寄存储物箱才可保留」+ 主按钮「返回加入」。
 *
 * - 文案单源 NET_COPY(spec §4.3 照抄),模块写入静态槽位(index.html 提供
 *   空位,#75 遗留的 main.ts 内联「连接已断开」就此收编)。
 * - 「返回加入」= 收屏 + 回调组合根:回加入页(联机面板未联机态);客人主动
 *   「离开房间」不走本屏(主动离开无断开演出,确认摘要在联机面板内)。
 * - 显隐即全部:全屏遮罩纯 DOM,不拦游戏推进(会话已随 netEndSession 散场,
 *   后方世界按单人续行)。
 */
export class DisconnectOverlay {
  private readonly root: HTMLElement
  private readonly titleEl: HTMLElement
  private readonly subEl: HTMLElement
  private readonly hintEl: HTMLElement
  private readonly backBtn: HTMLButtonElement

  constructor(deps: { onBack: () => void }) {
    this.root = document.getElementById('net-disconnect-overlay')!
    this.titleEl = document.getElementById('net-disconnect-title')!
    this.subEl = document.getElementById('net-disconnect-sub')!
    this.hintEl = document.getElementById('net-disconnect-hint')!
    this.backBtn = document.getElementById('net-disconnect-back') as HTMLButtonElement
    this.root.hidden = true // 构造即收屏:显隐不变量在代码侧声明,不依赖标记初值
    this.titleEl.textContent = NET_COPY.disconnectTitle
    this.subEl.textContent = NET_COPY.disconnectSub
    this.hintEl.textContent = NET_COPY.disconnectHint
    this.backBtn.textContent = NET_COPY.disconnectBack
    this.backBtn.addEventListener('click', () => {
      this.hide()
      deps.onBack()
    })
  }

  /** 是否显形(组合根断言用) */
  get visible(): boolean {
    return !this.root.hidden
  }

  /** 显形(断线判定沿调用;重复调用幂等) */
  show(): void {
    this.root.hidden = false
  }

  /** 收屏(返回加入/新会话建立沿调用;重复调用幂等) */
  hide(): void {
    this.root.hidden = true
  }
}
