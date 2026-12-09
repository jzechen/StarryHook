import type { CoreLoop } from '../core/coreLoop'
import { decodePairingCode } from '../net/pairingCode'
import { qrDisplaySizePx } from '../net/qrRender'
import { QrScanSession, type QrCamera, type QrFrameDecoder } from '../net/qrScanSession'
import { NET_COPY, netEntryBlockedReason } from '../net/netCopy'
import { leaveVanishText } from '../net/leaveSummary'
import type { NetRole } from '../net/protocol'
import { multiplayerPanelAllowed } from './multiplayerPanelPolicy'
import { PanelExclusion } from './panelExclusion'

/**
 * 配对端口(组合根实现,票 #71 spec §3.1:信令留组合根)——面板只认这四个
 * 动作,不感知 RTCPeerConnection/SDP 等任何传输概念;实现见 main.ts。
 * QR 主流程(票 #76)复用同一组端口:扫中的文本就是对方的配对码,
 * guestAccept/hostConnect 的解析与校验单点不变。
 */
export interface NetPairingPorts {
  /** 房主「创建房间」:建连预备,产出我的配对码(offer) */
  hostPrepare(): Promise<string>
  /** 客人「连接」:接受房主配对码,产出我的配对码(answer) */
  guestAccept(theirCode: string): Promise<string>
  /** 房主「连接」:接受客人配对码,完成 SDP 交换 */
  hostConnect(theirCode: string): Promise<void>
  /** 拆除当前尝试/会话(返回、关闭、超时、结束联机共用) */
  endSession(): void
}

/** 二维码渲染缝(组合根给真实现 = qrRender.drawQrCanvas;测试桩可编程) */
export type QrRenderFn = (canvas: HTMLCanvasElement, text: string, sidePx: number) => boolean

/** QR 缝(票 #76):相机 + 帧解码 + 二维码渲染,全部注入——node 测试无 getUserMedia */
export interface QrPanelPorts {
  camera: QrCamera
  decoder: QrFrameDecoder
  renderer: QrRenderFn
  now?: () => number
}

/**
 * 连接超时(spec §3.5:配对/连接超时 8–10s,取上限;物理故障统一一条文案顶)。
 * 计时器在面板侧:两端从「对端可建连」起算(客人 = answer 产出;房主 = 扫中
 * answer),连接建立沿(onSessionOpened)清除——与配对码回退态「连接按下起算」
 * 同一刻度:人的动作(拿手机对准)不计入超时,信令换完后的静默才算。
 */
const CONNECT_TIMEOUT_MS = 10_000
/** 复制反馈时长(按钮文案「已复制」短闪) */
const COPY_FEEDBACK_MS = 1200
/** 客人未粘码时的提示(配对码回退态第 2 步前置说明) */
const GUEST_PASTE_FIRST_HINT = '先粘贴房主的配对码,再点「连接」'

type NetPanelState = 'idle' | 'pairing' | 'connected'

/** QR 主流程的四个次态(票 #76,spec §3.3):按角色各两态 */
type QrStage = 'show-offer' | 'scan-answer' | 'scan-offer' | 'show-answer'

/**
 * 外观选席(票 #72,spec §1.1/§2.4):加入屏本地先选外观(色相变体)。
 * 面板只渲染与上报选择;设备本地键的读写归组合根(guestAppearance 单源)。
 */
export interface AppearancePicker {
  /** 色相变体表(加入屏色板序,APPEARANCE_HUES 单源透传) */
  variants: readonly number[]
  /** 当前偏好(面板据此标记选中) */
  hue: number
  /** 点选回调(组合根持久化 + hello 载荷取值) */
  onSelect: (hue: number) => void
}

