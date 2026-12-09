import type { CoreLoop } from '../core/coreLoop'
import { FISH } from '../core/fishCatalog'
import type { FishDef, MinigameState } from '../core/types'
import type { MgSnapshot, RodRenderState } from './protocol'

/**
 * 竿渲染态快照(票 #74,spec #69 §2.2 frame 下行「竿相渲染态」):CoreLoop 的
 * 垂钓演出面 → 帧载荷 RodRenderState 的单向映射,及接收侧的还原。房主自己的
 * 竿与房主侧客人竿(src/net/hostGuest)共用同一映射——两支竿的演出面同形
 * 同源,双端同图(鱼漂/咬钩「!」/小游戏演出/结算文本)才有同一份事实。
 *
 * 快照只携带渲染消费字段:小游戏物理内部量(t/timer/barV/fishTarget)不过线
 * ——客户端预测不做(spec §2.1),快照即演出事实;接收侧以中性值补齐
 * MinigameState 结构(渲染层只读 barY/fishY/progress)。
 */

/** CoreLoop 垂钓演出面 → 帧载荷快照(发送侧;每帧 frame 构造调用) */
export function rodSnapshot(rod: CoreLoop): RodRenderState {
  return {
    phase: rod.phase,
    power: rod.power,
    bobberDist: rod.bobberDist,
    castX: rod.castX,
    castY: rod.castY,
    fishId: rod.fish?.id ?? null,
    mg: rod.mg ? { barY: rod.mg.barY, fishY: rod.mg.fishY, progress: rod.mg.progress } : null,
    rodParams: rod.rodParams,
    caughtQuality: rod.caughtQuality,
  }
}

/** 帧载荷鱼 id → 目录定义(接收侧还原;目录外 null,渲染层按无鱼降级) */
export function fishById(id: string): FishDef | null {
  return FISH.find(f => f.id === id) ?? null
}

/** MgSnapshot → MinigameState(渲染视图;物理内部量以中性值补位,不参与渲染) */
export function minigameFromSnapshot(s: MgSnapshot): MinigameState {
  return { t: 0, timer: 0, barY: s.barY, barV: 0, fishY: s.fishY, fishTarget: 0.5, progress: s.progress }
}
