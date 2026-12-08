import { describe, expect, it } from 'vitest'
import { TUNE } from '../config'
import type { CoreView } from '../core/coreView'
import { MIRROR_INTERP_DELAY_MS, RemoteMirror } from './remoteMirror'
import type { FramePayload, RenderPos } from './protocol'

/**
 * RemoteMirror(票 #73,spec #69 §2.2/§2.4/§2.6):客人侧快照镜像,实现
 * CoreView 同接口(渲染层代码同套,票 #70)。远端角色 = 双快照线性插值,
 * 缓冲 ~100ms(两帧 @20Hz,#66 实测基线)。
 *
 * 契约:
 * - 渲染时刻 = 本地时钟 − 100ms;位置在相邻两帧间线性插值,越界(早于首帧 /
 *   晚于末帧)钳制,不外推;
 * - 离散态(朝向/竿相)取插值段**前帧**——「渲染时刻的世界状态」,与可视位置
 *   同源;对方区状态签消费同一份,两端观感一致;
 * - 跨图帧(相邻帧 mapId 不同)是硬切:不跨图插值,渲染跳到新帧;
 * - 缓冲有界:过期快照按渲染深度回收,长会话不增长。
 */

/** 可手动推进的镜像时钟(注入缝;缺省 = performance.now) */
function testClock(start = 1_000): { now: () => number; advance: (ms: number) => void } {
  let t = start
  return {
    now: () => t,
    advance: ms => {
      t += ms
    },
  }
}

function hostPos(mapId: RenderPos['mapId'], x: number, y = 208, facing: RenderPos['facing'] = 'down'): RenderPos {
  return { mapId, x, y, facing }
}

function rodState(phase: FramePayload['hostRod']['phase'] = 'idle'): FramePayload['hostRod'] {
  return {
    phase,
    power: 0.5,
    bobberDist: 0.5,
    castX: 408,
    castY: 248,
    fishId: null,
    mg: null,
    rodParams: { height: 0.28, vUp: 1.4, vDown: 1.15, response: 15, tapBoost: 0.55, bounce: 0.3 },
    caughtQuality: 'normal',
  }
}

function framePayload(host: RenderPos, hostPhase: FramePayload['hostRod']['phase'] = 'idle'): FramePayload {
  return { host, hostRod: rodState(hostPhase), guest: null, guestScore: 0 }
}

