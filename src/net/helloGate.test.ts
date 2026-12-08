import { describe, expect, it } from 'vitest'
import { helloGate } from './helloGate'

/**
 * hello 校验门(票 #72,spec #69 §2.4 加入流程 + §3.5):
 * 房主收到 hello 后的裁决纯函数——版本不符 → reject version;已有客人 →
 * reject room-full;其余放行 welcome。同一客人重复 hello 不进门(组合根
 * 幂等闩锁),跨连接的「已有客人」判定由组合根以会话态喂入。
 */
describe('hello 校验门(spec §2.4:版本不符 / 已有客人 → reject 带原因)', () => {
  it('版本一致且无客人 → welcome', () => {
    expect(helloGate({ v: '0.1.0', appearance: { hue: 160 } }, { gameVersion: '0.1.0', guestJoined: false })).toEqual({
      action: 'welcome',
    })
  })

  it('版本不符 → reject version(游戏版本是 hello 载荷 v,非协议信封 v)', () => {
    expect(helloGate({ v: '0.0.9', appearance: { hue: 0 } }, { gameVersion: '0.1.0', guestJoined: false })).toEqual({
      action: 'reject',
      reason: 'version',
    })
  })

  it('已有客人 → reject room-full(房间至多一位客人,GLOSSARY「房间」)', () => {
    expect(helloGate({ v: '0.1.0', appearance: { hue: 0 } }, { gameVersion: '0.1.0', guestJoined: true })).toEqual({
      action: 'reject',
      reason: 'room-full',
    })
  })

  it('版本不符优先于已有客人(spec §3.5 表序:版本一栏在前)', () => {
    expect(helloGate({ v: '0.0.9', appearance: { hue: 0 } }, { gameVersion: '0.1.0', guestJoined: true })).toEqual({
      action: 'reject',
      reason: 'version',
    })
  })
})