/**
 * 联机面板(票 #71 配对码回退 + 票 #76 QR 主流程 + 票 #72 外观选席,spec #69 §3.2/§3.3/§3.5):
 * 顶栏「联机」pill 开;未联机态 = 「创建房间」/「加入房间」+ 同一 Wi-Fi 提示行;
 * 配对态双路径并存——
 * - QR 主流程(默认):房主「等待客人加入」offer 大码 → 「扫描客人的码」次态;
 *   客人相机预览「对准房主的二维码」→ 扫中翻转 answer 大码 +「连接中…」;
 * - 配对码回退:两端同构三步(1 复制我的配对码 → 2 粘贴对方的配对码 → 3 连接);
 * 切换钮互转两条路径,不拆当前尝试(码是同一份 SDP)。
 * 连接建立沿:配对面板收起 + 双端 toast「客人已加入」(spec §3.3);对端离开沿回
 * 未联机态;联机中态 = 对方行 + 结束联机/离开房间(回显面已随票 #73 退役)。
 *
 * 面板族先例全沿:PanelExclusion 注册制互斥、入口策略仅 idle 可开
 * (multiplayerPanelPolicy)、ESC/关钮/互斥收起、打开时核心循环照常推进。
 * 收起 ≠ 断开:已连接会话不受面板开合影响,结束走「结束联机/离开房间」。
 * #71 的回显面(echo)已随票 #73 整体退役——会话态上屏归顶栏对方区(spec §4.1)。
 */
export class MultiplayerPanel {
  private readonly entryBtn: HTMLButtonElement
  private readonly panelEl: HTMLElement
  private readonly idleView: HTMLElement
  private readonly pairingView: HTMLElement
  private readonly connectedView: HTMLElement
  private readonly qrViewEl: HTMLElement
  private readonly codeViewEl: HTMLElement
  private readonly qrHostShowEl: HTMLElement
  private readonly qrHostScanEl: HTMLElement
  private readonly qrGuestScanEl: HTMLElement
  private readonly qrGuestAnswerEl: HTMLElement
  private readonly qrCanvasHostEl: HTMLCanvasElement
  private readonly qrCanvasGuestEl: HTMLCanvasElement
  private readonly qrVideoHostEl: HTMLVideoElement
  private readonly qrVideoGuestEl: HTMLVideoElement
  private readonly qrStatusEl: HTMLElement
  private readonly hostScanBtn: HTMLButtonElement
  private readonly hostQrBtn: HTMLButtonElement
  private readonly modeBtn: HTMLButtonElement
  private readonly myCodeEl: HTMLTextAreaElement
  private readonly theirCodeEl: HTMLTextAreaElement
  private readonly copyBtn: HTMLButtonElement
  private readonly connectBtn: HTMLButtonElement
  private readonly backBtn: HTMLButtonElement
  private readonly statusEl: HTMLElement
  private readonly errorEl: HTMLElement
  private readonly peerLineEl: HTMLElement
  private readonly endBtn: HTMLButtonElement
  private readonly leaveBoxEl: HTMLElement
  private readonly leaveLeadEl: HTMLElement
  private readonly leaveLinesEl: HTMLElement
  private readonly leaveHintEl: HTMLElement
  private opened = false
  private state: NetPanelState = 'idle'
  private role: NetRole = 'host'
  /** 配对态双路径:qr 主流程 / code 配对码回退(选择跨重试保留,重开面板不丢) */
  private pairingMode: 'qr' | 'code' = 'qr'
  /** QR 次态(仅 state=pairing ∧ mode=qr 时非空) */
  private qrStage: QrStage | null = null
  /** 防重入:配对端口调用进行中(创建/加入/连接共用一门) */
  private pairingBusy = false
  /** 客人已产出应答码(重复点「连接」按空操作) */
  private guestAccepted = false
  /** 相机扫码会话(仅 QR 扫码态非空;扫中/切换/收起/超时统一收口) */
  private scanSession: QrScanSession | null = null
  /** 大码上次渲染的视口(窗口变化重排的廉价哨兵) */
  private lastQrViewport: { w: number; h: number } | null = null
  private connectTimer: ReturnType<typeof setTimeout> | null = null
  private copyTimer: ReturnType<typeof setTimeout> | null = null
  /** 当前选中外观色相(未提供选席时恒 null) */
  private appearanceHue: number | null = null
  /** 色板钮与其色相的并行表(构造期一次;点选只迁移选中标记) */
  private swatchButtons: { hue: number; el: HTMLButtonElement }[] = []
  /** 对方行写回哨兵(变化才写 DOM,update 每帧调用的廉价守卫) */
  private lastPeerLine: string | undefined = undefined