describe('RemoteMirror:帧缓冲与插值(票 #73,spec §2.6 数字基线)', () => {
  it('常量:插值深度 = 100ms(两帧 @20Hz,#66 实测顺畅基线)', () => {
    expect(MIRROR_INTERP_DELAY_MS).toBe(100)
  })

  it('未收到任何帧:mapId null、视图为中性缺省(idle、零位、无鱼)', () => {
    const clock = testClock()
    const mirror = new RemoteMirror(clock.now)
    expect(mirror.mapId).toBeNull()
    const view: CoreView = mirror.view // 结构化满足 CoreView(类型面)
    expect(view.phase).toBe('idle')
    expect(view.px).toBe(0)
    expect(view.py).toBe(0)
    expect(view.facing).toBe('down')
    expect(view.fish).toBeNull()
    expect(view.mg).toBeNull()
    expect(view.power).toBe(0)
  })

  it('单帧:渲染时刻早于首帧 → 钳制到该帧原样,不外推', () => {
    const clock = testClock()
    const mirror = new RemoteMirror(clock.now)
    mirror.push(framePayload(hostPos('village', 100, 200, 'left'), 'waiting'))
    clock.advance(37)
    expect(mirror.mapId).toBe('village')
    const view = mirror.view
    expect(view.px).toBe(100)
    expect(view.py).toBe(200)
    expect(view.facing).toBe('left')
    expect(view.phase).toBe('waiting')
  })

  it('双帧中段:渲染时刻落在两帧之间 → 位置线性插值(50ms 帧距的半程)', () => {
    const clock = testClock()
    const mirror = new RemoteMirror(clock.now)
    mirror.push(framePayload(hostPos('village', 100, 208))) // t = 1000
    clock.advance(50)
    mirror.push(framePayload(hostPos('village', 150, 208))) // t = 1050
    clock.advance(75) // now = 1125 → 渲染时刻 1025(半程)
    const view = mirror.view
    expect(view.px).toBeCloseTo(125, 6)
    expect(view.py).toBeCloseTo(208, 6)
  })

  it('y 轴同样插值:斜向移动两轴各自线性(半程各取一半)', () => {
    const clock = testClock()
    const mirror = new RemoteMirror(clock.now)
    mirror.push(framePayload(hostPos('village', 100, 200))) // t = 1000
    clock.advance(50)
    mirror.push(framePayload(hostPos('village', 300, 240))) // t = 1050
    clock.advance(75) // 渲染时刻 1025(半程)
    const view = mirror.view
    expect(view.px).toBeCloseTo(200, 6)
    expect(view.py).toBeCloseTo(220, 6)
  })

  it('渲染时刻追上末帧(时钟超过末帧 + 100ms)→ 钳制到末帧,不外推(断流冻结)', () => {
    const clock = testClock()
    const mirror = new RemoteMirror(clock.now)
    mirror.push(framePayload(hostPos('village', 100)))
    clock.advance(50)
    mirror.push(framePayload(hostPos('village', 150)))
    clock.advance(500) // 渲染时刻 = 末帧 + 400ms
    expect(mirror.view.px).toBe(150)
  })

  it('离散态取插值段前帧:竿相/朝向与可视位置同源(段内不抢跑)', () => {
    const clock = testClock()
    const mirror = new RemoteMirror(clock.now)
    mirror.push(framePayload(hostPos('village', 100, 208, 'left'), 'waiting'))
    clock.advance(50)
    mirror.push(framePayload(hostPos('village', 500, 208, 'right'), 'bite'))
    clock.advance(75) // 渲染时刻 = 1025(半程)
    const view = mirror.view
    expect(view.facing).toBe('left')
    expect(view.phase).toBe('waiting')
  })

  it('跨图硬切:相邻帧 mapId 不同时不跨图插值,渲染直接跳到新帧', () => {
    const clock = testClock()
    const mirror = new RemoteMirror(clock.now)
    mirror.push(framePayload(hostPos('village', 100))) // 村舍
    clock.advance(50)
    mirror.push(framePayload(hostPos('river', 500))) // 房主过场到河谷
    clock.advance(75) // 渲染时刻 = 1025(两帧之间)
    const view = mirror.view
    expect(view.px).toBe(500) // 村舍坐标不外溢到河谷渲染
    expect(mirror.mapId).toBe('river')
  })

  it('客人自己的位置不在下行消费:镜像只读 host 段,payload.guest(客人竿渲染态)被忽略(本地权威,无回显无和解)', () => {
    const clock = testClock()
    const mirror = new RemoteMirror(clock.now)
    mirror.push({
      host: hostPos('village', 100, 208, 'left'),
      hostRod: rodState('waiting'),
      // 故意的「回显」位置:若镜像误消费 guest 段,视图会被带偏
      guest: { x: 999, y: 999, facing: 'right', rod: rodState('minigame') },
      guestScore: 120,
    })
    clock.advance(37)
    const view = mirror.view
    expect(view.px).toBe(100)
    expect(view.py).toBe(208)
    expect(view.facing).toBe('left')
    // 客人会话得分也不进视图(CoreView 无此成员,经济归组合根)
    expect('guestScore' in view).toBe(false)
    expect('score' in view).toBe(false)
  })
})

describe('RemoteMirror:缓冲回收(票 #73:长会话有界)', () => {
  it('持续收帧(200 帧 @20Hz)后视图仍正确指向渲染时刻,陈旧帧已回收', () => {
    const clock = testClock()
    const mirror = new RemoteMirror(clock.now)
    // 匀速右移 1px/帧铺满缓冲
    for (let i = 0; i < 200; i++) {
      mirror.push(framePayload(hostPos('village', 100 + i)))
      clock.advance(50)
    }
    // 渲染时刻 = now − 100ms = 10900,恰为第 198 帧(x = 298)→ 段前帧 α=0
    expect(mirror.view.px).toBeCloseTo(298, 6)
    // 时间大幅前进(帧流停了):钳制到末帧
    clock.advance(5_000)
    expect(mirror.view.px).toBe(299)
  })
})

