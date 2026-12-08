import { Application, Container, Texture } from 'pixi.js'
import { describe, expect, it, vi } from 'vitest'
import { FISH } from '../core/fishCatalog'
import { PLAYER_POSITION_KEY } from '../core/playerPosition'
import { CoreLoop } from '../core/coreLoop'
import type { CoreView } from '../core/coreView'
import { Rng } from '../core/rng'
import type { KvStorage } from '../core/kvSnapshot'
import type { UpdateInput } from '../core/coreLoop'
import type { SceneTextures } from './textures'
import { WorldDirector } from './worldDirector'
import { WorldScene } from './worldScene'
import type { RemoteGuestRender } from './worldScene'
import { WORLD_MAPS } from '../world/maps'

/**
 * 世界导演(票 #35 端到端编排缝):开机按快照恢复(位置+朝向+水域)、
 * 走到出口 → 过场(输入锁、不写存档)→ 换图落位(朝向保持)→ 对侧入口出现;
 * 仅 idle 落盘。核心循环不感知过场——本测试即模拟组合根 ticker 的调用序
 * (未锁定才喂输入 → director.update),在真实三图数据上驱动。
 *
 * 测试环境为 node(无 DOM/Pixi 渲染器):Text 依赖 canvas,以桩替换(沿
 * worldScene.test.ts);stage 用真实 Container 收容场景树。
 */
vi.mock('pixi.js', async (importOriginal) => {
  const pixi = await importOriginal<typeof import('pixi.js')>()
  class StubText extends pixi.Container {
    anchor = { set: () => {} }
  }
  return { ...pixi, Text: StubText }
})

function fakeTextures(): SceneTextures {
  const tex = () => new Texture()
  const n = (count: number) => Array.from({ length: count }, tex)
  return {
    waterFrames: n(13),
    grassTile: tex(),
    waveFrames: { top: n(8), right: n(8), bottom: n(8), left: n(8) },
    playerFrames: { down: n(4), up: n(4), left: n(4), right: n(4) },
    townTiles: n(132),
    chestFrames: { closed: tex(), open: tex() },
    farmerStand: tex(),
    bobber: tex(),
    // 行序契约 = 鱼种(票 #53):占位帧按目录逐鱼 2 帧
    fishFrames: Object.fromEntries(FISH.map((f) => [f.id, n(2)])),
  }
}

/** 计数 kv:记录 player-position 键的写入次数 */
function countingKv(): KvStorage & { writes: number } {
  const mem = new Map<string, string>()
  const kv = {
    writes: 0,
    get: (key: string) => mem.get(key) ?? null,
    set: (key: string, value: string) => {
      mem.set(key, value)
      kv.writes++
    },
  }
  return kv
}

function fakeApp() {
  const stage = new Container()
  const app = { screen: { width: 480, height: 270 }, stage } as unknown as Application
  return app
}

const DT = 1 / 60
const STILL: UpdateInput = { holding: false, moveX: 0, moveY: 0 }

/** 组合根 ticker 的调用序:未锁定才喂输入 → director 推进(过场/换图/存档/渲染) */
function tick(director: WorldDirector, core: CoreLoop, t: number, dt: number, input: UpdateInput = STILL): void {
  if (!director.inputLocked) core.update(dt, input)
  director.update(t, dt)
}

/** 村舍东出口触发区内的一点(56–57 列 × 12–13 行) */
const VILLAGE_EAST_IN = { x: 900, y: 208 }
/** 河谷西出口触发区内的一点(2–3 列 × 12–13 行) */
const RIVER_WEST_IN = { x: 50, y: 208 }

