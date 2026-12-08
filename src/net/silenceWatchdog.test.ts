import { describe, expect, it } from 'vitest'
import { NET_SILENCE_TIMEOUT_MS, SilenceWatchdog } from './silenceWatchdog'

/**
 * 静默看门狗(票 #77,spec #69 §2.5「快照即心跳:任一侧 3s 静默判死,无独立
 * 心跳包」):注入式时钟,组合根在对端消息到达沿 poke、每帧查 expired。
 * 判死窗 = 数字基线 3s(spec §2.6);#72 实测 headless 直接关标签页不产 SCTP
 * 关闭(onPeerLeft 不触发),本看门狗是 3s 判死的唯一兜底路径。
 */

/** 手推时钟(测试注入) */
function tickClock() {
  let t = 0
  return { now: () => t, advance: (ms: number) => (t += ms) }
}

describe('静默看门狗(spec §2.5/§2.6:快照即心跳,3s 静默判死)', () => {
  it('判死窗常量 = 3000ms(数字基线,spec §2.6)', () => {
    expect(NET_SILENCE_TIMEOUT_MS).toBe(3_000)
  })

  it('未满 3s 不判死,满 3s 判死(边界含入)', () => {
    const clock = tickClock()
    const wd = new SilenceWatchdog(clock.now)
    clock.advance(2_999)
    expect(wd.expired()).toBe(false)
    clock.advance(1)
    expect(wd.expired()).toBe(true)
  })

  it('poke 重置计时:持续有消息就持续存活', () => {
    const clock = tickClock()
    const wd = new SilenceWatchdog(clock.now)
    clock.advance(2_000)
    wd.poke()
    clock.advance(2_999)
    expect(wd.expired()).toBe(false)
    clock.advance(1)
    expect(wd.expired()).toBe(true)
  })

  it('构造即起算:创建后静默满 3s 判死(会话建立沿即受保护)', () => {
    const clock = tickClock()
    const wd = new SilenceWatchdog(clock.now)
    expect(wd.expired()).toBe(false)
    clock.advance(NET_SILENCE_TIMEOUT_MS)
    expect(wd.expired()).toBe(true)
  })
})