  /** 渲染外观色板:变体逐一成钮(一次),选中标记随点迁移 */
  private renderAppearance(picker: AppearancePicker): void {
    const wrap = document.getElementById('net-appearance-swatches')!
    if (this.swatchButtons.length === 0) {
      for (const hue of picker.variants) {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.setAttribute('aria-label', `外观色相 ${hue}`)
        btn.style.setProperty('--swatch-hue', String(hue))
        btn.addEventListener('click', () => {
          this.appearanceHue = hue
          this.renderAppearance(picker)
          picker.onSelect(hue)
        })
        wrap.appendChild(btn)
        this.swatchButtons.push({ hue, el: btn })
      }
    }
    for (const swatch of this.swatchButtons) {
      swatch.el.className = swatch.hue === this.appearanceHue ? 'net-hue is-selected' : 'net-hue'
    }
  }

  constructor(
    private deps: {
      core: CoreLoop
      isSecure: boolean
      notify: (text: string) => void
      ports: NetPairingPorts
      qr: QrPanelPorts
      exclusion?: PanelExclusion
      /** 外观选席(票 #72;可选——未提供时面板其余行为不受影响) */
      appearance?: AppearancePicker
      /**
       * 对方竿相状态短签供给(票 #77,spec §3.2「联机中态:显示对方名与状态」;
       * 可选——未提供时对方行保持连接建立沿的基础文案)。供给 = 组合根按会话
       * 事实取对方区同源(opponentStatusText 派生);null = 单人/未进场不缀签。
       */
      peerStatus?: () => string | null
      /**
       * 将消失物品摘要供给(票 #77,spec §3.2「离开房间:主动离开的确认摘要
       * 列出将消失的物品,沿 #62」;可选)。供给 = 组合根读客人会话包镜像
       * (leaveVanishLines 派生);空表 = 面板以「无」占位。
       */
      leaveItems?: () => readonly string[]
    },
  ) {
    deps.exclusion?.register(this)
    this.entryBtn = document.getElementById('net-entry') as HTMLButtonElement
    this.panelEl = document.getElementById('net-panel')!
    this.idleView = document.getElementById('net-idle-view')!
    this.pairingView = document.getElementById('net-pairing-view')!
    this.connectedView = document.getElementById('net-connected-view')!
    this.qrViewEl = document.getElementById('net-qr-view')!
    this.codeViewEl = document.getElementById('net-code-view')!
    this.qrHostShowEl = document.getElementById('net-qr-host-show')!
    this.qrHostScanEl = document.getElementById('net-qr-host-scan')!
    this.qrGuestScanEl = document.getElementById('net-qr-guest-scan')!
    this.qrGuestAnswerEl = document.getElementById('net-qr-guest-answer')!
    this.qrCanvasHostEl = document.getElementById('net-qr-canvas-host') as HTMLCanvasElement
    this.qrCanvasGuestEl = document.getElementById('net-qr-canvas-guest') as HTMLCanvasElement
    this.qrVideoHostEl = document.getElementById('net-qr-video-host') as HTMLVideoElement
    this.qrVideoGuestEl = document.getElementById('net-qr-video-guest') as HTMLVideoElement
    this.qrStatusEl = document.getElementById('net-qr-status')!
    this.hostScanBtn = document.getElementById('net-qr-host-scan-btn') as HTMLButtonElement
    this.hostQrBtn = document.getElementById('net-qr-host-qr-btn') as HTMLButtonElement
    this.modeBtn = document.getElementById('net-pair-mode-btn') as HTMLButtonElement
    this.myCodeEl = document.getElementById('net-my-code') as HTMLTextAreaElement
    this.theirCodeEl = document.getElementById('net-their-code') as HTMLTextAreaElement
    this.copyBtn = document.getElementById('net-copy') as HTMLButtonElement
    this.connectBtn = document.getElementById('net-connect') as HTMLButtonElement
    this.backBtn = document.getElementById('net-back') as HTMLButtonElement
    this.statusEl = document.getElementById('net-status')!
    this.errorEl = document.getElementById('net-error')!
    this.peerLineEl = document.getElementById('net-peer-line')!
    this.endBtn = document.getElementById('net-end') as HTMLButtonElement
    this.leaveBoxEl = document.getElementById('net-leave-box')!
    this.leaveLeadEl = document.getElementById('net-leave-lead')!
    this.leaveLinesEl = document.getElementById('net-leave-lines')!
    this.leaveHintEl = document.getElementById('net-leave-hint')!
    // 离开确认摘要的静态行(文案单源 NET_COPY,spec §3.2;构造期一次)
    this.leaveLeadEl.textContent = NET_COPY.leaveVanishLead
    this.leaveHintEl.textContent = NET_COPY.leaveVanishHint
    ;(document.getElementById('net-leave-cancel') as HTMLButtonElement).textContent = NET_COPY.leaveCancel
    ;(document.getElementById('net-leave-yes') as HTMLButtonElement).textContent = NET_COPY.leaveConfirm
    this.leaveBoxEl.hidden = true
    if (deps.appearance) {
      this.appearanceHue = deps.appearance.hue
      this.renderAppearance(deps.appearance)
    }

    this.entryBtn.addEventListener('click', () => {
      // 不安全上下文先行拦截(spec §3.5:点击联机即拦,不放大写、不开面板)
      const blocked = netEntryBlockedReason(deps.isSecure)
      if (blocked) {
        deps.notify(blocked)
        this.entryBtn.blur()
        return
      }
      if (multiplayerPanelAllowed(deps.core.phase)) this.setOpen(!this.opened)
      ;(document.activeElement as HTMLElement | null)?.blur()
    })
    document.getElementById('net-create')!.addEventListener('click', () => {
      void this.beginHost()
    })
    document.getElementById('net-join')!.addEventListener('click', () => {
      void this.beginGuest()
    })
    this.connectBtn.addEventListener('click', () => {
      void this.onConnect()
    })
    this.copyBtn.addEventListener('click', () => {
      void this.copyMyCode()
    })
    this.backBtn.addEventListener('click', () => {
      this.abortPairing()
    })
    this.hostScanBtn.addEventListener('click', () => {
      this.enterHostScan()
    })
    this.hostQrBtn.addEventListener('click', () => {
      // 「返回我的码」:只切次态,配对尝试不动(客人可能还在扫)
      if (this.qrStage === 'scan-answer') this.enterHostShow()
    })
    this.modeBtn.addEventListener('click', () => {
      this.onTogglePairMode()
    })
    this.endBtn.addEventListener('click', () => {
      this.onEndPressed()
    })
    document.getElementById('net-leave-cancel')!.addEventListener('click', () => {
      this.closeLeaveConfirm()
    })
    document.getElementById('net-leave-yes')!.addEventListener('click', () => {
      // 确认离开:一次确认即拆(spec §3.2),无二次确认
      this.closeLeaveConfirm()
      deps.ports.endSession()
      this.resetToIdle()
    })
  }

