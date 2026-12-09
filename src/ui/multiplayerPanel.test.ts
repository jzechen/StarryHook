import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { CoreLoop } from '../core/coreLoop'
import { Rng } from '../core/rng'
import { encodePairingCode } from '../net/pairingCode'
import { NET_COPY } from '../net/netCopy'
import { MultiplayerPanel, type NetPairingPorts, type QrPanelPorts } from './multiplayerPanel'

/**
 * 联机面板(票 #71,spec #69 §3.2 入口 + §3.3 配对码三步 + §3.5 拦截):
 * 测试环境为 node(无 DOM),沿 shopPanel.test.ts 的最小桩替身哲学——
 * 面板只消费 getElementById 的极小子集(hidden/textContent/value/disabled/
 * addEventListener),行为断言全部走公开缝(open/close/update/回显/回调);
 * DOM 结构本身(三步布局/文案静态位)由实机冒烟自查(见实现票报告)。
 */

class StubElement {
  readonly listeners = new Map<string, (() => void)[]>()
  hidden = false
  textContent = ''
  value = ''
  disabled = false
  className = ''
  readonly style = { setProperty: (_name: string, _value: string) => {} }
  readonly children: StubElement[] = []
  addEventListener(type: string, cb: () => void): void {
    const list = this.listeners.get(type) ?? []
    list.push(cb)
    this.listeners.set(type, list)
  }
  setAttribute(_name: string, _value: string): void {}
  appendChild(child: StubElement): void {
    this.children.push(child)
  }
  blur(): void {}
  click(): void {
    for (const cb of this.listeners.get('click') ?? []) cb()
  }
  /** 大码画布顶沿(大码尺寸钳制的实测入参;测试按需改写) */
  getBoundingClientRect = (): { top: number } => ({ top: stubRectTop })
}

/** 桩元素的 getBoundingClientRect().top(大码钳制测试注入) */
let stubRectTop = 0

let byId: Map<string, StubElement>

beforeEach(() => {
  byId = new Map()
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
  })
})

/** 取元素:统一走桩 document(按需创建),不直查 map 漏掉面板未取用的静态位 */
function el(id: string): StubElement {
  return document.getElementById(id) as unknown as StubElement
}

/** 端口桩:全部 resolve,调用记录可断言(Mock 类型显式标注可调用签名) */
interface PortsStub extends NetPairingPorts {
  hostPrepare: Mock<() => Promise<string>>
  guestAccept: Mock<(code: string) => Promise<string>>
  hostConnect: Mock<(code: string) => Promise<void>>
  endSession: Mock<() => void>
}

function stubPorts(): PortsStub {
  return {
    hostPrepare: vi.fn(async () => 'CODE-OFFER'),
    guestAccept: vi.fn(async () => 'CODE-ANSWER'),
    hostConnect: vi.fn(async () => {}),
    endSession: vi.fn(),
  }
}

/** QR 端口桩:相机/解码器/渲染器全可编程(扫码态行为断言的注入缝) */
interface QrStub extends QrPanelPorts {
  camera: { open: Mock<() => Promise<void>>; close: Mock<() => void>; openCalls: number; closeCalls: number }
  decoder: { decode: Mock<() => string | null> }
  renderer: Mock<(canvas: HTMLCanvasElement, text: string, sidePx: number) => boolean>
}

function stubQr(): QrStub {
  const camera = {
    open: vi.fn(async () => {}),
    close: vi.fn(() => {}),
    openCalls: 0,
    closeCalls: 0,
  }
  camera.open.mockImplementation(async () => {
    camera.openCalls++
  })
  camera.close.mockImplementation(() => {
    camera.closeCalls++
  })
  return {
    camera: camera as QrStub['camera'],
    decoder: { decode: vi.fn(() => null) },
    renderer: vi.fn(() => true) as QrStub['renderer'],
  }
}

function makePanel(
  ports = stubPorts(),
  opts: {
    isSecure?: boolean
    qr?: QrStub
    appearance?: { variants: readonly number[]; hue: number; onSelect: (hue: number) => void }
  } = {},
): { panel: MultiplayerPanel; notify: ReturnType<typeof vi.fn>; core: CoreLoop; qr: QrStub } {
  const notify = vi.fn()
  const core = new CoreLoop(new Rng(1))
  const qr = opts.qr ?? stubQr()
  vi.stubGlobal('window', { innerWidth: 800, innerHeight: 360 })
  const panel = new MultiplayerPanel({
    core,
    isSecure: opts.isSecure ?? true,
    notify,
    ports,
    qr,
    appearance: opts.appearance,
  })
  return { panel, notify, core, qr }
}

