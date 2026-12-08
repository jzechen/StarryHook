import { describe, expect, it } from 'vitest'
import { CoreLoop } from '../core/coreLoop'
import type { InteractionTargetView } from '../core/coreLoop'
import { baitEffectSource } from '../ui/economyWiring'
import { Rng } from '../core/rng'
import { WalletStore } from '../core/wallet'
import { memoryStorage } from '../testing/memoryStorage'
import { WORLD_MAPS } from '../world/maps'
import { parseInteractionSpots } from '../world/interactions'
import { GUEST_SEED_SALT, HostGuestRod, sessionGuestRng } from './hostGuest'

/**
 * 房主侧客人竿(票 #72,spec #69 §2.1「客人的竿 = 房主侧第二个 CoreLoop 实例」):
 * 每帧以网络位置覆盖移动后再 update(#66 实测数据点:px/py/facing 公开字段
 * 直写);interact 查询绑客人最新位置(钓位半径 24px vs 30Hz ≈2.3px/帧,无误拒);
 * 垂钓输入上行归票 #74——本票 holding 恒为电平 false,竿不会离开 idle。
 */
const DT = 1 / 60

/** 村舍北岸钓位物件点(村舍图第一钓位,近岸可行走) */
function villageSpot(): { x: number; y: number } {
  const spots = parseInteractionSpots(WORLD_MAPS.village.objects, WORLD_MAPS.village.tileWidth)
  const spot = spots.find(s => s.kind === 'spot')
  if (!spot) throw new Error('村舍图应有钓位物件')
  return { x: spot.x, y: spot.y }
}

function makeRod(): HostGuestRod {
  return new HostGuestRod({ seed: 1234, weather: 'sunny', hue: 200, interactionSource: () => null })
}

describe('客人竿种子派生(spec §2.1:主种子 + 固定盐,RNG 盐派生与天气对齐)', () => {
  it('sessionGuestRng = 主种子 ⊕ 盐 派生(独立流,主序列一个 draw 不动)', () => {
    const a = sessionGuestRng(42)
    const b = sessionGuestRng(42)
    expect(b.seed).toBe(a.seed)
    expect(a.seed).not.toBe(42)
    expect(a.seed).not.toBe(new Rng(42).seed)
  })

  it('盐为非零常量(避免与主种子恒等的退化)', () => {
    expect(GUEST_SEED_SALT).not.toBe(0)
  })
})

describe('网络位置覆盖(#66 数据点:公开字段直写,覆盖后再 update)', () => {
  it('applyPosition + update(dt) → px/py/facing = 网络位置(零移动输入不漂移)', () => {
    const rod = makeRod()
    rod.applyPosition({ mapId: 'village', x: 300.5, y: 208.25, facing: 'left' })
    rod.update(DT)
    expect(rod.view.px).toBe(300.5)
    expect(rod.view.py).toBe(208.25)
    expect(rod.view.facing).toBe('left')
  })

  it('连续位置流逐帧跟随(30Hz 流驱动,60fps 渲染间不丢最后一拍)', () => {
    const rod = makeRod()
    rod.applyPosition({ mapId: 'village', x: 100, y: 100, facing: 'down' })
    rod.update(DT)
    rod.applyPosition({ mapId: 'village', x: 104, y: 102, facing: 'right' })
    rod.update(DT)
    expect(rod.view.px).toBe(104)
    expect(rod.view.py).toBe(102)
    expect(rod.view.facing).toBe('right')
  })

  it('未收到位置前 update 安全(初始位不越界)', () => {
    const rod = makeRod()
    rod.update(DT)
    expect(Number.isFinite(rod.view.px)).toBe(true)
    expect(Number.isFinite(rod.view.py)).toBe(true)
  })
})