describe('WorldDirector:开机恢复(位置是唯一持久的世界状态)', () => {
  it('无快照 → 村舍出生点、朝向下、水域 = 池塘', () => {
    const core = new CoreLoop(new Rng(1))
    const director = new WorldDirector({ app: fakeApp(), textures: fakeTextures(), core, storage: countingKv() })
    expect(director.mapId).toBe('village')
    expect(core.px).toBe(72)
    expect(core.py).toBe(72)
    expect(core.facing).toBe('down')
    expect(core.area).toBe('pond')
  })

  it('有快照 → 精确恢复位置与朝向,水域由 mapId 推导(不落库)', () => {
    const kv = countingKv()
    kv.set(PLAYER_POSITION_KEY, JSON.stringify({ mapId: 'lake', x: 520, y: 264, facing: 'up' }))
    const core = new CoreLoop(new Rng(1))
    const director = new WorldDirector({ app: fakeApp(), textures: fakeTextures(), core, storage: kv })
    expect(director.mapId).toBe('lake')
    expect(core.px).toBe(520)
    expect(core.py).toBe(264)
    expect(core.facing).toBe('up')
    expect(core.area).toBe('lake')
  })

  it('快照位置落在不可走 cell(旧版数据/改图)→ 按无快照降级回村舍出生点', () => {
    const kv = countingKv()
    kv.set(PLAYER_POSITION_KEY, JSON.stringify({ mapId: 'village', x: 480, y: 248, facing: 'down' })) // 池塘中央
    const core = new CoreLoop(new Rng(1))
    const director = new WorldDirector({ app: fakeApp(), textures: fakeTextures(), core, storage: kv })
    expect(director.mapId).toBe('village')
    expect(core.px).toBe(72)
    expect(core.py).toBe(72)
  })
})

/** 村舍东出口走入(共享:过场编排与票 #46 横幅/浮签门禁都要走一遍过场) */
function walkInVillageEast(): { director: WorldDirector; core: CoreLoop } {
  const core = new CoreLoop(new Rng(1))
  const director = new WorldDirector({ app: fakeApp(), textures: fakeTextures(), core, storage: countingKv() })
  core.px = VILLAGE_EAST_IN.x
  core.py = VILLAGE_EAST_IN.y
  core.facing = 'right' // 行进方向:东
  tick(director, core, 0, DT)
  return { director, core }
}

describe('WorldDirector:出口过场(走到触发 → 淡黑 → 对侧入口,朝向保持)', () => {
  it('走入触发区:立即进入过场(输入锁定)', () => {
    const { director } = walkInVillageEast()
    expect(director.inputLocked).toBe(true)
  })

  it('淡黑 ~300ms 后换图:落到河谷对侧入口,朝向保持行进方向,水域随图推导', () => {
    const { director, core } = walkInVillageEast()
    let t = DT
    for (let i = 0; i < 120 && director.inputLocked; i++) {
      tick(director, core, t, DT)
      t += DT
    }
    expect(director.inputLocked).toBe(false) // 过场完成
    expect(director.mapId).toBe('river')
    expect(core.px).toBe(88)
    expect(core.py).toBe(208)
    expect(core.facing).toBe('right') // 朝向保持行进方向
    expect(core.area).toBe('river') // 水域由 mapId 推导
  })

  it('到达点不在对侧触发区内:过场后原地不动不会被弹回', () => {
    const { director, core } = walkInVillageEast()
    let t = DT
    for (let i = 0; i < 120 && director.inputLocked; i++) {
      tick(director, core, t, DT)
      t += DT
    }
    for (let i = 0; i < 30; i++) tick(director, core, t, DT)
    expect(director.mapId).toBe('river')
    expect(core.px).toBe(88)
  })

  it('往返走通:河谷西出口 → 村舍东入口(位置/水域随之正确)', () => {
    const { director, core } = walkInVillageEast()
    let t = DT
    for (let i = 0; i < 120 && director.inputLocked; i++) {
      tick(director, core, t, DT)
      t += DT
    }
    expect(director.mapId).toBe('river')
    core.px = RIVER_WEST_IN.x
    core.py = RIVER_WEST_IN.y
    core.facing = 'left'
    tick(director, core, t, DT)
    expect(director.inputLocked).toBe(true)
    for (let i = 0; i < 120 && director.inputLocked; i++) {
      tick(director, core, t, DT)
      t += DT
    }
    expect(director.mapId).toBe('village')
    expect(core.px).toBe(872)
    expect(core.py).toBe(208)
    expect(core.facing).toBe('left')
    expect(core.area).toBe('pond')
  })

  it('过场中输入锁定:淡出阶段喂了移动输入位置也不动(组合根 gating 之外的双保险)', () => {
    const { director, core } = walkInVillageEast()
    const lockedPx = core.px
    let t = DT
    for (let i = 0; i < 12; i++) {
      // 淡出阶段(~0.2s)持续喂输入:组合根 gating 会拦下,位置冻结在触发点
      tick(director, core, t, DT, { holding: false, moveX: 1, moveY: 0 })
      t += DT
    }
    expect(director.inputLocked).toBe(true)
    expect(core.px).toBe(lockedPx)
  })
})