/** 合法形态的配对码(真实编码器产出;面板只做形状校验,内容归端口解析) */
const VALID_CODE = encodePairingCode('offer', 'v=0\r\no=- test\r\n')
/** 合法形态的应答码(客人/房主扫码态的定向校验用) */
const VALID_ANSWER = encodePairingCode('answer', 'v=0\r\no=- test\r\n')

describe('联机入口:互斥面板族 + 仅 idle 可开(票 #71)', () => {
  it('待机点「联机」开面板;再点收起(开合可用)', () => {
    const { panel } = makePanel()
    expect(panel.isOpen()).toBe(false)
    el('net-entry').click()
    expect(panel.isOpen()).toBe(true)
    el('net-entry').click()
    expect(panel.isOpen()).toBe(false)
  })

  it('非待机:入口置灰且已打开面板自动收起(仅 idle 可开,与面板族同规)', () => {
    const { panel } = makePanel()
    el('net-entry').click()
    expect(panel.isOpen()).toBe(true)
    expect(el('net-entry').disabled).toBe(false)
    // 垂钓进行中(离开 idle):自动收起 + 入口置灰
    panel.update({ phase: 'waiting' } as unknown as CoreLoop)
    expect(panel.isOpen()).toBe(false)
    expect(el('net-entry').disabled).toBe(true)
  })

  it('未联机态:创建房间/加入房间两动作与同一 Wi-Fi 提示行齐备', () => {
    makePanel()
    el('net-entry').click()
    expect(el('net-idle-view').hidden).toBe(false)
    expect(el('net-create')).toBeDefined()
    expect(el('net-join')).toBeDefined()
    expect(el('net-wifi-hint')).toBeDefined()
  })
})

describe('不安全上下文拦截(spec §3.5:点击联机即拦)', () => {
  it('http 非 localhost:点联机不开面板,提示定稿文案', () => {
    const { panel, notify } = makePanel(stubPorts(), { isSecure: false })
    el('net-entry').click()
    expect(panel.isOpen()).toBe(false)
    expect(notify).toHaveBeenCalledWith(NET_COPY.insecureContext)
  })

  it('https/localhost:正常放行(面板可开,不提示)', () => {
    const { panel, notify } = makePanel(stubPorts(), { isSecure: true })
    el('net-entry').click()
    expect(panel.isOpen()).toBe(true)
    expect(notify).not.toHaveBeenCalled()
  })
})

describe('配对码三步面板(spec §3.3:两端同构 1 复制 → 2 粘贴 → 3 连接;#76 起为回退路径)', () => {
  it('房主:创建房间 → hostPrepare 产出我的配对码(第 1 步),进入配对态', async () => {
    const ports = stubPorts()
    makePanel(ports)
    el('net-entry').click()
    el('net-create').click()
    el('net-pair-mode-btn').click() // #76:默认 QR 主流程,配对码三步为回退路径
    await vi.waitFor(() => {
      expect(el('net-my-code').value).toBe('CODE-OFFER')
    })
    expect(ports.hostPrepare).toHaveBeenCalledTimes(1)
    expect(el('net-pairing-view').hidden).toBe(false)
    expect(el('net-idle-view').hidden).toBe(true)
    expect(el('net-code-view').hidden).toBe(false)
  })

  it('客人:加入房间 → 粘贴房主码后「连接」→ guestAccept 产出我的配对码', async () => {
    const ports = stubPorts()
    makePanel(ports)
    el('net-entry').click()
    el('net-join').click()
    el('net-pair-mode-btn').click()
    el('net-their-code').value = VALID_CODE
    el('net-connect').click()
    await vi.waitFor(() => {
      expect(el('net-my-code').value).toBe('CODE-ANSWER')
    })
    expect(ports.guestAccept).toHaveBeenCalledWith(VALID_CODE)
  })

  it('房主:粘贴客人配对码 → hostConnect 完成配对', async () => {
    const ports = stubPorts()
    makePanel(ports)
    el('net-entry').click()
    el('net-create').click()
    el('net-pair-mode-btn').click()
    await vi.waitFor(() => expect(el('net-my-code').value).toBe('CODE-OFFER'))
    el('net-their-code').value = VALID_CODE
    el('net-connect').click()
    await vi.waitFor(() => expect(ports.hostConnect).toHaveBeenCalledWith(VALID_CODE))
  })

  it('粘贴无法识别的文本:行内反馈,端口不被调用', async () => {
    const ports = stubPorts()
    makePanel(ports)
    el('net-entry').click()
    el('net-join').click()
    el('net-pair-mode-btn').click()
    el('net-their-code').value = '不是配对码'
    el('net-connect').click()
    await Promise.resolve()
    expect(ports.guestAccept).not.toHaveBeenCalled()
    expect(el('net-error').hidden).toBe(false)
    expect(el('net-error').textContent).toBe(NET_COPY.badCode)
  })

  it('返回:配对尝试拆除(端口 endSession),面板回未联机态', () => {
    const ports = stubPorts()
    makePanel(ports)
    el('net-entry').click()
    el('net-create').click()
    el('net-back').click()
    expect(ports.endSession).toHaveBeenCalledTimes(1)
    expect(el('net-idle-view').hidden).toBe(false)
    expect(el('net-pairing-view').hidden).toBe(true)
  })

  it('配对面板收起逻辑:关闭面板(ESC/互斥路径)时配对尝试一并拆除', () => {
    const ports = stubPorts()
    const { panel } = makePanel(ports)
    el('net-entry').click()
    el('net-create').click()
    panel.close()
    expect(panel.isOpen()).toBe(false)
    expect(ports.endSession).toHaveBeenCalledTimes(1)
  })
})