  /** 是否打开(组合根 openPanel 列表/ESC 关面板消费) */
  isOpen(): boolean {
    return this.opened
  }

  /**
   * 收起(ESC/点面板外/互斥/离开待机共用):配对尝试一并拆除(半途的建连不留
   * 后台,相机随收口关闭);已连接会话保留——收起 ≠ 结束,结束走「结束联机/
   * 离开房间」。
   */
  close(): void {
    this.setOpen(false)
    if (this.state === 'pairing') {
      this.deps.ports.endSession()
      this.resetToIdle()
    }
  }

  /** 点按是否落在本面板内(组合根「点击面板外关闭」判定用;关闭钮已随 UX 改进移除) */
  owns(target: EventTarget | null): boolean {
    return target instanceof Node && this.panelEl.contains(target)
  }

  /**
   * 连接建立沿(组合根在会话真正建立时调用,票 #72:hello 放行/welcome 到达):
   * 配对面板收起 + 双端 toast「客人已加入」(spec §3.3 定稿);重开面板显示
   * 联机中态。
   */
  onSessionOpened(role: NetRole): void {
    this.clearConnectTimer()
    this.pairingBusy = false
    this.stopScan()
    this.qrStage = null
    this.role = role
    this.state = 'connected'
    this.closeLeaveConfirm()
    this.lastPeerLine = undefined // 新会话首帧必写(哨兵复位)
    this.peerLineEl.textContent = this.basePeerLine()
    this.endBtn.textContent = role === 'host' ? '结束联机' : '离开房间'
    this.showError(null)
    this.renderViews()
    this.setOpen(false)
    this.deps.notify(NET_COPY.guestJoined)
  }

