import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { CoreLoop } from '../core/coreLoop'
import { Rng } from '../core/rng'
import { encodePairingCode } from '../net/pairingCode'
import { NET_COPY } from '../net/netCopy'
import { MultiplayerPanel, type NetPairingPorts } from './multiplayerPanel'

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
  addEventListener(type: string, cb: () => void): void {
    const list = this.listeners.get(type) ?? []
    list.push(cb)
    this.listeners.set(type, list)
  }
  blur(): void {}
  click(): void {
    for (const cb of this.listeners.get('click') ?? []) cb()
  }
}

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

function makePanel(
  ports = stubPorts(),
  opts: { isSecure?: boolean } = {},
): { panel: MultiplayerPanel; notify: ReturnType<typeof vi.fn>; core: CoreLoop } {
  const notify = vi.fn()
  const core = new CoreLoop(new Rng(1))
  const panel = new MultiplayerPanel({
    core,
    isSecure: opts.isSecure ?? true,
    notify,
    ports,
  })
  return { panel, notify, core }
}

/** 合法形态的配对码(真实编码器产出;面板只做形状校验,内容归端口解析) */
const VALID_CODE = encodePairingCode('offer', 'v=0\r\no=- test\r\n')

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

describe('配对码三步面板(spec §3.3:两端同构 1 复制 → 2 粘贴 → 3 连接)', () => {
  it('房主:创建房间 → hostPrepare 产出我的配对码(第 1 步),进入配对态', async () => {
    const ports = stubPorts()
    makePanel(ports)
    el('net-entry').click()
    el('net-create').click()
    await vi.waitFor(() => {
      expect(el('net-my-code').value).toBe('CODE-OFFER')
    })
    expect(ports.hostPrepare).toHaveBeenCalledTimes(1)
    expect(el('net-pairing-view').hidden).toBe(false)
    expect(el('net-idle-view').hidden).toBe(true)
  })

  it('客人:加入房间 → 粘贴房主码后「连接」→ guestAccept 产出我的配对码', async () => {
    const ports = stubPorts()
    makePanel(ports)
    el('net-entry').click()
    el('net-join').click()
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

  it('回显面 echo:追加显示且封顶 4 行(最小可弃验证面,非最终 UI)', () => {
    const { panel } = makePanel()
    panel.onSessionOpened('host')
    panel.echo('→ hello')
    panel.echo('← hello')
    panel.echo('→ welcome')
    panel.echo('→ frame ×1')
    const echo = el('net-echo')
    expect(echo.textContent).toContain('→ frame ×1')
    panel.echo('← frame ×1')
    expect(echo.textContent.split('\n')).toHaveLength(4)
    expect(echo.textContent).not.toContain('→ hello')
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