describe('连接建立沿:面板收起 + 双端 toast(票 #71 最小验证面)', () => {
  it('双端 toast 文案 = NET_COPY.guestJoined(spec §3.3 定稿,文案单源)', () => {
    const { panel, notify } = makePanel()
    panel.onSessionOpened('host')
    expect(notify).toHaveBeenCalledWith(NET_COPY.guestJoined)
    const guest = makePanel()
    guest.panel.onSessionOpened('guest')
    expect(guest.notify).toHaveBeenCalledWith(NET_COPY.guestJoined)
  })

  it('onSessionOpened → 面板自动收起,重开显示联机中态(对方行/结束钮按角色分流)', () => {
    const { panel } = makePanel()
    el('net-entry').click()
    panel.onSessionOpened('host')
    expect(panel.isOpen()).toBe(false)
    expect(el('net-connected-view').hidden).toBe(false)
    expect(el('net-peer-line').textContent).toContain('客人')
    expect(el('net-end').textContent).toBe('结束联机')
    el('net-entry').click()
    expect(panel.isOpen()).toBe(true)
    expect(el('net-connected-view').hidden).toBe(false)
  })

  it('客人侧:离开房间(主动离开按钮文案按角色分流)', () => {
    const { panel } = makePanel()
    panel.onSessionOpened('guest')
    expect(el('net-peer-line').textContent).toContain('房主')
    expect(el('net-end').textContent).toBe('离开房间')
  })

  it('对端离开沿:回未联机态(状态复位可用)', () => {
    const { panel } = makePanel()
    panel.onSessionOpened('host')
    panel.onSessionEnded()
    expect(el('net-idle-view').hidden).toBe(false)
    expect(el('net-connected-view').hidden).toBe(true)
  })

  it('已连接时关闭面板(ESC/互斥)不断开会话:重开仍在联机中态', () => {
    const { panel } = makePanel()
    panel.onSessionOpened('host')
    el('net-entry').click() // 重开
    panel.close()
    el('net-entry').click()
    expect(el('net-connected-view').hidden).toBe(false)
  })
})