describe('WorldDirector:存档门禁(仅 idle 落盘;垂钓/过场中不写)', () => {
  it('垂钓全程(charging/waiting/bite/minigame/结算)零写入;回 idle 后恢复落盘', () => {
    const kv = countingKv()
    const core = new CoreLoop(new Rng(3))
    const director = new WorldDirector({ app: fakeApp(), textures: fakeTextures(), core, storage: kv })
    // 票 #36 抛竿门禁:idle 按下须在钓位范围内——测试桩恒供「在钓位」,
    // 只验存档门禁,不重复钓位判定(那是 interactions/核心门禁的测试域)
    core.setInteractionSource(() => ({ kind: 'spot' }))
    let t = 0
    // 抛竿:按下蓄力 → 松开 → 等待
    tick(director, core, t, DT, { holding: true, moveX: 0, moveY: 0 })
    t += DT
    expect(core.phase).toBe('charging')
    tick(director, core, t, DT, { holding: false, moveX: 0, moveY: 0 })
    t += DT
    expect(core.phase).toBe('waiting')
    // 等待 + 咬钩 + 小游戏 + 结算,直到回 idle(上限 20s)
    for (let i = 0; i < 1200 && core.phase !== 'idle'; i++) {
      const holding = core.phase === 'waiting' || core.phase === 'bite' || core.phase === 'minigame'
      tick(director, core, t, DT, { holding, moveX: 0, moveY: 0 })
      t += DT
    }
    expect(core.phase).toBe('idle')
    expect(kv.writes).toBe(0) // 垂钓全程零写入
    // 回 idle 后位置持续落盘
    for (let i = 0; i < 40; i++) tick(director, core, t, DT)
    t += 40 * DT
    expect(kv.writes).toBeGreaterThan(0)
  })

  it('过场全程零写入;到达帧(过场刚结束)位置立即落盘', () => {
    const kv = countingKv()
    const core = new CoreLoop(new Rng(1))
    const director = new WorldDirector({ app: fakeApp(), textures: fakeTextures(), core, storage: kv })
    core.px = VILLAGE_EAST_IN.x
    core.py = VILLAGE_EAST_IN.y
    tick(director, core, 0, DT)
    expect(director.inputLocked).toBe(true)
    expect(kv.writes).toBe(0)
    let t = DT
    // 推进 ~0.43s:淡出已走完(switch 已发生)、淡入进行中——仍在过场,零写入
    for (let i = 0; i < 25; i++) {
      tick(director, core, t, DT)
      t += DT
    }
    expect(director.inputLocked).toBe(true)
    expect(director.mapId).toBe('river') // 已换图,但过场未结束
    expect(kv.writes).toBe(0)
    // 走完淡入:到达帧输入解锁,位置立即落盘
    for (let i = 0; i < 30 && director.inputLocked; i++) {
      tick(director, core, t, DT)
      t += DT
    }
    expect(director.inputLocked).toBe(false)
    expect(kv.writes).toBe(1)
  })
})

