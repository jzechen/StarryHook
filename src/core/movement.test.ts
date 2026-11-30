import { describe, expect, it } from 'vitest'
import { CoreLoop } from './coreLoop'
import {
  integrateMovement,
  MOVE_EPS,
  PLAYER_HALF_H,
  PLAYER_HALF_W,
  type MovementState,
  type WorldCollisionSource,
} from './movement'
import { Rng } from './rng'
import { TUNE } from '../config'

/**
 * 移动积分器纯函数(票 #70,spec §2.1/§2.4 预制缝):单帧移动 = 边界钳制 +
 * X/Y 轴分离 try/cancel(被挡轴整步取消,可沿墙滑行)+ 朝向按实际位移主轴推导。
 *
 * 期望值全部用独立字面量(spec 数字:TUNE.move.speed = 70 px/s ≈ 4.4 tile/s,
 * 缺省世界 480×270 单屏,脚部盒半尺寸 5/3 < 1 tile);行为口径与 coreLoop 既有
 * 移动测试逐位一致——本文件同时钉「CoreLoop 与独立驱动积分器逐帧逐位一致」
 * (单一积分,三处复用的前提:房主本人/客人本地/房主侧客人,spec §2.4)。
 */

const DT = 1 / 60

/** 单屏缺省世界:480×270、无 tile 阻挡(与核心缺省世界同形,字面量独立成桩) */
const OPEN_WORLD: WorldCollisionSource = { widthPx: 480, heightPx: 270, blockedBox: () => false }

/** 竖墙世界:x ≥ 400 不可入(其余敞开)——轴分离与沿墙滑行的判定桩 */
function wallWorld(wallX: number): WorldCollisionSource {
  return {
    widthPx: 480,
    heightPx: 270,
    blockedBox: (cx, _cy, halfW) => cx + halfW > wallX,
  }
}

function step(prev: MovementState, moveX: number, moveY: number, dt = DT, world: WorldCollisionSource = OPEN_WORLD): MovementState {
  return integrateMovement(prev, { dt, moveX, moveY }, world)
}