describe('interact 查询绑客人最新位置(spec §2.1:钓位半径无误拒)', () => {
  it('客人站在钓位范围内按下:门禁通过,竿进入蓄力(位置查询 = 网络位置)', () => {
    const spot = villageSpot()
    let queried: InteractionTargetView | null = null
    const rod = new HostGuestRod({
      seed: 1,
      weather: 'sunny',
      hue: 0,
      interactionSource: () => {
        queried = { kind: 'spot' }
        return queried
      },
    })
    rod.applyPosition({ mapId: 'village', x: spot.x, y: spot.y, facing: 'down' })
    rod.update(DT, true) // holding 电平(30Hz,票 #74 上行接此缝)→ 按下边沿
    expect(rod.view.phase).toBe('charging')
    expect(queried).not.toBeNull()
  })

  it('来源查询发生在 idle 按下时刻(同本地键鼠路径,房主侧按电平自行推导边沿)', () => {
    let calls = 0
    const rod = new HostGuestRod({ seed: 1, weather: 'sunny', hue: 0, interactionSource: () => { calls++; return null } })
    rod.update(DT)
    expect(calls).toBe(0) // 未按下不查询(核心门禁口径)
    rod.update(DT, true)
    expect(calls).toBe(1) // 按下边沿恰好查询一次
  })
})

describe('会话态供给(frame 载荷与跨图渲染判定)', () => {
  it('未进场:mapId null、joined false;进场后透出最新 mapId 与会话得分', () => {
    const rod = makeRod()
    expect(rod.mapId).toBeNull()
    expect(rod.score).toBe(0)
    rod.applyPosition({ mapId: 'river', x: 500, y: 232, facing: 'left' })
    expect(rod.mapId).toBe('river')
    expect(rod.hue).toBe(200)
  })

  it('view 即 CoreLoop 本体(结构化视图,票 #70 装配缝)', () => {
    const rod = makeRod()
    expect(rod.view).toBeInstanceOf(CoreLoop)
  })
})

describe('竿装备镜像(票 #74,spec §1.1 成长只读镜像:客人的竿 = 房主当前装备)', () => {
  it('setRodParams 透传内核:注入后竿参数与房主当前值一致(绿条手感同源)', () => {
    const rod = makeRod()
    const hostParams = { height: 0.32, vUp: 1.6, vDown: 1.3, response: 17, tapBoost: 0.62, bounce: 0.26 }
    rod.setRodParams(hostParams)
    expect(rod.view.rodParams).toStrictEqual(hostParams)
  })

  it('捕获品质透出(捕获分流落账读数;CoreView 无此成员,帧下行补齐)', () => {
    const rod = makeRod()
    expect(rod.caughtQuality).toBe('normal')
    // view 即内核本体(既有装配缝):内核结算沿写入品质,包装层读数随动
    ;(rod.view as CoreLoop).caughtQuality = 'gold'
    expect(rod.caughtQuality).toBe('gold')
  })

  it('renderState:垂钓演出面快照(帧下行 guest.rod 同源,与 rodSnapshot 同形)', () => {
    const rod = new HostGuestRod({
      seed: 7,
      weather: 'sunny',
      hue: 0,
      interactionSource: () => ({ kind: 'spot' }),
    })
    rod.applyPosition({ mapId: 'village', x: 408, y: 248, facing: 'down' })
    rod.update(1 / 60, true) // 按下沿 → charging(交互门禁通过)
    rod.update(1 / 60, true) // 蓄力帧:power 起步累积
    expect(rod.renderState.phase).toBe('charging')
    expect(rod.renderState.power).toBeGreaterThan(0)
    // 松开 → 抛竿:castX/castY 定锚在抛竿瞬间的网络位置(浮标起飞点)
    rod.update(1 / 60, false)
    const snap = rod.renderState
    expect(snap.phase).toBe('waiting')
    expect(snap.castX).toBe(408)
    expect(snap.castY).toBe(248)
    expect(snap.fishId).toBeNull()
  })
})

