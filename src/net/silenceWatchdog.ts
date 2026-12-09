/**
 * 静默看门狗(票 #77,spec #69 §2.5「快照即心跳:任一侧 3s 静默判死,无独立
 * 心跳包」):联机判死的唯一计时面——对端消息流(pos 30Hz / frame 20Hz)本身
 * 就是心跳,本类只记「最近一次收到对端消息」的时刻,静默超过判死窗即死。
 *
 * - 时钟注入(测试手推);组合根在对端消息到达沿 `poke()`、ticker 每帧查
 *   `expired()`,判死沿按断线演出收口(spec §2.5 两向,消费在 main.ts)。
 * - #72 实测 headless 直接关标签页不产 SCTP 关闭(onPeerLeft 不触发):
 *   通道关闭沿之外的本兜底是 3s 判死的硬需求,双保险不可省。
 */

/** 判死窗(spec §2.6 数字基线:判死 3s) */
export const NET_SILENCE_TIMEOUT_MS = 3_000

export class SilenceWatchdog {
  private lastSeen: number
  private readonly now: () => number

  /** 构造即起算(会话建立沿装配,建立后 3s 内无任何对端消息同样判死) */
  constructor(now: () => number = () => performance.now()) {
    this.now = now
    this.lastSeen = now()
  }

  /** 对端消息到达沿:计时归零(心跳) */
  poke(): void {
    this.lastSeen = this.now()
  }

  /** 静默是否已满判死窗(边界含入:恰好 3s 判死) */
  expired(): boolean {
    return this.now() - this.lastSeen >= NET_SILENCE_TIMEOUT_MS
  }
}