describe('联机中态:对方行状态短签(票 #77,spec §3.2「显示对方名与状态」)', () => {
  function makePanelWithPeerStatus(peerStatus: () => string | null) {
    const notify = vi.fn()
    const core = new CoreLoop(new Rng(1))
    vi.stubGlobal('window', { innerWidth: 800, innerHeight: 360 })
    const panel = new MultiplayerPanel({
      core,
      isSecure: true,
      notify,
      ports: stubPorts(),
      qr: stubQr(),
      peerStatus,
    })
    return { panel, core }
  }

  it('每帧 update 把对方竿相状态签缀到对方行(空闲)', () => {
    const { panel, core } = makePanelWithPeerStatus(() => '空闲')
    panel.onSessionOpened('host')
    panel.update(core)
    expect(el('net-peer-line').textContent).toBe('已连接 · 对方:客人 · 空闲')
  })

  it('状态随供给翻签(上钩!),供给 null 时维持基础行不缀签', () => {
    let status: string | null = '垂钓中'
    const { panel, core } = makePanelWithPeerStatus(() => status)
    panel.onSessionOpened('guest')
    panel.update(core)
    expect(el('net-peer-line').textContent).toBe('已连接 · 对方:房主 · 垂钓中')
    status = '上钩!'
    panel.update(core)
    expect(el('net-peer-line').textContent).toBe('已连接 · 对方:房主 · 上钩!')
    status = null
    panel.update(core)
    expect(el('net-peer-line').textContent).toBe('已连接 · 对方:房主')
  })

  it('未供给 peerStatus(可选依赖):对方行保持连接建立沿的基础文案', () => {
    const { panel, core } = makePanel()
    panel.onSessionOpened('host')
    panel.update(core)
    expect(el('net-peer-line').textContent).toBe('已连接 · 对方:客人')
  })
})

describe('客人「离开房间」一次确认摘要(票 #77,spec §3.2 沿 #62:列出将消失的物品)', () => {
  /** 直入联机中态(客人)+ 离场摘要供给:连接建立沿语义与线上同一缝 */
  function makeJoinedGuest(items: () => readonly string[] = () => []) {
    const ports = stubPorts()
    const core = new CoreLoop(new Rng(1))
    vi.stubGlobal('window', { innerWidth: 800, innerHeight: 360 })
    const panel = new MultiplayerPanel({
      core,
      isSecure: true,
      notify: vi.fn(),
      ports,
      qr: stubQr(),
      leaveItems: items,
    })
    panel.onSessionOpened('guest')
    return { panel, ports }
  }

  it('客人点「离开房间」:先出确认摘要(引导行 + 物品 + 保留说明),不拆会话', () => {
    const { ports } = makeJoinedGuest(() => ['铅坠鲶·银星 ×2', '河蚌珍珠 ×3'])
    el('net-end').click()
    expect(el('net-leave-box').hidden).toBe(false)
    expect(el('net-leave-lead').textContent).toBe(NET_COPY.leaveVanishLead)
    expect(el('net-leave-lines').textContent).toBe('铅坠鲶·银星 ×2、河蚌珍珠 ×3')
    expect(el('net-leave-hint').textContent).toBe(NET_COPY.leaveVanishHint)
    expect(el('net-leave-yes').textContent).toBe(NET_COPY.leaveConfirm)
    expect(el('net-leave-cancel').textContent).toBe(NET_COPY.leaveCancel)
    expect(ports.endSession).not.toHaveBeenCalled()
  })

  it('空包:摘要以「无」占位(没有将消失的物品也照走确认)', () => {
    makeJoinedGuest(() => [])
    el('net-end').click()
    expect(el('net-leave-lines').textContent).toBe(NET_COPY.leaveVanishNone)
  })

  it('确认「离开」:拆会话(端口 endSession 恰一次)且回未联机态', () => {
    const { ports } = makeJoinedGuest(() => ['小白条 ×1'])
    el('net-end').click()
    el('net-leave-yes').click()
    expect(ports.endSession).toHaveBeenCalledTimes(1)
    expect(el('net-idle-view').hidden).toBe(false)
    expect(el('net-leave-box').hidden).toBe(true)
  })

  it('「取消」:收摘要回联机中态,会话不动', () => {
    const { ports } = makeJoinedGuest(() => ['小白条 ×1'])
    el('net-end').click()
    el('net-leave-cancel').click()
    expect(el('net-leave-box').hidden).toBe(true)
    expect(el('net-connected-view').hidden).toBe(false)
    expect(ports.endSession).not.toHaveBeenCalled()
  })

  it('会话散场沿(onSessionEnded):确认摘要一并收起', () => {
    const { panel } = makeJoinedGuest(() => [])
    el('net-end').click()
    panel.onSessionEnded()
    expect(el('net-leave-box').hidden).toBe(true)
    expect(el('net-idle-view').hidden).toBe(false)
  })

  it('房主「结束联机」:立即拆会话,无确认摘要', () => {
    const ports = stubPorts()
    const { panel } = makePanel(ports)
    panel.onSessionOpened('host')
    el('net-end').click()
    expect(ports.endSession).toHaveBeenCalledTimes(1)
    expect(el('net-leave-box').hidden).toBe(true)
    expect(el('net-idle-view').hidden).toBe(false)
  })
})