describe('WorldDirector:常驻顶层容器(换图不掩埋大满贯演出层)', () => {
  it('换图重建场景后,登记的屏空间容器仍置顶(开机层序:场景 < 遮罩 < 演出)', () => {
    const app = fakeApp()
    const core = new CoreLoop(new Rng(1))
    const director = new WorldDirector({ app, textures: fakeTextures(), core, storage: countingKv() })
    // 模拟组合根:演出层挂 stage 顶层(遮罩之上),并向导演登记
    const pinned = new Container()
    app.stage.addChild(pinned)
    director.pinOnTop(pinned)
    // 走入村舍东出口 → 过场 → 换图重建场景
    core.px = VILLAGE_EAST_IN.x
    core.py = VILLAGE_EAST_IN.y
    core.facing = 'right'
    let t = 0
    tick(director, core, t, DT)
    t += DT
    for (let i = 0; i < 120 && director.inputLocked; i++) {
      tick(director, core, t, DT)
      t += DT
    }
    expect(director.mapId).toBe('river') // 确已换图
    // 换图后演出层必须仍在最顶(未登记时新场景树追加在它之上,演出被埋)
    const children = app.stage.children
    expect(children[children.length - 1]).toBe(pinned)
  })
})

describe('WorldDirector:碰撞注入随图切换', () => {
  it('恢复到河谷后行走受河谷水域阻挡:向南走进河流水带被挡在岸边', () => {
    const kv = countingKv()
    kv.set(PLAYER_POSITION_KEY, JSON.stringify({ mapId: 'river', x: 200, y: 220, facing: 'down' }))
    const core = new CoreLoop(new Rng(1))
    new WorldDirector({ app: fakeApp(), textures: fakeTextures(), core, storage: kv })
    // 河谷水带 15–17 行(y 240–288)横贯东西;村舍同点位 (200, 240+) 是草地——
    // 若碰撞来源未随图切换,玩家会一路走进 y > 240
    for (let i = 0; i < 90; i++) core.update(DT, { holding: false, moveX: 0, moveY: 1 })
    expect(core.py).toBeLessThan(240) // 被挡在岸线(脚部盒半高 3)
    expect(core.py).toBeGreaterThan(220) // 且确实向下走过
  })
})

/** 从公开场景树找容器(沿 worldScene.test.ts 的按标签检索先例) */
function findLabeled(root: Container, label: string): Container {
  let found: Container | undefined
  const walk = (node: Container): void => {
    if (node.label === label) found = node
    for (const child of node.children) walk(child)
  }
  walk(root)
  if (!found) throw new Error(`场景树里没有 label=${label} 的容器`)
  return found
}

describe('WorldDirector:场景横幅(票 #46,过场淡入完成沿触发 + 开机入图)', () => {
  it('开机即入图:构造完成后横幅在演(村舍池塘),约 2.5s 后自动收场', () => {
    const core = new CoreLoop(new Rng(1))
    const director = new WorldDirector({ app: fakeApp(), textures: fakeTextures(), core, storage: countingKv() })
    expect(director.sceneBanner.playing).toBe(true)
    expect(director.sceneBanner.label).toBe('村舍池塘')
    let t = 0
    for (let i = 0; i < 170; i++) {
      tick(director, core, t, DT)
      t += DT
    }
    expect(director.sceneBanner.playing).toBe(false)
  })

  it('过场中横幅仍是旧场景名;到达帧(淡入完成沿)换新场景名并重开时间线', () => {
    const { director, core } = walkInVillageEast()
    expect(director.sceneBanner.label).toBe('村舍池塘') // 开机横幅仍在演(2.5s 内)
    let t = DT
    for (let i = 0; i < 20; i++) {
      tick(director, core, t, DT)
      t += DT
    }
    expect(director.mapId).toBe('river') // 已换图(淡出走满)
    expect(director.sceneBanner.label).toBe('村舍池塘') // 过场中不触发(仍在淡入)
    for (let i = 0; i < 40 && director.inputLocked; i++) {
      tick(director, core, t, DT)
      t += DT
    }
    expect(director.inputLocked).toBe(false) // 淡入完成 = 到达沿
    expect(director.sceneBanner.playing).toBe(true)
    expect(director.sceneBanner.label).toBe('河谷')
  })
})

