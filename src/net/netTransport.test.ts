import { describe, expect, it, vi } from 'vitest'
import { netMessage } from './protocol'
import { NetTransport, type NetRawChannel } from './netTransport'

/**
 * NetTransport(票 #71,spec #69 §2.2):包裹**已建立**的数据通道,
 * 公开面 = { send / onMessage / onPeerLeft / close },不泄漏任何传输层概念
 * (信令留组合根;桌面端换管道不动协议)。测试用最小通道替身,沿
 * worldDirector.test 的桩替换哲学:替身形状与真实 RTCDataChannel 的
 * 结构子集一致(send/close/onmessage/onclose),行为断言全走公开缝。
 */

/** 最小通道替身:记录发出的文本,收发事件由测试手动触发 */
class StubChannel implements NetRawChannel {
  readonly sent: string[] = []
  closed = false
  onmessage: ((ev: MessageEvent<string>) => void) | null = null
  onclose: (() => void) | null = null

  send(data: string): void {
    if (this.closed) throw new Error('channel already closed')
    this.sent.push(data)
  }

  close(): void {
    this.closed = true
  }

  /** 模拟对端发来一条文本 */
  receive(raw: string): void {
    this.onmessage?.({ data: raw } as MessageEvent<string>)
  }

  /** 模拟通道关闭(对端离开) */
  emitClose(): void {
    this.onclose?.()
  }
}

function makeTransport(): { transport: NetTransport; channel: StubChannel } {
  const channel = new StubChannel()
  return { transport: new NetTransport(channel), channel }
}

describe('NetTransport:send(编解码 + 序号盖章)', () => {
  it('发送的消息以 JSON 文本出通道,seq 由传输层从 0 递增盖章', () => {
    const { transport, channel } = makeTransport()
    transport.send(netMessage('hello', { v: '0.1.0', appearance: { hue: 160 } }))
    transport.send(netMessage('input', { holding: true }))

    expect(channel.sent).toHaveLength(2)
    const first = JSON.parse(channel.sent[0]!) as { type: string; seq: number }
    const second = JSON.parse(channel.sent[1]!) as { type: string; seq: number }
    expect(first.type).toBe('hello')
    expect(first.seq).toBe(0)
    expect(second.type).toBe('input')
    expect(second.seq).toBe(1)
  })

  it('close 后发送为空操作(通道已关不再抛错、不再出字节)', () => {
    const { transport, channel } = makeTransport()
    transport.close()
    expect(() =>
      transport.send(netMessage('input', { holding: true })),
    ).not.toThrow()
    expect(channel.sent).toHaveLength(0)
  })
})

describe('NetTransport:onMessage(解码后回调,非法丢弃)', () => {
  it('对端合法消息触发回调,载荷与信封完整', () => {
    const { transport, channel } = makeTransport()
    const seen: string[] = []
    transport.onMessage(msg => seen.push(msg.type))
    channel.receive(JSON.stringify(netMessage('input', { holding: true })))
    expect(seen).toStrictEqual(['input'])
  })

  it('对端非法文本(乱码/形状不对)静默丢弃,不触发回调、不抛错', () => {
    const { transport, channel } = makeTransport()
    const seen: string[] = []
    transport.onMessage(msg => seen.push(msg.type))
    expect(() => {
      channel.receive('not json')
      channel.receive(JSON.stringify({ v: 1, type: 'nope', seq: 0, payload: {} }))
      channel.receive('123')
    }).not.toThrow()
    expect(seen).toStrictEqual([])
  })

  it('close 后再收到通道消息不再回调', () => {
    const { transport, channel } = makeTransport()
    const seen: string[] = []
    transport.onMessage(msg => seen.push(msg.type))
    transport.close()
    channel.receive(JSON.stringify(netMessage('input', { holding: true })))
    expect(seen).toStrictEqual([])
  })
})

describe('NetTransport:onPeerLeft(对端离开沿)', () => {
  it('通道 close 事件触发恰好一次', () => {
    const { transport, channel } = makeTransport()
    const onPeerLeft = vi.fn()
    transport.onPeerLeft(onPeerLeft)
    channel.emitClose()
    channel.emitClose()
    expect(onPeerLeft).toHaveBeenCalledTimes(1)
  })

  it('自己 close 不算「对端离开」:不触发回调(通道随后的事件被忽略)', () => {
    const { transport, channel } = makeTransport()
    const onPeerLeft = vi.fn()
    transport.onPeerLeft(onPeerLeft)
    transport.close()
    channel.emitClose()
    expect(onPeerLeft).not.toHaveBeenCalled()
  })

  it('close 后通道被关闭(资源释放),onMessage/onPeerLeft 槽位清空', () => {
    const { transport, channel } = makeTransport()
    transport.close()
    expect(channel.closed).toBe(true)
    expect(channel.onmessage).toBeNull()
    expect(channel.onclose).toBeNull()
  })
})