  /** 对端离开沿(组合根 onPeerLeft 接线):回未联机态,可重新开房/加入 */
  onSessionEnded(): void {
    this.clearConnectTimer()
    this.resetToIdle()
  }

  /**
   * 打开面板回到加入页(票 #77:断开屏「返回加入」回加入页,spec §4.3):
   * 沿入口策略「仅 idle 可开」把关,非 idle 静默不开(重开联机 pill 自行可入)。
   */
  openIdle(): void {
    if (!multiplayerPanelAllowed(this.deps.core.phase)) return
    this.resetToIdle()
    this.setOpen(true)
  }

  /**
   * 每帧调用:入口可用性(仅 idle)、离开待机自动收起、扫码 tick(节流解码
   * 在会话内)与大码随窗口变化重排(仅展示态比较两个数字的哨兵)。
   */
  update(core: CoreLoop): void {
    const allowed = multiplayerPanelAllowed(core.phase)
    this.entryBtn.disabled = !allowed
    if (this.opened && !allowed) this.close()
    this.updatePeerLine()
    this.scanSession?.tick()
    if (this.qrStage === 'show-offer' || this.qrStage === 'show-answer') {
      const w = window.innerWidth
      const h = window.innerHeight
      if (!this.lastQrViewport || this.lastQrViewport.w !== w || this.lastQrViewport.h !== h) {
        this.renderQrCanvas(this.qrStage === 'show-offer' ? this.qrCanvasHostEl : this.qrCanvasGuestEl)
      }
    }
  }

  /** 对方行随帧翻状态签(spec §3.2「显示对方名与状态」):变化才写 DOM(哨兵) */
  private updatePeerLine(): void {
    if (this.state !== 'connected') return
    const status = this.deps.peerStatus?.() ?? null
    const line = status === null ? this.basePeerLine() : `${this.basePeerLine()} · ${status}`
    if (line === this.lastPeerLine) return
    this.lastPeerLine = line
    this.peerLineEl.textContent = line
  }

  // —— 会话生命周期:结束联机 / 离开房间(票 #77,spec §3.2 联机中态) ——

  /** 对方行基础文案(连接建立沿与每帧 update 共用;状态签缀尾) */
  private basePeerLine(): string {
    return this.role === 'host' ? '已连接 · 对方:客人' : '已连接 · 对方:房主'
  }

  /** 「结束联机」(房主)/「离开房间」(客人):客人先出确认摘要,房主即拆 */
  private onEndPressed(): void {
    if (this.role === 'guest') {
      this.openLeaveConfirm()
      return
    }
    this.deps.ports.endSession()
    this.resetToIdle()
  }

  /** 打开确认摘要:引导行 + 将消失物品(顿号串接,空包「无」占位)+ 保留说明 */
  private openLeaveConfirm(): void {
    const items = this.deps.leaveItems?.() ?? []
    this.leaveLinesEl.textContent = leaveVanishText(items) ?? NET_COPY.leaveVanishNone
    this.leaveBoxEl.hidden = false
  }