describe('WorldDirector:出口接近浮签的过场门禁(票 #46:过场中不显)', () => {
  const WARP_HINT = { x: 888, y: 208, label: '东 · 河谷 →' }

  it('非过场:浮签透传给场景(warp-prompt 容器可见)', () => {
    const app = fakeApp()
    const core = new CoreLoop(new Rng(1))
    const director = new WorldDirector({ app, textures: fakeTextures(), core, storage: countingKv() })
    director.update(0, DT, null, WARP_HINT)
    expect(findLabeled(app.stage, 'warp-prompt').visible).toBe(true)
  })

  it('过场中(输入锁定):浮签强制隐藏(到达帧恢复)', () => {
    const app = fakeApp()
    const core = new CoreLoop(new Rng(1))
    const director = new WorldDirector({ app, textures: fakeTextures(), core, storage: countingKv() })
    core.px = VILLAGE_EAST_IN.x
    core.py = VILLAGE_EAST_IN.y
    let t = 0
    tick(director, core, t, DT) // 触发过场
    t += DT
    expect(director.inputLocked).toBe(true)
    director.update(t, DT, null, WARP_HINT)
    expect(findLabeled(app.stage, 'warp-prompt').visible).toBe(false)
    // 到达帧:过场结束,同签恢复显示
    for (let i = 0; i < 60 && director.inputLocked; i++) {
      tick(director, core, t, DT)
      t += DT
    }
    director.update(t, DT, null, WARP_HINT)
    expect(findLabeled(app.stage, 'warp-prompt').visible).toBe(true)
  })
})

describe('WorldDirector:入图沿(票 #54 BGM 切轨挂点,与场景横幅同点)', () => {
  it('开机即入图:构造完成沿以起始场景通知恰好一次(位置快照恢复亦然)', () => {
    const kv = countingKv()
    kv.set(PLAYER_POSITION_KEY, JSON.stringify({ mapId: 'lake', x: 520, y: 264, facing: 'up' }))
    const core = new CoreLoop(new Rng(1))
    const entered: string[] = []
    new WorldDirector({ app: fakeApp(), textures: fakeTextures(), core, storage: kv, onSceneEntered: id => entered.push(id) })
    expect(entered).toEqual(['lake'])
  })

  it('过场中不通知;到达帧(淡入完成沿)以新场景通知恰好一次', () => {
    const core = new CoreLoop(new Rng(1))
    const entered: string[] = []
    const director = new WorldDirector({
      app: fakeApp(), textures: fakeTextures(), core, storage: countingKv(),
      onSceneEntered: id => entered.push(id),
    })
    expect(entered).toEqual(['village']) // 开机沿
    entered.length = 0
    core.px = VILLAGE_EAST_IN.x
    core.py = VILLAGE_EAST_IN.y
    core.facing = 'right'
    let t = 0
    tick(director, core, t, DT)
    t += DT
    for (let i = 0; i < 20; i++) {
      tick(director, core, t, DT)
      t += DT
    }
    expect(director.mapId).toBe('river') // 已换图(淡出走满)但过场未结束
    expect(entered).toEqual([]) // 过场中不通知
    for (let i = 0; i < 40 && director.inputLocked; i++) {
      tick(director, core, t, DT)
      t += DT
    }
    expect(director.inputLocked).toBe(false) // 到达沿
    expect(entered).toEqual(['river']) // 恰好一次
    // 后续帧不再重复通知
    for (let i = 0; i < 30; i++) {
      tick(director, core, t, DT)
      t += DT
    }
    expect(entered).toEqual(['river'])
  })
})