describe('移动积分器(票 #70:纯函数,单帧位移 + 朝向推导)', () => {
  it('规格常量钉死:70 px/s 世界像素速度、脚部盒半尺寸 5/3、静止判定阈 0.1', () => {
    expect(TUNE.move.speed).toBe(70)
    expect(PLAYER_HALF_W).toBe(5)
    expect(PLAYER_HALF_H).toBe(3)
    expect(MOVE_EPS).toBe(0.1)
  })

  it('直行:位移 = 速度 × 帧长,朝向随主轴', () => {
    const next = step({ px: 100, py: 100, facing: 'down' }, 1, 0, 1)
    expect(next.px).toBeCloseTo(170, 10)
    expect(next.py).toBe(100)
    expect(next.facing).toBe('right')
  })

  it('斜走:输入已归一,合速度恒 70 px/s(两轴分量各 ×√½)', () => {
    const next = step({ px: 100, py: 100, facing: 'down' }, Math.SQRT1_2, Math.SQRT1_2, 1)
    expect(next.px).toBeCloseTo(100 + 70 * Math.SQRT1_2, 10)
    expect(next.py).toBeCloseTo(100 + 70 * Math.SQRT1_2, 10)
    expect(next.facing).toBe('right') // 45° 取水平主轴
  })

  it('边界钳制:出界钳回脚部盒内缩位(右/下 = 480−5 / 270−3,左/上 = 5 / 3)', () => {
    const br = step({ px: 100, py: 100, facing: 'down' }, 1, 1, 10)
    expect(br.px).toBeCloseTo(480 - PLAYER_HALF_W, 10)
    expect(br.py).toBeCloseTo(270 - PLAYER_HALF_H, 10)
    const tl = step({ px: 100, py: 100, facing: 'down' }, -1, -1, 10)
    expect(tl.px).toBe(5)
    expect(tl.py).toBe(3)
    expect(tl.facing).toBe('up') // |ex| = 95 < |ey| = 97,竖直主轴
    expect(step({ px: 100, py: 100, facing: 'down' }, -1, 0, 10).facing).toBe('left')
  })

  it('轴分离 try/cancel:被挡轴整步取消,另一轴照走(沿墙滑行,朝向转滑行方向)', () => {
    const next = step({ px: 380, py: 100, facing: 'right' }, 1, 1, 1, wallWorld(400))
    expect(next.px).toBe(380) // x 轴被墙挡:整步取消
    expect(next.py).toBeCloseTo(170, 10) // y 轴无阻挡:照走
    expect(next.facing).toBe('down') // 实际位移只剩 y 主轴
  })

  it('被挡轴整步取消:停在墙沿一个步长之内,不切半步、不穿墙', () => {
    const next = step({ px: 394, py: 100, facing: 'right' }, 1, 0, 0.1, wallWorld(400))
    expect(next.px).toBe(394) // 394 + 7 越墙 → 取消;394 + 5 = 墙沿内
  })

  it('朝向四向:按实际位移主轴,水平优先(45° 取水平)', () => {
    expect(step({ px: 100, py: 100, facing: 'down' }, 1, 0.5).facing).toBe('right')
    expect(step({ px: 100, py: 100, facing: 'down' }, -1, -0.5).facing).toBe('left')
    expect(step({ px: 100, py: 100, facing: 'right' }, 0.5, 1).facing).toBe('down')
    expect(step({ px: 100, py: 100, facing: 'right' }, -0.5, -1).facing).toBe('up')
  })

  it('静止(零输入)保持朝向与位置', () => {
    const next = step({ px: 100, py: 100, facing: 'left' }, 0, 0, DT)
    expect(next).toEqual({ px: 100, py: 100, facing: 'left' })
  })

  it('微位移(< MOVE_EPS)位置照走、朝向保持', () => {
    const next = step({ px: 100, py: 100, facing: 'up' }, 1, 0, 0.001)
    expect(next.px).toBeCloseTo(100.07, 10)
    expect(next.facing).toBe('up')
  })

  it('纯函数:不修改传入状态,返回新对象', () => {
    const prev: MovementState = { px: 100, py: 100, facing: 'down' }
    const next = step(prev, 1, 0, 1)
    expect(prev).toEqual({ px: 100, py: 100, facing: 'down' })
    expect(next).not.toBe(prev)
  })

  it('轴序契约:y 轴碰撞查询用 x 轴落定后的位置(与既有实现逐位一致)', () => {
    const calls: Array<[number, number]> = []
    const world: WorldCollisionSource = {
      widthPx: 480,
      heightPx: 270,
      blockedBox: (cx, cy) => {
        calls.push([cx, cy])
        return false
      },
    }
    integrateMovement({ px: 100, py: 100, facing: 'down' }, { dt: 1, moveX: 0.5, moveY: 1 }, world)
    expect(calls).toEqual([
      [135, 100], // x 轴:目标 cx,查询用进入帧的 py
      [135, 170], // y 轴:x 已落定后的 px
    ])
  })
})

describe('CoreLoop 经注入消费积分器(票 #70:单一积分,行为逐位不变)', () => {
  it('idle 逐帧驱动:CoreLoop 与独立积分器链逐位一致(位置/朝向)', () => {
    const world = wallWorld(400)
    const core = new CoreLoop(new Rng(11))
    core.setWorldCollision(world)
    core.px = 72
    core.py = 72
    // 确定性输入序列:走停换向 + 顶墙,覆盖积分器全部分支
    const inputs: Array<[number, number]> = [
      [1, 0], [1, 0.5], [0, 0], [0.5, 1], [-1, 0], [-1, -1],
      [1, 1], [1, 1], [0, 1], [0, 0], [-0.5, 0.5], [1, 0],
    ]
    let state: MovementState = { px: core.px, py: core.py, facing: core.facing }
    for (let f = 0; f < 120; f++) {
      const [moveX, moveY] = inputs[f % inputs.length]!
      core.update(DT, { holding: false, moveX, moveY })
      state = integrateMovement(state, { dt: DT, moveX, moveY }, world)
      expect(core.px).toBe(state.px)
      expect(core.py).toBe(state.py)
      expect(core.facing).toBe(state.facing)
    }
  })

  it('垂钓中(非 idle)不积分:位置冻结,与现状一致', () => {
    const core = new CoreLoop(new Rng(3))
    core.setInteractionSource(() => ({ kind: 'spot' }))
    core.px = 100
    core.py = 100
    core.update(DT, { holding: true, moveX: 1, moveY: 0 }) // 按下 → charging(锁移动)
    expect(core.phase).toBe('charging')
    const px = core.px
    core.update(DT, { holding: true, moveX: 1, moveY: 0 })
    expect(core.px).toBe(px)
  })
})