describe('RemoteMirror:垂钓演出面(票 #74,spec §4.2「垂钓演出双端同图」)', () => {
  it('帧携带的竿渲染态进视图:鱼漂(蓄力/远近/抛点)/咬钩鱼种/小游戏/竿参数随帧走', () => {
    const clock = testClock()
    const mirror = new RemoteMirror(clock.now)
    mirror.push({
      host: hostPos('village', 100, 208, 'down'),
      hostRod: {
        phase: 'minigame',
        power: 0.8,
        bobberDist: 0.7,
        castX: 300,
        castY: 210,
        fishId: 'wenzhongji',
        mg: { barY: 0.3, fishY: 0.6, progress: 0.5 },
        rodParams: { height: 0.32, vUp: 1.6, vDown: 1.3, response: 17, tapBoost: 0.62, bounce: 0.26 },
        caughtQuality: 'gold',
      },
      guest: null,
      guestScore: 0,
    })
    clock.advance(37)
    const view = mirror.view
    expect(view.phase).toBe('minigame')
    expect(view.power).toBe(0.8)
    expect(view.bobberDist).toBe(0.7)
    expect(view.castX).toBe(300)
    expect(view.castY).toBe(210)
    expect(view.fish?.id).toBe('wenzhongji')
    expect(view.mg?.barY).toBe(0.3)
    expect(view.mg?.fishY).toBe(0.6)
    expect(view.mg?.progress).toBe(0.5)
    expect(view.rodParams.height).toBe(0.32)
  })

  it('未收到任何帧的中性缺省:idle、零蓄力、无鱼、竿参数 = 初始手感(TUNE.bar)', () => {
    const clock = testClock()
    const mirror = new RemoteMirror(clock.now)
    const view = mirror.view
    expect(view.phase).toBe('idle')
    expect(view.power).toBe(0)
    expect(view.fish).toBeNull()
    expect(view.mg).toBeNull()
    expect(view.rodParams).toStrictEqual(TUNE.bar)
  })

  it('竿渲染态取插值段前帧(离散态不抢跑),小游戏连续量沿段线性插值', () => {
    const clock = testClock()
    const mirror = new RemoteMirror(clock.now)
    const a = framePayload(hostPos('village', 100), 'minigame')
    a.hostRod.mg = { barY: 0.2, fishY: 0.4, progress: 0.4 }
    const b = framePayload(hostPos('village', 150), 'minigame')
    b.hostRod.mg = { barY: 0.4, fishY: 0.6, progress: 0.6 }
    mirror.push(a) // t = 1000
    clock.advance(50)
    mirror.push(b) // t = 1050
    clock.advance(75) // 渲染时刻 = 1025(半程)
    const view = mirror.view
    expect(view.mg?.barY).toBeCloseTo(0.3, 6)
    expect(view.mg?.fishY).toBeCloseTo(0.5, 6)
    expect(view.mg?.progress).toBeCloseTo(0.5, 6)
  })

  it('段内一侧无小游戏快照:不插值,取段前帧整份(钳制路径不抛错)', () => {
    const clock = testClock()
    const mirror = new RemoteMirror(clock.now)
    const a = framePayload(hostPos('village', 100), 'waiting') // 无 mg
    const b = framePayload(hostPos('village', 150), 'minigame')
    b.hostRod.mg = { barY: 0.5, fishY: 0.5, progress: 0.5 }
    mirror.push(a)
    clock.advance(50)
    mirror.push(b)
    clock.advance(75)
    const view = mirror.view
    expect(view.phase).toBe('waiting') // 离散态取段前帧
    expect(view.mg).toBeNull()
  })

  it('鱼 id 目录外:fish 中性缺省 null(渲染层按无鱼降级,不抛错)', () => {
    const clock = testClock()
    const mirror = new RemoteMirror(clock.now)
    const f = framePayload(hostPos('village', 100), 'waiting')
    f.hostRod.fishId = 'no-such-fish'
    mirror.push(f)
    clock.advance(37)
    expect(mirror.view.fish).toBeNull()
  })
})
