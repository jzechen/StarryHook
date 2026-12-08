import { describe, expect, it } from 'vitest'
import { CoreLoop } from '../core/coreLoop'
import { FISH } from '../core/fishCatalog'
import { Rng } from '../core/rng'
import type { MinigameState } from '../core/types'
import { fishById, minigameFromSnapshot, rodSnapshot } from './rodSnapshot'

/**
 * 竿渲染态快照(票 #74,spec §2.2 frame 下行「竿相渲染态」):CoreLoop 的
 * 垂钓演出面 → 帧载荷 RodRenderState 的单向映射,及接收侧的目录/结构还原。
 * 房主自己的竿与房主侧客人竿(HostGuestRod)共用同一映射——两支竿的演出面
 * 同形同源,双端同图才有同一份事实。
 */

function loop(): CoreLoop {
  return new CoreLoop(new Rng(1234), { weather: 'sunny' })
}

describe('rodSnapshot:CoreLoop → 帧载荷竿渲染态(票 #74)', () => {
  it('idle 竿:演出面字段原样透传,fishId/mg 为 null', () => {
    const rod = loop()
    rod.px = 100
    rod.py = 200
    rod.power = 0.25
    const snap = rodSnapshot(rod)
    expect(snap).toStrictEqual({
      phase: 'idle',
      power: 0.25,
      bobberDist: 0,
      castX: rod.castX,
      castY: rod.castY,
      fishId: null,
      mg: null,
      rodParams: rod.rodParams,
      caughtQuality: 'normal',
    })
  })

  it('垂钓中竿:phase/power/bobberDist/cast/fishId/mg/品质逐字段透传(结算文本与小游戏演出同源)', () => {
    const rod = loop()
    rod.phase = 'minigame'
    rod.power = 0.8
    rod.bobberDist = 0.8
    rod.castX = 408
    rod.castY = 248
    rod.fish = FISH[0]!
    rod.mg = { t: 1.5, timer: 0.2, barY: 0.4, barV: 0.1, fishY: 0.55, fishTarget: 0.6, progress: 0.6 }
    rod.caughtQuality = 'silver'
    const snap = rodSnapshot(rod)
    expect(snap.phase).toBe('minigame')
    expect(snap.power).toBe(0.8)
    expect(snap.bobberDist).toBe(0.8)
    expect(snap.castX).toBe(408)
    expect(snap.castY).toBe(248)
    expect(snap.fishId).toBe('xiaobaitiao')
    expect(snap.mg).toStrictEqual({ barY: 0.4, fishY: 0.55, progress: 0.6 })
    expect(snap.caughtQuality).toBe('silver')
    expect(snap.rodParams).toBe(rod.rodParams)
  })

  it('快照只携带渲染消费字段:mg 物理内部量(t/timer/barV/fishTarget)不过线', () => {
    const rod = loop()
    rod.mg = { t: 3, timer: 0.4, barY: 0.2, barV: -0.3, fishY: 0.7, fishTarget: 0.9, progress: 0.1 }
    const snap = rodSnapshot(rod)
    expect(snap.mg).toStrictEqual({ barY: 0.2, fishY: 0.7, progress: 0.1 })
  })
})

describe('fishById:帧载荷鱼 id → 目录定义(接收侧还原)', () => {
  it('目录内命中 / 目录外(null,渲染层按无鱼降级)', () => {
    expect(fishById('xiaobaitiao')).toBe(FISH[0])
    expect(fishById('no-such-fish')).toBeNull()
  })
})

describe('minigameFromSnapshot:MgSnapshot → MinigameState(中性缺省补齐物理内部量)', () => {
  it('barY/fishY/progress 原样,物理内部量(t/timer/barV/fishTarget)以中性值补位', () => {
    const view: MinigameState = minigameFromSnapshot({ barY: 0.42, fishY: 0.57, progress: 0.66 })
    expect(view.barY).toBe(0.42)
    expect(view.fishY).toBe(0.57)
    expect(view.progress).toBe(0.66)
    expect(view.t).toBe(0)
    expect(view.timer).toBe(0)
    expect(view.barV).toBe(0)
    expect(Number.isFinite(view.fishTarget)).toBe(true)
  })
})