describe('QR 主流程 · 房主两态(spec §3.3:等待客人加入 → 扫描客人的码)', () => {
  it('创建房间 → offer 大码渲染(show-offer),状态行「请客人扫描此码」,配对码视图收起', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-create').click()
    panel.update(core) // tick:QR 渲染挂 update
    await vi.waitFor(() => expect(qr.renderer).toHaveBeenCalled())
    expect(qr.renderer).toHaveBeenCalledWith(
      el('net-qr-canvas-host') as unknown as HTMLCanvasElement,
      'CODE-OFFER',
      expect.any(Number),
    )
    expect(el('net-qr-view').hidden).toBe(false)
    expect(el('net-qr-host-show').hidden).toBe(false)
    expect(el('net-qr-host-scan').hidden).toBe(true)
    expect(el('net-code-view').hidden).toBe(true)
    expect(el('net-qr-status').textContent).toBe(NET_COPY.qrHostShowStatus)
  })

  it('「扫描客人的码」→ 相机开启 + 次态可见(状态行「对准客人的二维码」)', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-create').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.renderer).toHaveBeenCalled())
    el('net-qr-host-scan-btn').click()
    panel.update(core) // tick:开相机
    await vi.waitFor(() => expect(qr.camera.open).toHaveBeenCalled())
    expect(el('net-qr-host-scan').hidden).toBe(false)
    expect(el('net-qr-host-show').hidden).toBe(true)
    expect(el('net-qr-status').textContent).toBe(NET_COPY.qrHostScanStatus)
    expect(el('net-qr-host-scan-btn').hidden).toBe(true)
  })

  it('扫中 answer 码:相机收 + hostConnect(免粘贴)+「连接中…」', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-create').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.renderer).toHaveBeenCalled())
    el('net-qr-host-scan-btn').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.camera.open).toHaveBeenCalled())
    qr.decoder.decode.mockReturnValueOnce(VALID_ANSWER)
    panel.update(core)
    await vi.waitFor(() => expect(ports.hostConnect).toHaveBeenCalledWith(VALID_ANSWER))
    expect(qr.camera.close).toHaveBeenCalled()
    expect(el('net-qr-status').textContent).toBe(NET_COPY.qrGuestAnswerStatus)
  })

  it('扫中 offer 码(自己的码反光)或垃圾内容:静默忽略,继续扫', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-create').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.renderer).toHaveBeenCalled())
    el('net-qr-host-scan-btn').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.camera.open).toHaveBeenCalled())
    qr.decoder.decode.mockReturnValueOnce(VALID_CODE)
    panel.update(core)
    await Promise.resolve()
    qr.decoder.decode.mockReturnValueOnce('不是二维码')
    panel.update(core)
    await Promise.resolve()
    expect(ports.hostConnect).not.toHaveBeenCalled()
    expect(qr.camera.close).not.toHaveBeenCalled()
    expect(el('net-qr-host-scan').hidden).toBe(false)
  })

  it('「返回我的码」:收相机回 show-offer,offer 大码重现,尝试不拆除', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-create').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.renderer).toHaveBeenCalled())
    el('net-qr-host-scan-btn').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.camera.open).toHaveBeenCalled())
    el('net-qr-host-qr-btn').click()
    expect(qr.camera.close).toHaveBeenCalled()
    expect(el('net-qr-host-show').hidden).toBe(false)
    expect(el('net-qr-host-scan').hidden).toBe(true)
    expect(el('net-qr-status').textContent).toBe(NET_COPY.qrHostShowStatus)
    expect(ports.endSession).not.toHaveBeenCalled()
  })

  it('hostConnect 抛错:行内 pairingFailed,回 show-offer(offer 仍有效,可再扫)', async () => {
    const ports = stubPorts()
    ports.hostConnect.mockRejectedValueOnce(new Error('not an answer code'))
    const { panel, core, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-create').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.renderer).toHaveBeenCalled())
    el('net-qr-host-scan-btn').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.camera.open).toHaveBeenCalled())
    qr.decoder.decode.mockReturnValueOnce(VALID_ANSWER)
    panel.update(core)
    await vi.waitFor(() => expect(el('net-error').textContent).toBe(NET_COPY.pairingFailed))
    expect(el('net-qr-host-show').hidden).toBe(false)
    expect(ports.endSession).not.toHaveBeenCalled()
  })

  it('扫码态相机不可用:行内相机文案 + 房主回 show-offer(QR 仍在,客人可继续扫)', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    qr.camera.open.mockRejectedValueOnce(new Error('NotAllowedError'))
    el('net-entry').click()
    el('net-create').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.renderer).toHaveBeenCalled())
    el('net-qr-host-scan-btn').click()
    panel.update(core)
    await vi.waitFor(() => expect(el('net-error').textContent).toBe(NET_COPY.cameraUnavailable))
    expect(el('net-qr-host-show').hidden).toBe(false)
    expect(el('net-qr-host-scan').hidden).toBe(true)
  })
})

