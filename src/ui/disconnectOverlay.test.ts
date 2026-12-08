import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NET_COPY } from '../net/netCopy'
import { DisconnectOverlay } from './disconnectOverlay'

/**
 * 客人断开屏(票 #77,spec #69 §4.3 离场演出):房主断线(含主动结束联机/
 * 直接关闭/3s 静默判死)时盖住客人的全屏四件套——标题「连接已断开」+ 副句 +
 * 提示行 + 主按钮「返回加入」;按钮回加入页(组合根接线)。
 * 测试环境为 node(无 DOM),沿 multiplayerPanel.test 的最小桩替身哲学。
 */

class StubElement {
  readonly listeners = new Map<string, (() => void)[]>()
  hidden = false
  textContent = ''
  addEventListener(type: string, cb: () => void): void {
    const list = this.listeners.get(type) ?? []
    list.push(cb)
    this.listeners.set(type, list)
  }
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

function el(id: string): StubElement {
  return document.getElementById(id) as unknown as StubElement
}

function makeOverlay(onBack: () => void = () => {}): DisconnectOverlay {
  return new DisconnectOverlay({ onBack })
}

describe('客人断开屏(spec §4.3 离场演出四件套)', () => {
  it('构造时隐藏,不遮单人画面(缺省逐位一致)', () => {
    const overlay = makeOverlay()
    expect(overlay.visible).toBe(false)
    expect(el('net-disconnect-overlay').hidden).toBe(true)
  })

  it('show():显形并写入四件套定稿文案(spec 原文,单源 NET_COPY)', () => {
    const overlay = makeOverlay()
    overlay.show()
    expect(overlay.visible).toBe(true)
    expect(el('net-disconnect-overlay').hidden).toBe(false)
    expect(el('net-disconnect-title').textContent).toBe(NET_COPY.disconnectTitle)
    expect(el('net-disconnect-sub').textContent).toBe(NET_COPY.disconnectSub)
    expect(el('net-disconnect-hint').textContent).toBe(NET_COPY.disconnectHint)
    expect(el('net-disconnect-back').textContent).toBe(NET_COPY.disconnectBack)
  })

  it('「返回加入」:收屏并回调组合根(回加入页接线)', () => {
    const onBack = vi.fn()
    const overlay = makeOverlay(onBack)
    overlay.show()
    el('net-disconnect-back').click()
    expect(overlay.visible).toBe(false)
    expect(el('net-disconnect-overlay').hidden).toBe(true)
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('hide():组合根可主动收屏(新会话建立沿复用)', () => {
    const overlay = makeOverlay()
    overlay.show()
    overlay.hide()
    expect(overlay.visible).toBe(false)
    expect(el('net-disconnect-overlay').hidden).toBe(true)
  })
})
