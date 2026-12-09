import { describe, expect, it } from 'vitest'
import { CoreLoop } from '../core/coreLoop'
import type { InteractionTargetView } from '../core/coreLoop'
import type { MapId } from '../core/types'
import { baitEffectSource } from '../ui/economyWiring'
import { Rng } from '../core/rng'
import { WalletStore } from '../core/wallet'
import { memoryStorage } from '../testing/memoryStorage'
import { WORLD_MAPS } from '../world/maps'
import { parseInteractionSpots } from '../world/interactions'
import { GUEST_SEED_SALT, guestSpotSource, HostGuestRod, sessionGuestRng } from './hostGuest'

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

describe('碰撞世界随客人 mapId 重绑(review 修复:第二实例缺省 480×270 单屏世界)', () => {
  it('实图位置不被钳进缺省单屏世界:applyPosition(900,400) → update → 位置保持', () => {
    // 缺省世界 480×270,内缩脚部盒后钳制点 (475,267)——实图 960×416 内的合法
    // 位置必须原样保留(零移动积分对可行走点是恒等变换)
    const rod = makeRod()
    rod.applyPosition({ mapId: 'village', x: 900, y: 400, facing: 'down' })
    rod.update(DT)
    expect(rod.view.px).toBe(900)
    expect(rod.view.py).toBe(400)
  })

  it('抛竿锚点随实图位置:界外区域抛竿 castX/castY 记在网络位置,不记钳制点', () => {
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
    expect(rod.view.castX).toBe(spot.x)
    expect(rod.view.castY).toBe(spot.y)
  })

  it('客人换图随行重绑:跨图后的位置样本按新图边界积分(村舍 → 河谷)', () => {
    const rod = makeRod()
    rod.applyPosition({ mapId: 'village', x: 100, y: 100, facing: 'down' })
    rod.update(DT)
    rod.applyPosition({ mapId: 'river', x: 800, y: 300, facing: 'left' })
    rod.update(DT)
    expect(rod.view.px).toBe(800)
    expect(rod.view.py).toBe(300)
    expect(rod.view.facing).toBe('left')
  })

  it('同图重复样本不重复重绑(30Hz 位置流零额外构造开销)', () => {
    const rod = makeRod()
    rod.applyPosition({ mapId: 'village', x: 100, y: 100, facing: 'down' })
    rod.update(DT)
    const before = rod.view.px
    for (let i = 0; i < 30; i++) {
      rod.applyPosition({ mapId: 'village', x: 100, y: 100, facing: 'down' })
      rod.update(DT)
    }
    expect(rod.view.px).toBe(before)
  })

  it('未知 mapId(decode 只验非空串)不构造碰撞世界:保持原绑定,不抛', () => {
    const rod = makeRod()
    rod.applyPosition({ mapId: 'village', x: 100, y: 100, facing: 'down' })
    rod.update(DT)
    expect(() => {
      rod.applyPosition({ mapId: '不存在的图' as MapId, x: 100, y: 100, facing: 'down' })
      rod.update(DT)
    }).not.toThrow()
    expect(rod.view.px).toBe(100)
  })
})

describe('客人竿水域随图对齐(rebind 一次绑全:碰撞 + 水域)', () => {
  it('客人 pos 流到河谷:内层 area 随之切到河谷水域(此前恒缺省村舍池,出鱼池按错池 roll)', () => {
    const rod = makeRod()
    rod.applyPosition({ mapId: 'river', x: 500, y: 232, facing: 'left' })
    rod.update(DT)
    expect(rod.view.area).toBe('river')
  })

  it('客人 pos 流到湖畔:area 切湖(deriveWaterArea 单源,与 director 入图同缝)', () => {
    const rod = makeRod()
    rod.applyPosition({ mapId: 'lake', x: 480, y: 208, facing: 'up' })
    rod.update(DT)
    expect(rod.view.area).toBe('lake')
  })

  it('换图重绑:村→河,area 跟随(与碰撞世界同一 rebind 单点,无双入口)', () => {
    const rod = makeRod()
    rod.applyPosition({ mapId: 'village', x: 100, y: 100, facing: 'down' })
    rod.update(DT)
    expect(rod.view.area).toBe('pond')
    rod.applyPosition({ mapId: 'river', x: 500, y: 232, facing: 'left' })
    rod.update(DT)
    expect(rod.view.area).toBe('river')
  })

  it('垂钓相不切水(setWater 仅 idle 既有语义):非 idle 保持原水域,回 idle 后由位置流补齐', () => {
    const rod = makeRod()
    rod.applyPosition({ mapId: 'village', x: 100, y: 100, facing: 'down' })
    rod.update(DT)
    ;(rod.view as CoreLoop).phase = 'waiting' // 垂钓相(view 即内核的既有测试姿态)
    rod.applyPosition({ mapId: 'river', x: 500, y: 232, facing: 'left' })
    rod.update(DT)
    expect(rod.view.area).toBe('pond') // 非 idle:核心拒绝切水,原水域保持
    ;(rod.view as CoreLoop).phase = 'idle'
    rod.applyPosition({ mapId: 'river', x: 500, y: 232, facing: 'left' })
    rod.update(DT)
    expect(rod.view.area).toBe('river') // 回 idle:下一样本补齐(30Hz 位置流,无一次性窗口)
  })
})

describe('guestSpotSource(组合根装配缝,review 修复:decode 信任边界消费侧裁决)', () => {
  /** 组合根同款解析(按 mapId 惰性解析在组合根,测试直连) */
  const villageSpotsOf = (): ReturnType<typeof parseInteractionSpots> =>
    parseInteractionSpots(WORLD_MAPS.village.objects, WORLD_MAPS.village.tileWidth)

  it('钓位乘子透传(#38):命中带 spotMul 的钓位,倍率表原样随读数上行', () => {
    const riverSpots = parseInteractionSpots(WORLD_MAPS.river.objects, WORLD_MAPS.river.tileWidth)
    const mulSpot = riverSpots.find(s => s.kind === 'spot' && s.spotMul !== undefined)
    if (!mulSpot) throw new Error('河谷图应有带 spotMul 的钓位物件')
    const target = guestSpotSource({ mapId: 'river', x: mulSpot.x, y: mulSpot.y, facing: 'down' }, () => riverSpots)
    expect(target).toStrictEqual({ kind: 'spot', spotMul: { qianzhuinian: 2 } })
  })

  it('未知 mapId:返回 null,不抛(decode 只验非空串,语义键由消费侧裁决)', () => {
    expect(() =>
      guestSpotSource({ mapId: '不存在的图' as MapId, x: 100, y: 100, facing: 'down' }, villageSpotsOf),
    ).not.toThrow()
    expect(guestSpotSource({ mapId: '不存在的图' as MapId, x: 100, y: 100, facing: 'down' }, villageSpotsOf)).toBeNull()
  })

  it('无位置流(未进场):返回 null', () => {
    expect(guestSpotSource(null, villageSpotsOf)).toBeNull()
  })

  it('已知 mapId 且站在钓位范围:返回钓位门禁读数(主线行为不变)', () => {
    const spot = villageSpot()
    const target = guestSpotSource({ mapId: 'village', x: spot.x, y: spot.y, facing: 'down' }, villageSpotsOf)
    expect(target?.kind).toBe('spot')
  })

  it('已知 mapId 但范围内无交互点:返回 null', () => {
    expect(guestSpotSource({ mapId: 'village', x: 10, y: 10, facing: 'down' }, villageSpotsOf)).toBeNull()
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
