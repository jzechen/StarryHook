import { describe, expect, it } from 'vitest'
import type { CoreView } from '../core/coreView'
import { fishById } from './rodSnapshot'
import { GuestRodMirror } from './guestRodMirror'
import type { FramePayload, RenderPos, RodRenderState } from './protocol'

/**
 * 客人竿镜像(票 #74,spec #69 §2.1/§2.2):客人屏自己的竿演出事实——房主侧
 * 第二 CoreLoop 的渲染态随 frame.guest.rod 下行,本镜像持最新样本(不做插值
 * 不加延迟:客人的竿是「自己的」,输入反馈链路 = 按下 → 上行 → 房主推进 →
 * 下行,再叠插值深度会拖慢可玩性;离散演出样本 20Hz 直贴)。
 *
 * 契约:
 * - 未收到任何帧 = 中性态(idle、得分 0):客人本地自由行走、无垂钓演出;
 * - ownView = 本地移动(实时)+ 镜像竿演出(最新帧)的组合 CoreView——
 *   客人屏自己的角色仍由本地权威渲染,垂钓演出面随帧走;
 * - 镜像相位是客人本地侧「垂钓锁移动/浮签/自动切水」的门禁读数(spec §2.1
 *   「垂钓锁移动本地按镜像相位执行」)。
 */

function rodState(phase: RodRenderState['phase'] = 'idle'): RodRenderState {
  return {
    phase,
    power: 0.7,
    bobberDist: 0.6,
    castX: 408,
    castY: 248,
    fishId: null,
    mg: null,
    rodParams: { height: 0.3, vUp: 1.5, vDown: 1.22, response: 16, tapBoost: 0.58, bounce: 0.28 },
    caughtQuality: 'silver',
  }
}

function frame(overrides: Partial<FramePayload> = {}): FramePayload {
  const host: RenderPos = { mapId: 'village', x: 100, y: 208, facing: 'down' }
  return { host, hostRod: rodState(), guest: { x: 300, y: 240, facing: 'left', rod: rodState() }, guestScore: 0, ...overrides }
}

function localView(phase: CoreView['phase'] = 'idle'): CoreView {
  return {
    px: 320,
    py: 244,
    facing: 'right',
    phase,
    area: 'pond',
    power: 0,
    bobberDist: 0,
    castX: 320,
    castY: 244,
    fish: null,
    mg: null,
    rodParams: { height: 0.28, vUp: 1.4, vDown: 1.15, response: 15, tapBoost: 0.55, bounce: 0.3 },
  }
}

describe('GuestRodMirror:中性态(未收到任何帧)', () => {
  it('phase idle、得分 0、ownView 即本地视图原样(客人本地自由行走)', () => {
    const mirror = new GuestRodMirror()
    expect(mirror.phase).toBe('idle')
    expect(mirror.score).toBe(0)
    const local = localView()
    const view = mirror.ownView(local)
    expect(view).toEqual(local)
  })
})

describe('GuestRodMirror:镜像竿演出(frame.guest.rod 最新样本)', () => {
  it('phase/power/bobberDist/cast/竿参数/得分随帧走;fishId 经目录还原', () => {
    const mirror = new GuestRodMirror()
    const rod = rodState('minigame')
    rod.fishId = 'wenzhongji'
    rod.mg = { barY: 0.4, fishY: 0.6, progress: 0.5 }
    mirror.push(frame({ guest: { x: 300, y: 240, facing: 'left', rod }, guestScore: 45 }))
    expect(mirror.phase).toBe('minigame')
    expect(mirror.score).toBe(45)
    const view = mirror.ownView(localView())
    expect(view.phase).toBe('minigame')
    expect(view.power).toBe(0.7)
    expect(view.bobberDist).toBe(0.6)
    expect(view.castX).toBe(408)
    expect(view.castY).toBe(248)
    expect(view.fish?.id).toBe('wenzhongji')
    expect(view.mg?.progress).toBe(0.5)
    expect(view.rodParams.height).toBe(0.3)
  })

  it('ownView 保持本地权威面:px/py/facing/area 取本地,垂钓演出面取镜像', () => {
    const mirror = new GuestRodMirror()
    mirror.push(frame({ guest: { x: 999, y: 999, facing: 'up', rod: rodState('waiting') } }))
    const view = mirror.ownView(localView())
    // 位置/朝向/水域是本地权威(客人的位置不回显、不和解);若被镜像带偏即回显bug
    expect(view.px).toBe(320)
    expect(view.py).toBe(244)
    expect(view.facing).toBe('right')
    expect(view.area).toBe('pond')
    expect(view.phase).toBe('waiting')
  })

  it('guest 段缺席(未进场帧):镜像回落中性,本地视图原样', () => {
    const mirror = new GuestRodMirror()
    mirror.push(frame({ guest: null }))
    expect(mirror.phase).toBe('idle')
    const local = localView()
    expect(mirror.ownView(local)).toEqual(local)
  })

  it('连续帧取最新样本(离散演出直贴,不做插值)', () => {
    const mirror = new GuestRodMirror()
    mirror.push(frame({ guest: { x: 300, y: 240, facing: 'left', rod: rodState('waiting') } }))
    mirror.push(frame({ guest: { x: 300, y: 240, facing: 'left', rod: rodState('bite') } }))
    expect(mirror.phase).toBe('bite')
  })

  it('鱼 id 目录外:fish 中性缺省 null(渲染层按无鱼降级)', () => {
    const mirror = new GuestRodMirror()
    const rod = rodState('waiting')
    rod.fishId = 'no-such-fish'
    mirror.push(frame({ guest: { x: 300, y: 240, facing: 'left', rod } }))
    expect(mirror.ownView(localView()).fish).toBeNull()
  })

  it('fishById 还原与镜像一致(接收侧目录单源)', () => {
    const mirror = new GuestRodMirror()
    const rod = rodState('waiting')
    rod.fishId = 'qianzhuinian'
    mirror.push(frame({ guest: { x: 300, y: 240, facing: 'left', rod } }))
    expect(mirror.ownView(localView()).fish).toEqual(fishById('qianzhuinian'))
  })
})