describe('客人断线:竿停喂输入自然脱钩(票 #77,spec §2.5「零新增核心转移」)', () => {
  /** 断线即停喂:此后 update 只喂 holding=false 电平(与 main.ts 断开沿同款) */
  it('等待中断喂:等待 → 咬钩 → 窗口耗尽 → 脱钩(既有状态机自然走完)', () => {
    const rod = new HostGuestRod({
      seed: 1,
      weather: 'sunny',
      hue: 0,
      interactionSource: () => ({ kind: 'spot' }),
    })
    const spot = villageSpot()
    rod.applyPosition({ mapId: 'village', x: spot.x, y: spot.y, facing: 'down' })
    rod.update(DT, true)
    for (let i = 0; i < Math.round(1 / DT); i++) rod.update(DT, true)
    rod.update(DT, false)
    expect(rod.view.phase).toBe('waiting')
    // 停喂后仅以空电平推进(断线沿之后房主侧不再收到 input,电平恒 false)
    let bit = false
    for (let i = 0; i < 60 * 10 && !bit; i++) {
      rod.update(DT, false)
      if (rod.view.phase === 'bite') bit = true
    }
    expect(bit).toBe(true)
    expect(rod.view.fish).not.toBeNull()
    let escaped = false
    for (let i = 0; i < 60 * 10 && !escaped; i++) {
      rod.update(DT, false)
      if (rod.view.phase === 'escaped') escaped = true
    }
    expect(escaped).toBe(true)
    expect(rod.score).toBe(0) // 脱钩不计分,客人会话得分不动
  })

  it('小游戏断喂:无输入 → 绿条坠落 → 进度流失 → 脱钩', () => {
    const rod = new HostGuestRod({
      seed: 1,
      weather: 'sunny',
      hue: 0,
      interactionSource: () => ({ kind: 'spot' }),
    })
    const spot = villageSpot()
    rod.applyPosition({ mapId: 'village', x: spot.x, y: spot.y, facing: 'down' })
    rod.update(DT, true)
    for (let i = 0; i < Math.round(1 / DT); i++) rod.update(DT, true)
    rod.update(DT, false)
    for (let i = 0; i < 60 * 10 && rod.view.phase === 'waiting'; i++) rod.update(DT, false)
    rod.update(DT, true) // 窗口内起竿(断线前已进小游戏)
    expect(rod.view.phase).toBe('minigame')
    // 停喂:绿条无输入坠落,鱼脱开同步 → 进度流失至脱钩(零新增转移)
    let escaped = false
    for (let i = 0; i < 60 * 30 && !escaped; i++) {
      rod.update(DT, false)
      if (rod.view.phase === 'escaped') escaped = true
    }
    expect(escaped).toBe(true)
    expect(rod.score).toBe(0)
  })
})

describe('共享鱼饵(票 #75,spec §1.2「房主装备什么,双方抛竿都吃该效果、都从共享库存扣」)', () => {
  /** 蓄满抛竿进入 waiting(economyWiring.test 的 castFull 同款驱动,经 HostGuestRod 电平缝) */
  function castFull(rod: HostGuestRod): void {
    rod.update(DT, true)
    for (let i = 0; i < Math.round(1 / DT); i++) rod.update(DT, true)
    rod.update(DT, false)
  }

  function rodAtSpot(): HostGuestRod {
    const rod = new HostGuestRod({ seed: 1, weather: 'sunny', hue: 0, interactionSource: () => ({ kind: 'spot' }) })
    const spot = villageSpot()
    rod.applyPosition({ mapId: 'village', x: spot.x, y: spot.y, facing: 'down' })
    return rod
  }

  it('注入共享来源后客人抛竿:从共享库存消耗恰好一支(效果与房主同源)', () => {
    const wallet = new WalletStore(memoryStorage())
    wallet.grantBait('xianger', 2)
    wallet.equip('xianger')
    const rod = rodAtSpot()
    rod.setBaitEffectSource(baitEffectSource(wallet))
    castFull(rod)
    expect(rod.view.phase).toBe('waiting')
    expect(wallet.baitCount('xianger')).toBe(1)
  })

  it('未注入来源:客人竿抛竿不消耗共享库存(#74 现状 = 缺省逐位一致)', () => {
    const wallet = new WalletStore(memoryStorage())
    wallet.grantBait('xianger', 2)
    wallet.equip('xianger')
    const rod = rodAtSpot()
    castFull(rod)
    expect(rod.view.phase).toBe('waiting')
    expect(wallet.baitCount('xianger')).toBe(2)
  })
})
