import type { LoopPhase } from '../core/types'

/**
 * 联机入口策略(纯函数,票 #71,spec §3.2):仅待机(idle)可开。
 * 蓄力/等待/咬钩/小游戏/结算期间禁用,与面板族既有规则同口径
 * (modePanelAllowed / shopPanelAllowed 同款);入口置灰与「已打开面板
 * 自动收起」都以此为准。连接建立后的会话不受此策略影响(联机中照常垂钓)。
 */
export function multiplayerPanelAllowed(phase: LoopPhase): boolean {
  return phase === 'idle'
}
