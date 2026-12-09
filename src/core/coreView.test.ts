import { describe, expect, expectTypeOf, it } from 'vitest'
import { CoreLoop } from './coreLoop'
import { CoreView } from './coreView'
import { Rng } from './rng'

/**
 * CoreView 结构化视图接口(票 #70,spec §2.4「表现层与模块落点」):
 * WorldScene/worldDirector 只认此接口——单人装配线传 CoreLoop 本体
 * (结构化匹配,零适配);联机客人侧 RemoteMirror(快照镜像)实现同接口
 * 即可插入同一套渲染层代码。
 *
 * 契约三条:
 * 1. CoreLoop 实例结构化满足 CoreView,且视图是**活视图**(同实例别名,
 *    写位置经视图立即可见——不是快照拷贝);
 * 2. 镜像形态(不 import CoreLoop 的普通字面量对象)同样满足 CoreView
 *    ——客人侧未来实现不被迫依赖 CoreLoop;
 * 3. 视图面**不含**权威写入面(setMode/update/注入源等归装配线与意图执行器,
 *    镜像侧不存在)。此条由类型面守卫钉死(见各 @ts-expect-error 注):
 *    vitest 转换不查型,守卫在 `pnpm typecheck`(tsc --noEmit)生效——
 *    若视图面未来长出这些成员,对应行失去所需报错即编译失败。
 */

describe('CoreView:单人装配线(票 #70,spec §2.4)', () => {
  it('CoreLoop 本体结构化满足 CoreView,视图是同实例的活视图(非拷贝)', () => {
    const core = new CoreLoop(new Rng(1))
    const view: CoreView = core
    core.px = 123
    core.py = 45
    core.facing = 'left'
    expect(view.px).toBe(123)
    expect(view.py).toBe(45)
    expect(view.facing).toBe('left')
    expect(view.phase).toBe('idle')
    expect(view.fish).toBeNull()
    expect(view.mg).toBeNull()
  })

  it('垂钓相位沿:视图读到的 phase/power/mg 与核心公开态同源', () => {
    const core = new CoreLoop(new Rng(3))
    core.setInteractionSource(() => ({ kind: 'spot' }))
    const view: CoreView = core
    core.update(1 / 60, { holding: true, moveX: 0, moveY: 0 }) // 按下沿:进入蓄力(power 归零)
    core.update(1 / 60, { holding: true, moveX: 0, moveY: 0 }) // 蓄力帧:power 开始累积
    expect(view.phase).toBe('charging')
    expect(view.power).toBeGreaterThan(0)
    expect(view.area).toBe('pond')
  })
})

describe('CoreView:镜像形态(客人侧 RemoteMirror 的实现预演)', () => {
  it('快照镜像字面量满足 CoreView,不依赖 CoreLoop(依赖方向:core 类型 ← 渲染层)', () => {
    const mirror: CoreView = {
      px: 88,
      py: 208,
      facing: 'right',
      phase: 'waiting',
      area: 'river',
      power: 0,
      bobberDist: 0.5,
      castX: 88,
      castY: 208,
      fish: { id: 'shandiansuo', shape: 'bolt', name: '闪电梭', score: 25, behavior: 'dart', difficulty: 4, habitat: {} } as never,
      mg: { t: 0, timer: 0, barY: 0.5, barV: 0, fishY: 0.4, fishTarget: 0.5, progress: 0.3 },
      rodParams: { height: 0.2, vUp: 0.3, vDown: 0.3, response: 0.1, tapBoost: 0.1, bounce: 0.1 } as never,
    }
    expect(mirror.px).toBe(88)
    expect(mirror.phase).toBe('waiting')
    expect(mirror.fish?.id).toBe('shandiansuo')
  })
})

describe('CoreView:类型面契约(权威写入面不在视图上;pnpm typecheck 生效)', () => {
  it('视图面不含模式/推进/注入与经济结算成员(镜像侧不存在这些成员)', () => {
    // 断言在类型面(expectTypeOf):成员不在视图上时静默通过;一旦有人把
    // 权威写入面长进 CoreView,tsc --noEmit 在此行报错(vitest run 不查型,
    // 本组守卫由 `pnpm typecheck` 强制)。
    expectTypeOf<CoreView>().not.toHaveProperty('setMode') // 模式切换归装配线
    expectTypeOf<CoreView>().not.toHaveProperty('update') // 逐帧推进是权威侧职责
    expectTypeOf<CoreView>().not.toHaveProperty('setWorldCollision') // 世界绑定归 CoreMapBinding
    expectTypeOf<CoreView>().not.toHaveProperty('score') // 得分/结算归组合根
    expectTypeOf<CoreView>().not.toHaveProperty('caughtQuality') // 品质 roll 归核心结算沿
  })

  it('视图面确含渲染消费的只读字段与位置覆盖写缝(正向对照)', () => {
    expectTypeOf<CoreView>().toHaveProperty('px')
    expectTypeOf<CoreView>().toHaveProperty('py')
    expectTypeOf<CoreView>().toHaveProperty('facing')
    expectTypeOf<CoreView>().toHaveProperty('phase')
    expectTypeOf<CoreView>().toHaveProperty('area')
    expectTypeOf<CoreView>().toHaveProperty('power')
    expectTypeOf<CoreView>().toHaveProperty('bobberDist')
    expectTypeOf<CoreView>().toHaveProperty('castX')
    expectTypeOf<CoreView>().toHaveProperty('castY')
    expectTypeOf<CoreView>().toHaveProperty('fish')
    expectTypeOf<CoreView>().toHaveProperty('mg')
    expectTypeOf<CoreView>().toHaveProperty('rodParams')
  })
})