describe('QR 主流程 · 客人两态(spec §3.3:相机预览 → 翻转 answer + 连接中…)', () => {
  it('加入房间 → 相机开启 + 扫码态(状态行「对准房主的二维码」)', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-join').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.camera.open).toHaveBeenCalled())
    expect(el('net-qr-guest-scan').hidden).toBe(false)
    expect(el('net-qr-host-show').hidden).toBe(true)
    expect(el('net-qr-status').textContent).toBe(NET_COPY.qrGuestScanStatus)
  })

  it('扫中 offer 码:相机收 + guestAccept + 翻转 answer 大码 +「连接中…」', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-join').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.camera.open).toHaveBeenCalled())
    qr.decoder.decode.mockReturnValueOnce(VALID_CODE)
    panel.update(core)
    await vi.waitFor(() => expect(ports.guestAccept).toHaveBeenCalledWith(VALID_CODE))
    await vi.waitFor(() =>
      expect(qr.renderer).toHaveBeenCalledWith(
        el('net-qr-canvas-guest') as unknown as HTMLCanvasElement,
        'CODE-ANSWER',
        expect.any(Number),
      ),
    )
    expect(el('net-qr-guest-answer').hidden).toBe(false)
    expect(el('net-qr-guest-scan').hidden).toBe(true)
    expect(el('net-qr-status').textContent).toBe(NET_COPY.qrGuestAnswerStatus)
  })

  it('扫中 answer 码(他人应答)或垃圾内容:静默忽略,继续扫', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-join').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.camera.open).toHaveBeenCalled())
    qr.decoder.decode.mockReturnValueOnce(VALID_ANSWER)
    panel.update(core)
    await Promise.resolve()
    qr.decoder.decode.mockReturnValueOnce('垃圾')
    panel.update(core)
    await Promise.resolve()
    expect(ports.guestAccept).not.toHaveBeenCalled()
    expect(qr.camera.close).not.toHaveBeenCalled()
  })

  it('扫码态相机不可用:行内相机文案 + 自动落配对码回退(先粘贴房主码)', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    qr.camera.open.mockRejectedValueOnce(new Error('NotFoundError'))
    el('net-entry').click()
    el('net-join').click()
    panel.update(core)
    await vi.waitFor(() => expect(el('net-error').textContent).toBe(NET_COPY.cameraUnavailable))
    expect(el('net-code-view').hidden).toBe(false)
    expect(el('net-qr-view').hidden).toBe(true)
    expect(el('net-status').textContent).toContain('先粘贴房主的配对码')
    expect(ports.endSession).not.toHaveBeenCalled()
  })

  it('guestAccept 抛错:行内 pairingFailed,回扫码态重开相机', async () => {
    const ports = stubPorts()
    ports.guestAccept.mockRejectedValueOnce(new Error('not an offer code'))
    const { panel, core, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-join').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.camera.open).toHaveBeenCalled())
    qr.decoder.decode.mockReturnValueOnce(VALID_CODE)
    panel.update(core)
    await vi.waitFor(() => expect(el('net-error').textContent).toBe(NET_COPY.pairingFailed))
    expect(el('net-qr-guest-scan').hidden).toBe(false)
    panel.update(core) // 下一帧:新扫码会话重开相机
    await vi.waitFor(() => expect(qr.camera.openCalls).toBeGreaterThanOrEqual(2))
  })
})

