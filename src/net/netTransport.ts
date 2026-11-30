import { decodeNetMessage, encodeNetMessage, type NetMessage } from './protocol'

/**
 * NetTransport(票 #71,spec #69 §2.2「传输与协议」):包裹**已建立**的
 * 数据通道,公开面 = `{ send / onMessage / onPeerLeft / close }`。
 *
 * - 不泄漏任何传输层概念:构造入参是结构最小通道(文本出、文本进、关闭沿),
 *   真实 RTCDataChannel 结构满足即接;信令配对(怎么建立这条通道)留组合根,
 *   桌面端换管道不动协议(spec §2.2)。
 * - `send` = 编码 + 发送侧单调序号盖章(从 0 递增);通道已关时空操作。
 * - `onMessage` = 收到文本先过协议 decode 信任边界,非法丢弃不回调。
 * - `onPeerLeft` = 通道关闭沿触发恰好一次;**自己** close 不算对端离开。
 */

/** 最小通道面(结构化匹配 RTCDataChannel;测试用替身实现同款子集) */
export interface NetRawChannel {
  send(data: string): void
  close(): void
  onmessage: ((ev: MessageEvent<string>) => void) | null
  /** 关闭沿(真实通道的 close 事件带 Event 参数,签名对齐便于结构化赋值) */
  onclose: ((ev: Event) => void) | null
}

export class NetTransport {
  private seq = 0
  private closed = false
  private peerLeftFired = false
  private messageHandler: ((msg: NetMessage) => void) | null = null
  private peerLeftHandler: (() => void) | null = null

  constructor(private readonly channel: NetRawChannel) {
    channel.onmessage = ev => {
      if (this.closed) return
      const msg = decodeNetMessage(typeof ev.data === 'string' ? ev.data : '')
      if (msg) this.messageHandler?.(msg)
    }
    channel.onclose = () => {
      if (this.closed || this.peerLeftFired) return
      this.peerLeftFired = true
      this.peerLeftHandler?.()
    }
  }

  /** 发送一条消息:序号盖章 + JSON 编码出通道;通道已关 = 空操作 */
  send(msg: NetMessage): void {
    if (this.closed) return
    try {
      this.channel.send(encodeNetMessage({ ...msg, seq: this.seq++ }))
    } catch {
      // 发送失败(通道对端已断等)按静默丢弃:20–30Hz 高频流上逐条抛错无意义,
      // 断线由通道关闭沿(onPeerLeft)统一收口
    }
  }

  /** 注册收消息回调(单槽:后注册覆盖前者;close 后不再触发) */
  onMessage(handler: (msg: NetMessage) => void): void {
    this.messageHandler = handler
  }

  /** 注册对端离开回调(单槽:关闭沿触发恰好一次;自己 close 不触发) */
  onPeerLeft(handler: () => void): void {
    this.peerLeftHandler = handler
  }

  /** 关闭通道并摘除全部事件接线;之后的收发与离开沿一律忽略 */
  close(): void {
    if (this.closed) return
    this.closed = true
    this.messageHandler = null
    this.peerLeftHandler = null
    this.channel.onmessage = null
    this.channel.onclose = null
    try {
      this.channel.close()
    } catch {
      // 已关闭的通道再 close 在个别实现上抛错,摘线即净,忽略
    }
  }
}
