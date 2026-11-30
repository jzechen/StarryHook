import type { HelloPayload } from './protocol'

/**
 * hello 校验门(票 #72,spec #69 §2.4 加入流程 + §3.5 错误文案):
 * 房主收到 hello 后的裁决纯函数。拒绝走 `reject {reason}` 带原因送达客人侧:
 * - 版本不符(hello 载荷 v ≠ GAME_VERSION)→ 'version';
 * - 已有客人(房间至多一位,GLOSSARY「房间」)→ 'room-full'。
 * 两项都不成立 → welcome(内嵌首个 world,组合根发送)。
 *
 * 同一连接的重复 hello 不进本门(组合根幂等闩锁:首个 hello 后的后续
 * hello 静默忽略);跨连接的「已有客人」由组合根以会话态(guestJoined)喂入。
 * 拒绝后的会话终结(自拆/延时拆线)归组合根,本门只裁决。
 */
export type HelloDecision = { action: 'welcome' } | { action: 'reject'; reason: 'version' | 'room-full' }

export interface HelloGateState {
  /** 游戏版本单源(GAME_VERSION,protocol.ts) */
  gameVersion: string
  /** 本房间是否已有客人进场(房主侧会话态) */
  guestJoined: boolean
}

export function helloGate(payload: HelloPayload, state: HelloGateState): HelloDecision {
  if (payload.v !== state.gameVersion) return { action: 'reject', reason: 'version' }
  if (state.guestJoined) return { action: 'reject', reason: 'room-full' }
  return { action: 'welcome' }
}