describe('QR ↔ 配对码双路径切换(spec §3.3:回退路径不被 QR 破坏)', () => {
  it('房主 show-offer 改用配对码:码还在第 1 步,等待语就位,尝试不拆', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-create').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.renderer).toHaveBeenCalled())
    el('net-pair-mode-btn').click()
    expect(el('net-code-view').hidden).toBe(false)
    expect(el('net-qr-view').hidden).toBe(true)
    expect(el('net-my-code').value).toBe('CODE-OFFER')
    expect(el('net-status').textContent).toBe(NET_COPY.waitingPeer)
    expect(el('net-pair-mode-btn').textContent).toBe('使用二维码配对')
    expect(ports.endSession).not.toHaveBeenCalled()
  })

  it('客人已翻转 answer 后改用配对码:answer 在第 1 步可直接复制给房主', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-join').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.camera.open).toHaveBeenCalled())
    qr.decoder.decode.mockReturnValueOnce(VALID_CODE)
    panel.update(core)
    await vi.waitFor(() => expect(ports.guestAccept).toHaveBeenCalled())
    el('net-pair-mode-btn').click()
    expect(el('net-code-view').hidden).toBe(false)
    expect(el('net-my-code').value).toBe('CODE-ANSWER')
    expect(el('net-status').textContent).toBe(NET_COPY.waitingPeer)
  })

  it('房主配对码态切回 QR:offer 大码重渲染(show-offer)', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-create').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.renderer).toHaveBeenCalled())
    el('net-pair-mode-btn').click()
    el('net-pair-mode-btn').click()
    expect(el('net-qr-view').hidden).toBe(false)
    expect(el('net-code-view').hidden).toBe(true)
    expect(el('net-qr-host-show').hidden).toBe(false)
  })

  it('客人未扫时切回 QR:回扫码态重开相机', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-join').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.camera.open).toHaveBeenCalled())
    el('net-pair-mode-btn').click()
    expect(el('net-code-view').hidden).toBe(false)
    el('net-pair-mode-btn').click()
    expect(el('net-qr-guest-scan').hidden).toBe(false)
    panel.update(core)
    await vi.waitFor(() => expect(qr.camera.openCalls).toBe(2))
  })

  it('QR 态「返回」:拆尝试回未联机(端口 endSession,未开相机则不空关)', async () => {
    const ports = stubPorts()
    const { panel, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-create').click()
    panel.update(coreStubIdle())
    await vi.waitFor(() => expect(qr.renderer).toHaveBeenCalled())
    el('net-back').click()
    expect(ports.endSession).toHaveBeenCalledTimes(1)
    expect(el('net-idle-view').hidden).toBe(false)
    expect(el('net-qr-view').hidden).toBe(true)
  })

  it('连接建立沿:相机收 + 面板收起 + toast「客人已加入」(QR 态同样成立)', async () => {
    const ports = stubPorts()
    const { panel, core, notify, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-create').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.renderer).toHaveBeenCalled())
    el('net-qr-host-scan-btn').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.camera.open).toHaveBeenCalled())
    panel.onSessionOpened('host')
    expect(qr.camera.close).toHaveBeenCalled()
    expect(panel.isOpen()).toBe(false)
    expect(notify).toHaveBeenCalledWith('客人已加入')
    el('net-entry').click()
    expect(el('net-connected-view').hidden).toBe(false)
    expect(el('net-qr-view').hidden).toBe(true)
  })

  it('面板收起(close)在扫码中:相机收 + 拆尝试(半途建连不留后台)', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-join').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.camera.open).toHaveBeenCalled())
    panel.close()
    expect(qr.camera.close).toHaveBeenCalled()
    expect(ports.endSession).toHaveBeenCalledTimes(1)
    expect(el('net-idle-view').hidden).toBe(false)
  })
})

