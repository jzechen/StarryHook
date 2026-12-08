import { describe, expect, it } from 'vitest'
import type { EnvState, LoopPhase } from '../core/types'
import type { RodRenderState } from '../net/protocol'
import { catchSettlementText } from './roundSettlementText'
import { guestHudInput } from './hud'

/**
 * 客人屏 HUD 读数(票 #74,spec §2.2 frame.guestScore + §4.2 结算文本同图):
 * 客人本地核心不计分、不垂钓——得分/竿相/结算文本全部来自 frame 镜像,
 * 环境徽章取本地核心环境(同真实时钟),纪录恒无(GLOSSARY:客人零存档)。
 */

function env(): EnvState {
  return { area: 'pond', season: 'spring', daylight: 'day', weather: 'sunny' }
}

function rod(phase: LoopPhase, over: Partial<RodRenderState> = {}): RodRenderState {
  return {
    phase,
    power: 0.6,
    bobberDist: 0.5,
    castX: 408,
    castY: 248,
    fishId: null,
    mg: null,
    rodParams: { height: 0.28, vUp: 1.4, vDown: 1.15, response: 15, tapBoost: 0.55, bounce: 0.3 },
    caughtQuality: 'normal',
    ...over,
  }
}

describe('guestHudInput:客人屏 HUD 每帧读数(票 #74)', () => {
  it('未收到竿样本:中性态(idle、零蓄力、无鱼),得分随 frame', () => {
    const input = guestHudInput(env(), null, 0)
    expect(input).toEqual({
      env: env(),
      mode: 'casual',
      score: 0,
      best: 0,
      roundScore: 0,
      phase: 'idle',
      power: 0,
      fish: null,
      caughtQuality: 'normal',
    })
  })

  it('结算相位:结算文本三要素(鱼种/品质/分值)随镜像走,无人加经验不进 best', () => {
    const input = guestHudInput(env(), rod('caught', { fishId: 'wenzhongji', caughtQuality: 'gold' }), 120)
    expect(input.phase).toBe('caught')
    expect(input.fish?.id).toBe('wenzhongji')
    expect(input.caughtQuality).toBe('gold')
    expect(input.score).toBe(120)
    expect(input.best).toBe(0)
    expect(input.roundScore).toBe(120)
    expect(input.mode).toBe('casual')
    // 文案单源复用:同一条 catchSettlementText(双端同图,spec §4.2)
    expect(catchSettlementText(input.fish!.name, 15, input.caughtQuality)).toBe('钓到了「稳重鲫」·金星 +15 分!')
  })

  it('垂钓相位:蓄力读数随镜像 power(客人屏蓄力提示同图)', () => {
    const input = guestHudInput(env(), rod('charging', { power: 0.42 }), 0)
    expect(input.phase).toBe('charging')
    expect(input.power).toBeCloseTo(0.42, 6)
  })
})