describe('WorldDirector:客人进场(票 #72,spec §2.4:出生点 = 村舍出生点,客人零落盘)', () => {
  /** 从村舍走到河谷(过场走满),得到 mapId = river 的导演 */
  function directorOnRiver(core: CoreLoop, director: WorldDirector): void {
    core.px = VILLAGE_EAST_IN.x
    core.py = VILLAGE_EAST_IN.y
    core.facing = 'right'
    let t = 0
    tick(director, core, t, DT)
    t += DT
    for (let i = 0; i < 120 && director.inputLocked; i++) {
      tick(director, core, t, DT)
      t += DT
    }
    expect(director.mapId).toBe('river')
  }

  it('客人进场:直落村舍出生点(idle、朝下、水域 = 池塘),无过场', () => {
    const core = new CoreLoop(new Rng(1))
    const director = new WorldDirector({ app: fakeApp(), textures: fakeTextures(), core, storage: countingKv() })
    director.enterGuestSession()
    expect(director.mapId).toBe('village')
    expect(core.px).toBe(WORLD_MAPS.village.spawn.x)
    expect(core.py).toBe(WORLD_MAPS.village.spawn.y)
    expect(core.facing).toBe('down')
    expect(core.area).toBe('pond')
    expect(director.inputLocked).toBe(false)
  })

  it('跨图进场:河谷 → 村舍出生点(换图落位 + 碰撞随图注入 + 入图沿通知)', () => {
    const core = new CoreLoop(new Rng(1))
    const entered: string[] = []
    const director = new WorldDirector({
      app: fakeApp(),
      textures: fakeTextures(),
      core,
      storage: countingKv(),
      onSceneEntered: mapId => entered.push(mapId),
    })
    directorOnRiver(core, director)
    entered.length = 0
    director.enterGuestSession()
    expect(director.mapId).toBe('village')
    expect(core.px).toBe(WORLD_MAPS.village.spawn.x)
    expect(core.py).toBe(WORLD_MAPS.village.spawn.y)
    expect(entered).toEqual(['village']) // 入图沿恰好一次(BGM 随图起播)
  })

  it('客人会话零落盘:行走不写存档;退场后恢复落盘(spec §3.2「客人零落档」)', () => {
    const kv = countingKv()
    const core = new CoreLoop(new Rng(1))
    const director = new WorldDirector({ app: fakeApp(), textures: fakeTextures(), core, storage: kv })
    director.enterGuestSession()
    let t = 0
    for (let i = 0; i < 90; i++) {
      tick(director, core, t, DT, { holding: false, moveX: 1, moveY: 0 })
      t += DT
    }
    expect(core.px).toBeGreaterThan(WORLD_MAPS.village.spawn.x) // 确实走了
    expect(kv.writes).toBe(0) // 会话中零写入
    director.exitGuestSession()
    for (let i = 0; i < 40; i++) {
      tick(director, core, t, DT)
      t += DT
    }
    expect(kv.writes).toBeGreaterThan(0) // 退场后恢复(客人设备自己的档)
  })

  it('过场中进场:先撤销过场再落位(既定换图不再发生)', () => {
    const core = new CoreLoop(new Rng(1))
    const director = new WorldDirector({ app: fakeApp(), textures: fakeTextures(), core, storage: countingKv() })
    core.px = VILLAGE_EAST_IN.x // 触发东出口过场
    core.py = VILLAGE_EAST_IN.y
    tick(director, core, 0, DT)
    expect(director.inputLocked).toBe(true)
    director.enterGuestSession()
    expect(director.inputLocked).toBe(false)
    expect(director.mapId).toBe('village')
    expect(core.px).toBe(WORLD_MAPS.village.spawn.x)
    // 撤销后的帧不再触发换图(落位不被过场覆盖)
    for (let i = 0; i < 60; i++) tick(director, core, i * DT, DT)
    expect(director.mapId).toBe('village')
    expect(core.px).toBe(WORLD_MAPS.village.spawn.x)
  })
})