describe('QR 态超时与重渲染(spec §3.5 超时 8–10s 取上限 10s;窗口变化重排大码)', () => {
  it('客人 answer 态连接窗口超时:拆尝试 + 定稿超时文案 + 回未联机', async () => {
    vi.useFakeTimers()
    try {
      const ports = stubPorts()
      const { panel, core, notify, qr } = makePanel(ports)
      el('net-entry').click()
      el('net-join').click()
      panel.update(core)
      await vi.waitFor(() => expect(qr.camera.open).toHaveBeenCalled())
      qr.decoder.decode.mockReturnValueOnce(VALID_CODE)
      panel.update(core)
      await vi.waitFor(() => expect(ports.guestAccept).toHaveBeenCalled())
      await vi.advanceTimersByTimeAsync(10_000)
      expect(notify).toHaveBeenCalledWith(NET_COPY.connectTimeout)
      expect(ports.endSession).toHaveBeenCalled()
      expect(el('net-idle-view').hidden).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('show-offer 大码随窗口尺寸变化重排(每帧 update 的廉价哨兵)', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    el('net-entry').click()
    el('net-create').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.renderer).toHaveBeenCalled())
    const firstCalls = qr.renderer.mock.calls.length
    panel.update(core)
    expect(qr.renderer.mock.calls.length).toBe(firstCalls)
    vi.stubGlobal('window', { innerWidth: 400, innerHeight: 700 })
    panel.update(core)
    expect(qr.renderer.mock.calls.length).toBeGreaterThan(firstCalls)
  })

  it('大码边长按实测顶沿钳制(收尾实测:横屏壳 363 高、顶沿 64 → 203,不再按 235 越界裁切)', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    vi.stubGlobal('window', { innerWidth: 914, innerHeight: 363 })
    stubRectTop = 64
    el('net-entry').click()
    el('net-create').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.renderer).toHaveBeenCalled())
    expect(qr.renderer.mock.calls[0]?.[2]).toBe(203)
  })

  it('渲染器失败(超容量等):自动落配对码回退,不留在空 QR 态', async () => {
    const ports = stubPorts()
    const qr = stubQr()
    qr.renderer.mockReturnValue(false)
    const { panel, core } = makePanel(ports, { qr })
    el('net-entry').click()
    el('net-create').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.renderer).toHaveBeenCalled())
    expect(el('net-code-view').hidden).toBe(false)
    expect(el('net-my-code').value).toBe('CODE-OFFER')
  })

  it('扫码解码由面板每帧 tick 驱动且节流(重复 tick 不重复解码)', async () => {
    const ports = stubPorts()
    const { panel, core, qr } = makePanel(ports)
    let decodes = 0
    qr.decoder.decode.mockImplementation(() => {
      decodes++
      return null
    })
    el('net-entry').click()
    el('net-join').click()
    panel.update(core)
    await vi.waitFor(() => expect(qr.camera.open).toHaveBeenCalled())
    panel.update(core) // 就绪后第一次解码
    const after = decodes
    expect(after).toBe(1)
    panel.update(core)
    panel.update(core)
    panel.update(core)
    expect(decodes).toBe(after) // 节流:同窗内(测试同步帧 <120ms)不再解码
  })
})

/** 空闲核心替身(update 只用于 tick QR,相位无关) */
function coreStubIdle(): CoreLoop {
  return { phase: 'idle' } as unknown as CoreLoop
}
describe('外观选席(票 #72,spec §1.1/§2.4:加入屏本地先选外观,设备本地键记偏好)', () => {
  const VARIANTS = [0, 40, 120, 160, 220, 300]

  function appearanceDeps(onSelect: (hue: number) => void = () => {}) {
    return { variants: VARIANTS, hue: 160, onSelect }
  }

  it('未联机态渲染色相色板:变体逐一成钮,缺省色相标记选中', () => {
    makePanel(stubPorts(), { appearance: appearanceDeps() })
    el('net-entry').click()
    const swatches = el('net-appearance-swatches').children
    expect(swatches.length).toBe(VARIANTS.length)
    const selected = swatches.filter(s => s.className.includes('is-selected'))
    expect(selected.length).toBe(1)
  })

  it('点选色相:回调携带所选色相,选中标记随点迁移(偏好持久化归组合根)', () => {
    const onSelect = vi.fn()
    makePanel(stubPorts(), { appearance: appearanceDeps(onSelect) })
    el('net-entry').click()
    const swatches = el('net-appearance-swatches').children
    swatches[2]!.click()
    expect(onSelect).toHaveBeenCalledWith(VARIANTS[2])
    const selected = swatches.filter(s => s.className.includes('is-selected'))
    expect(selected.length).toBe(1)
    expect(selected[0]).toBe(swatches[2])
  })

  it('未提供外观选席(可选依赖):面板其余行为不受影响', () => {
    const { panel } = makePanel()
    el('net-entry').click()
    expect(panel.isOpen()).toBe(true)
    expect(el('net-appearance-swatches').children.length).toBe(0)
  })
})