  /** 收起确认摘要(取消/确认/会话散场沿共用) */
  private closeLeaveConfirm(): void {
    this.leaveBoxEl.hidden = true
  }

  // —— 配对入口(两条路径共用同一组端口) ——

  private async beginHost(): Promise<void> {
    if (this.pairingBusy) return
    this.pairingBusy = true
    this.state = 'pairing'
    this.role = 'host'
    this.guestAccepted = false
    this.myCodeEl.value = ''
    this.theirCodeEl.value = ''
    this.showError(null)
    this.statusEl.textContent = '正在生成配对码…'
    this.qrStage = 'show-offer' // 准备期即立壳,生成完成沿画大码(无空白闪烁)
    this.renderViews()
    try {
      this.myCodeEl.value = await this.deps.ports.hostPrepare()
      if (this.pairingMode === 'qr') {
        this.enterHostShow()
      } else {
        this.statusEl.textContent = NET_COPY.waitingPeer
      }
    } catch {
      this.statusEl.textContent = ''
      this.showError(NET_COPY.pairingFailed)
      this.resetToIdle()
    } finally {
      this.pairingBusy = false
    }
  }

  private beginGuest(): void {
    if (this.pairingBusy) return
    this.state = 'pairing'
    this.role = 'guest'
    this.guestAccepted = false
    this.myCodeEl.value = ''
    this.theirCodeEl.value = ''
    this.showError(null)
    if (this.pairingMode === 'qr') {
      this.enterGuestScan()
    } else {
      // 客人第 1 步的配对码要等第 2 步粘贴后才产得出(answer 依赖 offer)——
      // 两端同构面板,时序分岔在此:先粘贴,「连接」生成我的配对码
      this.statusEl.textContent = GUEST_PASTE_FIRST_HINT
      this.renderViews()
    }
  }

  // —— QR 次态迁移(spec §3.3 四态;所有迁移统一收相机与视图) ——

  private enterHostShow(): void {
    this.stopScan()
    this.qrStage = 'show-offer'
    this.renderViews()
    this.renderQrCanvas(this.qrCanvasHostEl)
    this.qrStatusEl.textContent = NET_COPY.qrHostShowStatus
  }

  private enterHostScan(): void {
    if (this.state !== 'pairing' || this.pairingBusy || this.role !== 'host' || this.pairingMode !== 'qr') return
    this.stopScan()
    this.qrStage = 'scan-answer'
    this.renderViews()
    this.qrStatusEl.textContent = NET_COPY.qrHostScanStatus
    this.startScan(this.qrVideoHostEl)
  }

  private enterGuestScan(): void {
    this.stopScan()
    this.qrStage = 'scan-offer'
    this.renderViews()
    this.qrStatusEl.textContent = NET_COPY.qrGuestScanStatus
    this.startScan(this.qrVideoGuestEl)
  }

  private enterGuestAnswer(): void {
    this.stopScan()
    this.qrStage = 'show-answer'
    this.renderViews()
    this.renderQrCanvas(this.qrCanvasGuestEl)
    this.qrStatusEl.textContent = NET_COPY.qrGuestAnswerStatus
  }

  // —— 扫码会话(内容校验在此处:角色码定向,非本侧的码静默忽略继续扫) ——

  private startScan(video: HTMLVideoElement): void {
    this.stopScan()
    this.scanSession = new QrScanSession({
      camera: this.deps.qr.camera,
      decoder: this.deps.qr.decoder,
      video,
      onText: text => this.onScannedText(text),
      onError: err => this.onCameraError(err),
      now: this.deps.qr.now,
    })
  }

  private stopScan(): void {
    this.scanSession?.close()
    this.scanSession = null
  }