describe('WorldDirector:跨图不渲染客人(票 #72,spec §2.4 双端同图互渲染)', () => {
  function guestSpriteOnStage(stage: Container): Container {
    let found: Container | undefined
    const walk = (node: Container): void => {
      if (node.label === 'guest-player') found = node
      for (const child of node.children) walk(child)
    }
    walk(stage)
    if (!found) throw new Error('场景树里没有 label=guest-player 的容器')
    return found
  }

  const remoteOn = (mapId: 'village' | 'river'): RemoteGuestRender => ({
    mapId,
    hue: 200,
    bobberOffset: 8,
    view: { px: 300, py: 208, facing: 'down' } as CoreView,
  })

  it('客人与房主同图:传入场景渲染(可见);跨图:裁决为 null(隐藏)', () => {
    const core = new CoreLoop(new Rng(1))
    const app = fakeApp()
    const director = new WorldDirector({ app, textures: fakeTextures(), core, storage: countingKv() })
    // 村舍开机:同图 → 可见
    director.update(0, DT, null, null, false, remoteOn('village'))
    expect(guestSpriteOnStage(app.stage).visible).toBe(true)
    // 客人在河谷(房主仍在村舍):不渲染
    director.update(0.1, DT, null, null, false, remoteOn('river'))
    expect(guestSpriteOnStage(app.stage).visible).toBe(false)
    // 回到同图:恢复渲染
    director.update(0.2, DT, null, null, false, remoteOn('village'))
    expect(guestSpriteOnStage(app.stage).visible).toBe(true)
  })

  it('无客人(缺省):不渲染,既有调用方零改动', () => {
    const core = new CoreLoop(new Rng(1))
    const app = fakeApp()
    const director = new WorldDirector({ app, textures: fakeTextures(), core, storage: countingKv() })
    director.update(0, DT)
    expect(guestSpriteOnStage(app.stage).visible).toBe(false)
  })
})

// —— 垂钓演出接线(票 #74,spec §4.2):本机漂位偏移随会话设置并在换图后保持;
// ownView 透传场景(客人屏自己的组合视图,本地移动 + 镜像竿相)——
describe('WorldDirector:垂钓演出接线(票 #74)', () => {
  it('setBobberOffset 转发当前场景,换图重建场景后仍生效(偏移不随场景重建丢失)', () => {
    const spy = vi.spyOn(WorldScene.prototype, 'setBobberOffset')
    try {
      const core = new CoreLoop(new Rng(1))
      const director = new WorldDirector({ app: fakeApp(), textures: fakeTextures(), core, storage: countingKv() })
      director.setBobberOffset(-8)
      expect(spy).toHaveBeenLastCalledWith(-8)
      spy.mockClear()
      // 走入村舍东出口 → 过场换图重建场景:新场景按登记偏移重放
      core.px = VILLAGE_EAST_IN.x
      core.py = VILLAGE_EAST_IN.y
      core.facing = 'right'
      tick(director, core, 0, DT)
      let t = DT
      for (let i = 0; i < 120 && director.inputLocked; i++) {
        tick(director, core, t, DT)
        t += DT
      }
      expect(director.mapId).toBe('river')
      expect(spy).toHaveBeenCalledWith(-8)
    } finally {
      spy.mockRestore()
    }
  })

  it('update 第 7 参 ownView 透传场景渲染(缺省 = 导演核心本体,单人零改动)', () => {
    const core = new CoreLoop(new Rng(1))
    const app = fakeApp()
    const director = new WorldDirector({ app, textures: fakeTextures(), core, storage: countingKv() })
    const worldRoot = () => (app.stage as unknown as Container).children[0]!
    // 缺省:相机跟随核心本体(出生点 72,72)
    director.update(0, DT)
    const baseX = worldRoot().position.x
    // ownView 在远处:相机跟随 ownView(透传生效)
    const far = { px: 900, py: 300, facing: 'down', phase: 'idle', area: 'pond' } as unknown as CoreView
    director.update(DT, DT, null, null, false, null, far)
    const movedX = worldRoot().position.x
    expect(movedX).not.toBe(baseX)
    // ownView 缺省回落核心本体
    director.update(2 * DT, DT)
    expect(worldRoot().position.x).toBe(baseX)
  })
})