  /** 扫码采纳判定(会话按返回值决定收场):非本角色的码/垃圾内容忽略继续扫 */
  private onScannedText(text: string): boolean {
    const parsed = decodePairingCode(text)
    if (!parsed || this.pairingBusy) return false
    if (this.role === 'host') {
      // 扫到自己的 offer(反光/回扫)或垃圾内容:忽略,相机继续
      if (parsed.kind !== 'answer' || this.qrStage !== 'scan-answer') return false
      void this.acceptGuestAnswer(text)
      return true
    }
    if (parsed.kind !== 'offer' || this.qrStage !== 'scan-offer') return false
    void this.acceptHostOffer(text)
    return true
  }

  private async acceptGuestAnswer(text: string): Promise<void> {
    this.pairingBusy = true
    this.stopScan()
    try {
      await this.deps.ports.hostConnect(text)
      this.qrStatusEl.textContent = NET_COPY.qrGuestAnswerStatus
      // 连接窗口开闸(spec §3.5:8–10s 超时,统一文案)
      this.startConnectTimer()
    } catch {
      this.showError(NET_COPY.pairingFailed)
      this.enterHostShow()
    } finally {
      this.pairingBusy = false
    }
  }

  private async acceptHostOffer(text: string): Promise<void> {
    this.pairingBusy = true
    this.stopScan()
    try {
      this.myCodeEl.value = await this.deps.ports.guestAccept(text)
      this.guestAccepted = true
      this.enterGuestAnswer()
      this.startConnectTimer()
    } catch {
      this.showError(NET_COPY.pairingFailed)
      this.enterGuestScan()
    } finally {
      this.pairingBusy = false
    }
  }

  /** 相机不可用(spec §3.5 定稿文案):客人自动落配对码回退;房主回大码(QR 仍可被扫) */
  private onCameraError(_err: unknown): void {
    this.stopScan()
    this.showError(NET_COPY.cameraUnavailable)
    if (this.role === 'guest') {
      this.useCodeMode()
    } else {
      this.enterHostShow()
    }
  }

  // —— 双路径切换(码是同一份 SDP,切换不拆尝试) ——

  private onTogglePairMode(): void {
    if (this.state !== 'pairing') return
    if (this.pairingMode === 'qr') {
      this.useCodeMode()
      return
    }
    this.pairingMode = 'qr'
    if (this.role === 'host') {
      this.enterHostShow()
    } else if (this.guestAccepted) {
      this.enterGuestAnswer()
    } else {
      this.enterGuestScan()
    }
  }

  private useCodeMode(): void {
    this.stopScan()
    this.pairingMode = 'code'
    this.qrStage = null
    this.statusEl.textContent = this.role === 'guest' && !this.guestAccepted ? GUEST_PASTE_FIRST_HINT : NET_COPY.waitingPeer
    this.renderViews()
  }

  // —— 配对码回退态(票 #71 形态,行为逐位保留) ——

  private async onConnect(): Promise<void> {
    if (this.state !== 'pairing' || this.pairingBusy) return
    const theirCode = this.theirCodeEl.value
    // 粘贴校验(第 2 步):无法识别行内反馈,端口不被调用
    if (!decodePairingCode(theirCode)) {
      this.showError(NET_COPY.badCode)
      return
    }
    this.showError(null)
    this.pairingBusy = true
    try {
      if (this.role === 'guest') {
        if (this.guestAccepted) {
          this.statusEl.textContent = NET_COPY.waitingPeer
          return
        }
        this.statusEl.textContent = '正在生成配对码…'
        this.myCodeEl.value = await this.deps.ports.guestAccept(theirCode)
        this.guestAccepted = true
        this.statusEl.textContent = NET_COPY.waitingPeer
      } else {
        this.statusEl.textContent = NET_COPY.qrGuestAnswerStatus
        await this.deps.ports.hostConnect(theirCode)
        this.statusEl.textContent = NET_COPY.qrGuestAnswerStatus
      }
      // 连接窗口开闸(spec §3.5:8–10s 超时,统一文案)
      this.startConnectTimer()
    } catch {
      this.showError(NET_COPY.badCode)
      this.statusEl.textContent = ''
    } finally {
      this.pairingBusy = false
    }
  }

  /** 配对超时(spec §3.5 定稿文案):拆除尝试回未联机态,可重开重试 */
  private startConnectTimer(): void {
    this.clearConnectTimer()
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null
      this.deps.ports.endSession()
      this.deps.notify(NET_COPY.connectTimeout)
      this.resetToIdle()
    }, CONNECT_TIMEOUT_MS)
  }

  private async copyMyCode(): Promise<void> {
    const code = this.myCodeEl.value
    if (!code) return
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(code)
      } else {
        this.myCodeEl.select()
      }
    } catch {
      this.myCodeEl.select()
    }
    this.copyBtn.textContent = '已复制'
    if (this.copyTimer !== null) clearTimeout(this.copyTimer)
    this.copyTimer = setTimeout(() => {
      this.copyTimer = null
      this.copyBtn.textContent = '复制'
    }, COPY_FEEDBACK_MS)
  }

  private abortPairing(): void {
    this.deps.ports.endSession()
    this.resetToIdle()
  }

  private resetToIdle(): void {
    this.stopScan()
    this.state = 'idle'
    this.pairingBusy = false
    this.guestAccepted = false
    this.qrStage = null
    this.closeLeaveConfirm()
    this.myCodeEl.value = ''
    this.theirCodeEl.value = ''
    this.statusEl.textContent = ''
    this.showError(null)
    this.renderViews()
  }

  private showError(text: string | null): void {
    if (text === null) {
      this.errorEl.hidden = true
      this.errorEl.textContent = ''
      return
    }
    this.errorEl.hidden = false
    this.errorEl.textContent = text
  }

  private clearConnectTimer(): void {
    if (this.connectTimer !== null) {
      clearTimeout(this.connectTimer)
      this.connectTimer = null
    }
  }

  /** 大码渲染(失败 = 超容量等):自动落配对码回退,不留在空 QR 态。
   *  边长 = 显示策略按实测顶沿钳制(顶沿由上方 chrome 决定,面板顶锚定下与
   *  画布自身尺寸无关;renderViews 已先行使画布可见,rect 可量) */
  private renderQrCanvas(canvas: HTMLCanvasElement): void {
    const text = this.myCodeEl.value
    if (text === '') return
    const w = window.innerWidth
    const h = window.innerHeight
    this.lastQrViewport = { w, h }
    const top = canvas.getBoundingClientRect().top
    const ok = this.deps.qr.renderer(canvas, text, qrDisplaySizePx(w, h, top))
    if (!ok) this.useCodeMode()
  }

  private renderViews(): void {
    this.idleView.hidden = this.state !== 'idle'
    this.pairingView.hidden = this.state !== 'pairing'
    this.connectedView.hidden = this.state !== 'connected'
    const qr = this.state === 'pairing' && this.pairingMode === 'qr'
    this.qrViewEl.hidden = !qr
    this.codeViewEl.hidden = !(this.state === 'pairing' && this.pairingMode === 'code')
    this.qrHostShowEl.hidden = !(qr && this.qrStage === 'show-offer')
    this.qrHostScanEl.hidden = !(qr && this.qrStage === 'scan-answer')
    this.qrGuestScanEl.hidden = !(qr && this.qrStage === 'scan-offer')
    this.qrGuestAnswerEl.hidden = !(qr && this.qrStage === 'show-answer')
    this.hostScanBtn.hidden = !(qr && this.qrStage === 'show-offer')
    this.hostQrBtn.hidden = !(qr && this.qrStage === 'scan-answer')
    this.modeBtn.textContent = this.pairingMode === 'qr' ? NET_COPY.switchToPairingCode : NET_COPY.switchToQr
  }

  private setOpen(open: boolean): void {
    this.opened = open
    this.panelEl.hidden = !open
    if (open) this.exclusion?.notifyOpened(this)
  }

  private get exclusion(): PanelExclusion | undefined {
    return this.deps.exclusion
  }
}
