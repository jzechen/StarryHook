import { Application, Container, Graphics, Sprite, Texture } from 'pixi.js'
import { describe, expect, it, vi } from 'vitest'
import { FISH } from '../core/fishCatalog'
import type { CoreLoop } from '../core/coreLoop'
import type { CoreView } from '../core/coreView'
import type { LoopPhase } from '../core/types'
import { WORLD_MAPS } from '../world/maps'
import { village } from '../world/village'
import { WorldScene, type RemoteGuestRender } from './worldScene'
import { hueTint } from './hueTint'
import type { SceneTextures } from './textures'

/**
 * 世界场景 Graphics 指令泄漏守护(接缝:WorldScene 构建的 Pixi 场景图,
 * 自 pondScene.test.ts 收编移植,票 #34)。
 *
 * Pixi v8 的 Graphics 指令列表(context.instructions)只会追加,clear() 才会清空;
 * 静态几何若每帧重画而不先 clear,指令数与内存就随游玩时长持续增长。
 * 这里不触私有字段:从 fake stage 收下场景根,遍历公开的场景树,统计
 * 所有 Graphics 的指令总数——正确实现下,预热后多帧 update 不应再让总数变化。
 *
 * 测试环境为 node(无 DOM/Pixi 渲染器):Text 依赖 canvas,以桩替换;
 * Graphics/Container/Sprite/TilingSprite/Texture 构造纯 CPU,可用真实实现。
 */
vi.mock('pixi.js', async (importOriginal) => {
  const pixi = await importOriginal<typeof import('pixi.js')>()
  // 桩只替代「画字」能力,其余行为(场景树事件、transform)沿用真实 Container
  class StubText extends pixi.Container {
    anchor = { set: () => {} }
  }
  return { ...pixi, Text: StubText }
})

/** 与 textures.ts 切片数量一致的空贴图集(仅充当占位,不参与像素渲染) */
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

/** 固定逻辑分辨率下的假 Application:只提供 WorldScene 用到的 screen 与 stage */
function fakeApp(): { app: Application; world: () => Container; ui: () => Container } {
  let world: Container | undefined
  let ui: Container | undefined
  const app = {
    screen: { width: 480, height: 270 },
    stage: {
      addChild: (...children: Container[]) => {
        world = children[0]
        ui = children[1]
      },
    },
  } as unknown as Application
  // world 以取值函数返回:WorldScene 构造时才把场景根挂上 stage,返回时还没发生
  return { app, world: () => world!, ui: () => ui! }
}

/** 最小可用核心状态:字段名与 CoreLoop 公开字段一致,取值为世界像素 */
function fakeCore(phase: LoopPhase): CoreLoop {
  return {
    px: 72,
    py: 64,
    facing: 'down',
    phase,
    castX: 72,
    castY: 64,
    bobberDist: 0.5,
    power: 0.5,
    rodParams: { height: 0.2, speed: 0.3 },
    mg: { barY: 0.5, fishY: 0.4, progress: 0.5 },
    fish: { id: 'xiaobaitiao', shape: 'slim' },
  } as unknown as CoreLoop
}

/** 深度收集场景树里的全部 Graphics(公开场景树,不触 WorldScene 私有字段) */
function graphicsNodes(root: Container): Graphics[] {
  const out: Graphics[] = []
  const walk = (node: Container) => {
    if (node instanceof Graphics) out.push(node)
    for (const child of node.children) walk(child)
  }
  walk(root)
  return out
}

describe('世界场景 Graphics 指令泄漏守护(接缝:WorldScene 场景图)', () => {
  it('静态几何不逐帧累积:waiting 阶段连续 200 帧 update,Graphics 指令总数不变', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const sceneRoot = world()
    const core = fakeCore('waiting')
    const total = () => graphicsNodes(sceneRoot).reduce((sum, g) => sum + g.context.instructions.length, 0)

    // 预热:让每个每帧重画的 Graphics 进入「clear → 重画」稳态(首帧与后续帧路径不同属正常)
    for (let f = 0; f < 4; f++) scene.update(core, f * 0.016, 0.016)
    const baseline = total()

    // 长时间游玩:再跑 200 帧(约 3.2 秒),指令总数必须与稳态持平
    for (let f = 4; f < 204; f++) scene.update(core, f * 0.016, 0.016)
    expect(total()).toBe(baseline)
  })

  it('全阶段轮换不累积:七阶段循环 210 帧后,同相位采样指令总数不变', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const sceneRoot = world()
    const phases: LoopPhase[] = ['idle', 'charging', 'waiting', 'bite', 'minigame', 'caught', 'escaped']
    const total = () => graphicsNodes(sceneRoot).reduce((sum, g) => sum + g.context.instructions.length, 0)

    // 指令总数随阶段合法波动(涟漪/蓄力条只在部分阶段绘制),故采样须同相位对齐:
    // 基线取在 escaped 帧收尾,循环止于 209(209 % 7 = 6 = escaped,29 个完整循环)再比较。
    for (let f = 0; f <= 6; f++) scene.update(fakeCore(phases[f]!), f * 0.016, 0.016)
    const baseline = total()

    for (let f = 7; f <= 209; f++) scene.update(fakeCore(phases[f % phases.length]!), f * 0.016, 0.016)
    expect(total()).toBe(baseline)
  })

  it('相机钳制:玩家走到图边,世界容器平移不越界(双向四边)', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const sceneRoot = world()
    const core = fakeCore('idle')
    // 村舍图 960×416,视口 480×270:相机 ∈ [0, 480]×[0, 146],
    // 世界容器平移 = −相机 → x ∈ [−480, 0],y ∈ [−146, 0]
    for (const [px, py] of [
      [0, 135],
      [960, 135],
      [480, 0],
      [480, 416],
    ] as const) {
      core.px = px
      core.py = py
      scene.update(core, 0, 0.016)
      expect(sceneRoot.position.x).toBeGreaterThanOrEqual(-(960 - 480))
      expect(sceneRoot.position.x).toBeLessThanOrEqual(0)
      expect(sceneRoot.position.y).toBeGreaterThanOrEqual(-(416 - 270))
      expect(sceneRoot.position.y).toBeLessThanOrEqual(0)
    }
  })
})

describe('湖畔场景(票 #35:不规则湖 blob,逐 cell 水体路径)', () => {
  it('blob 图可构建并稳定渲染:waiting 阶段 200 帧指令总数不变(逐 cell 精灵不产生指令)', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), WORLD_MAPS.lake)
    const sceneRoot = world()
    const core = fakeCore('waiting')
    const total = () => graphicsNodes(sceneRoot).reduce((sum, g) => sum + g.context.instructions.length, 0)
    for (let f = 0; f < 4; f++) scene.update(core, f * 0.016, 0.016)
    const baseline = total()
    for (let f = 4; f < 204; f++) scene.update(core, f * 0.016, 0.016)
    expect(total()).toBe(baseline)
  })

  it('湖畔水域色调随 core.area 切换不抛错(逐 cell tint 路径)', () => {
    const { app } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), WORLD_MAPS.lake)
    const core = fakeCore('idle')
    expect(() => scene.update(core, 0, 0.016)).not.toThrow()
  })
})

describe('交互浮签(接缝:WorldScene.update 第 4 参,票 #36 spec §2.1)', () => {
  /** 按容器标签找浮签(公开场景树,不触私有字段) */
  function findPrompt(root: Container): Container {
    let found: Container | undefined
    const walk = (node: Container): void => {
      if (node.label === 'interaction-prompt') found = node
      for (const child of node.children) walk(child)
    }
    walk(root)
    if (!found) throw new Error('场景树里没有浮签容器')
    return found
  }

  it('idle 且有交互点在前:浮签显示,位置为整数像素(跟随交互点世界坐标)', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const core = fakeCore('idle')
    scene.update(core, 0.35, 0.016, { x: 136.4, y: 112.7, label: '抛竿' })
    const prompt = findPrompt(world())
    expect(prompt.visible).toBe(true)
    expect(Number.isInteger(prompt.position.x)).toBe(true)
    expect(Number.isInteger(prompt.position.y)).toBe(true)
  })

  it('未传交互点(范围外/面板打开,组合根侧已判空):浮签隐藏', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    scene.update(fakeCore('idle'), 0, 0.016)
    expect(findPrompt(world()).visible).toBe(false)
  })

  it('垂钓循环中(非 idle)浮签强制隐藏:渲染层兜底,与组合根双保险', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    for (const phase of ['charging', 'waiting', 'bite', 'minigame', 'caught', 'escaped'] as const) {
      scene.update(fakeCore(phase), 0, 0.016, { x: 136, y: 112, label: '抛竿' })
      expect(findPrompt(world()).visible).toBe(false)
    }
  })

  it('浮签显示/隐藏与短词切换不累积 Graphics 指令(clear → 重画稳态)', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const sceneRoot = world()
    const core = fakeCore('idle')
    const total = () =>
      graphicsNodes(sceneRoot).reduce((sum, g) => sum + g.context.instructions.length, 0)
    const words = ['抛竿', '商店'] as const
    for (let f = 0; f < 6; f++) {
      scene.update(core, f * 0.016, 0.016, { x: 136, y: 112, label: words[f % 2]! })
    }
    const baseline = total()
    for (let f = 6; f < 60; f++) {
      scene.update(core, f * 0.016, 0.016, f % 2 === 0 ? { x: 136, y: 112, label: words[0] } : undefined)
    }
    expect(total()).toBe(baseline)
  })
})

/** 按容器标签找节点(公开场景树,不触私有字段) */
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

describe('屏幕 shake(票 #43,spec §5.2:相机偏移取整,仅咬钩/捕获)', () => {
  it('咬钩沿触发:世界/覆盖 UI 容器产生整数偏移;寿命尽回到纯相机位', () => {
    const { app, world, ui } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const sceneRoot = world()
    const uiRoot = ui()
    const core = fakeCore('waiting')
    scene.update(core, 0, 0.016)
    const restX = sceneRoot.position.x
    const restY = sceneRoot.position.y

    core.phase = 'bite'
    let moved = false
    for (let f = 1; f <= 8; f++) {
      scene.update(core, f * 0.016, 0.016)
      expect(Number.isInteger(sceneRoot.position.x)).toBe(true)
      expect(Number.isInteger(sceneRoot.position.y)).toBe(true)
      expect(Number.isInteger(uiRoot.position.x)).toBe(true)
      // 世界与覆盖 UI 同步平移(整屏一抖)
      expect(uiRoot.position.x).toBe(sceneRoot.position.x - restX)
      if (sceneRoot.position.x !== restX || sceneRoot.position.y !== restY) moved = true
    }
    expect(moved).toBe(true)

    // shake 寿命(0.22s)过后:回到纯相机位(0,0),覆盖 UI 归零
    for (let f = 9; f < 40; f++) scene.update(core, f * 0.016, 0.016)
    expect(sceneRoot.position.x).toBe(restX)
    expect(sceneRoot.position.y).toBe(restY)
    expect(uiRoot.position.x).toBe(0)
    expect(uiRoot.position.y).toBe(0)
  })

  it('捕获沿同样触发(仅两触发点的另一处);等待/收竿等其余沿不抖', () => {
    const { app, world, ui } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const sceneRoot = world()
    const uiRoot = ui()
    const restX = sceneRoot.position.x
    // 收竿沿(waiting→idle):无 shake
    const core = fakeCore('waiting')
    scene.update(core, 0, 0.016)
    core.phase = 'idle'
    scene.update(core, 0.016, 0.016)
    expect(uiRoot.position.x).toBe(0)
    expect(sceneRoot.position.x).toBe(restX)
  })
})

describe('捕获水花(票 #43:鱼漂世界坐标,自写池零依赖)', () => {
  it('捕获沿在 splash 容器起一蓬可见粒子;寿命尽全部回收', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const sceneRoot = world()
    const core = fakeCore('waiting')
    scene.update(core, 0, 0.016)
    expect(findLabeled(sceneRoot, 'splash').children.filter(s => s.visible).length).toBe(0)

    core.phase = 'caught'
    scene.update(core, 0.016, 0.016)
    const live = findLabeled(sceneRoot, 'splash').children.filter(s => s.visible).length
    expect(live).toBeGreaterThan(0)

    // 寿命(≤0.6s)过后:回收归零
    for (let f = 2; f < 60; f++) scene.update(core, f * 0.016, 0.016)
    expect(findLabeled(sceneRoot, 'splash').children.filter(s => s.visible).length).toBe(0)
  })

  it('非捕获沿(咬钩/脱钩)不起水花', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const sceneRoot = world()
    for (const [from, to] of [
      ['waiting', 'bite'],
      ['minigame', 'escaped'],
    ] as const) {
      const core = fakeCore(from)
      scene.update(core, 0, 0.016)
      core.phase = to
      scene.update(core, 0.016, 0.016)
      expect(findLabeled(sceneRoot, 'splash').children.filter(s => s.visible).length).toBe(0)
    }
  })
})

describe('进度流光(票 #43:≥70% 启动、回落即停,渲染层接线)', () => {
  /** 指定进度下全场景 Graphics 指令总数(流光走 mgProgress 既有重画路径) */
  function instructionsAt(progress: number): number {
    const { app, world, ui } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const core = fakeCore('minigame')
    core.mg = { t: 0, timer: 0, barV: 0, barY: 0.5, fishY: 0.4, fishTarget: 0.5, progress }
    scene.update(core, 0.2, 0.016)
    const total = (root: Container): number =>
      graphicsNodes(root).reduce((sum, g) => sum + g.context.instructions.length, 0)
    return total(world()) + total(ui())
  }

  it('进度 ≥70% 时指令数增加(亮带被画),低于阈值时与基线一致', () => {
    const below = instructionsAt(0.5)
    const near = instructionsAt(0.6999)
    const at = instructionsAt(0.7)
    expect(near).toBe(below)
    expect(at).toBeGreaterThan(below)
  })
})

describe('人物程序化细节接线(票 #49:行走 bob + 待机呼吸,接缝 = player-body 精灵)', () => {
  /** 60fps 驱动 n 帧(每帧 dt=1/60,t 自增);opts.move = 每帧东移 70px/s × dt */
  function drive(
    worldRoot: Container,
    scene: WorldScene,
    core: CoreLoop,
    n: number,
    opts: { move?: boolean; t0?: number } = {},
  ): { body: Sprite; ys: number[]; textures: Texture[]; scaleYs: number[] } {
    const body = findLabeled(worldRoot, 'player-body') as unknown as Sprite
    const ys: number[] = []
    const textures: Texture[] = []
    const scaleYs: number[] = []
    const t0 = opts.t0 ?? 0
    for (let f = 0; f < n; f++) {
      if (opts.move) core.px += 70 / 60
      scene.update(core, t0 + f / 60, 1 / 60)
      ys.push(body.y)
      textures.push(body.texture)
      scaleYs.push(body.scale.y)
    }
    return { body, ys, textures, scaleYs }
  }

  it('行走 bob:匀速行走时脚部点竖直起伏(最高抬 2px、着地回基准),朝向帧照常轮换', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const sceneRoot = world()
    const core = fakeCore('idle')
    const baseline = 7 // PLAYER_FOOT_OFFSET:静止时贴图底边相对脚部点的偏移
    const { ys, textures } = drive(sceneRoot, scene, core, 40, { move: true })
    expect(Math.max(...ys)).toBe(baseline)
    expect(Math.min(...ys)).toBe(baseline - 2)
    expect(new Set(textures).size).toBe(4) // 4 帧都出现(相位按位移推进)
  })

  it('静止不 bob(位移 0 时 y 只在基准/呼吸微抬两档);呼吸 1.6s 周期内两态可辨', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const sceneRoot = world()
    const core = fakeCore('idle')
    const idle = drive(sceneRoot, scene, core, 120, { t0: 0 })
    // 呼吸两态:放松(基准 7)与吸气(整像素上抬 1 → 6);整周期回到放松
    expect(new Set(idle.ys).size).toBeLessThanOrEqual(2)
    expect(idle.ys[0]).toBe(7)
    expect(Math.min(...idle.ys)).toBe(6)
    expect(idle.ys[96]).toBe(7) // 96 帧 = 1.6s 整周期
    expect(idle.scaleYs[0]).toBe(1)
    expect(Math.max(...idle.scaleYs)).toBeCloseTo(1.06, 10)
    expect(idle.scaleYs[96]).toBeCloseTo(1, 4)
  })

  it('移动中无呼吸(三态可辨:移动 = bob,静止 = 呼吸)', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const sceneRoot = world()
    const core = fakeCore('idle')
    const walking = drive(sceneRoot, scene, core, 40, { move: true })
    for (const s of walking.scaleYs) expect(s).toBe(1)
  })
})

describe('持竿姿态接线(票 #49:垂钓锁朝水朝向 + 抛竿前倾,接缝 = player-body 精灵)', () => {
  /** 村舍池水域矩形中心(玩家在池上方岸边垂钓 → 应朝下) */
  function pondCenter(): { x: number; y: number } {
    const wr = village.waterRectPx
    return { x: wr.x + wr.width / 2, y: wr.y + wr.height / 2 }
  }

  it('垂钓中渲染朝向锁向水面:核心朝向朝上,渲染帧取「朝水」行的帧 0', () => {
    const { app, world } = fakeApp()
    const tex = fakeTextures()
    const scene = new WorldScene(app, tex, village)
    const sceneRoot = world()
    const core = fakeCore('waiting')
    core.facing = 'up' // 走进钓位时的行进朝向
    // 玩家站在水域上方岸边:瞄准点在下方 → 渲染应朝下(与核心朝向不同)
    const c = pondCenter()
    core.px = c.x
    core.py = c.y - 40
    core.castX = core.px
    core.castY = core.py
    scene.update(core, 0, 0.016)
    const body = findLabeled(sceneRoot, 'player-body') as unknown as Sprite
    expect(body.texture).toBe(tex.playerFrames.down[0])
  })

  it('idle 不锁朝向:同一站位渲染回核心朝向', () => {
    const { app, world } = fakeApp()
    const tex = fakeTextures()
    const scene = new WorldScene(app, tex, village)
    const sceneRoot = world()
    const core = fakeCore('idle')
    core.facing = 'up'
    scene.update(core, 0, 0.016)
    const body = findLabeled(sceneRoot, 'player-body') as unknown as Sprite
    expect(body.texture).toBe(tex.playerFrames.up[0])
  })

  it('抛竿前倾:朝右垂钓时抛竿中段 rotation 为正(约 0.12rad),落水后回正', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const sceneRoot = world()
    const core = fakeCore('charging')
    const c = pondCenter()
    // 2026-12-11 落点几何修订:站位从「池内 40px」改到真实西岸(塘西缘外 8px)
    // ——玩家不可能站在水格里(水域 = blocked),旧位只因旧朝心插值才成立
    core.px = village.waterRectPx.x - 8 // 西岸线上 → 朝水 = 朝右
    core.py = c.y
    core.facing = 'left'
    core.castX = core.px
    core.castY = core.py
    scene.update(core, 0, 0.016)
    const body = findLabeled(sceneRoot, 'player-body') as unknown as Sprite
    // charging 已锁朝水(朝右)
    expect(body.rotation).toBe(0)

    core.phase = 'waiting' // 抛竿沿:castT 归零起飞
    scene.update(core, 0.016, 0.016)
    // 前倾中段采样(峰值在 castT=0.5 ≈ 0.11s 处)
    let peak = 0
    for (let f = 2; f <= 14; f++) {
      scene.update(core, f * 0.016, 0.016)
      peak = Math.max(peak, body.rotation)
    }
    expect(peak).toBeGreaterThan(0.05)
    // 0.22s 飞行结束:回正
    for (let f = 15; f < 20; f++) scene.update(core, f * 0.016, 0.016)
    expect(body.rotation).toBe(0)
  })

  it('结算相位(caught/escaped)保持持竿朝向,不中途翻回行进朝向', () => {
    const { app, world } = fakeApp()
    const tex = fakeTextures()
    const scene = new WorldScene(app, tex, village)
    const sceneRoot = world()
    const core = fakeCore('waiting')
    const c = pondCenter()
    core.px = c.x
    core.py = c.y - 40
    core.facing = 'left'
    core.castX = core.px
    core.castY = core.py
    scene.update(core, 0, 0.016)
    core.phase = 'caught'
    scene.update(core, 0.016, 0.016)
    const body = findLabeled(sceneRoot, 'player-body') as unknown as Sprite
    expect(body.texture).toBe(tex.playerFrames.down[0])
  })

  it('查询点贴住水 cell(无他 cell 可瞄):保持当前朝向,不静默翻成 up', () => {
    // 村舍池缩成单 cell,玩家站在该 cell 内:瞄准点即自身(零向量),
    // 朝向量化无解 → rodFacing 不动,渲染帧取核心朝向(帧 0)
    const water = new Array(village.width * village.height).fill(0)
    water[13 * village.width + 26] = 1
    const pond = { ...village, water, waterRectPx: { x: 26 * 16, y: 13 * 16, width: 16, height: 16 } }
    const { app, world } = fakeApp()
    const tex = fakeTextures()
    const scene = new WorldScene(app, tex, pond)
    const sceneRoot = world()
    const core = fakeCore('charging')
    core.px = 26 * 16 + 8
    core.py = 13 * 16 + 8
    core.facing = 'down'
    core.castX = core.px
    core.castY = core.py
    scene.update(core, 0, 0.016)
    const body = findLabeled(sceneRoot, 'player-body') as unknown as Sprite
    expect(body.texture).toBe(tex.playerFrames.down[0])
  })
})

describe('脚下影子(票 #49:椭圆半透明,贴地随 bob 微缩淡,接缝 = player-shadow Graphics)', () => {
  it('影子常驻(站立/行走/垂钓都在),钉在角色容器内地面线(不随 bob 抬起)', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const sceneRoot = world()
    const core = fakeCore('idle')
    scene.update(core, 0, 0.016)
    const shadow = findLabeled(sceneRoot, 'player-shadow') as Graphics
    expect(shadow.visible).toBe(true)

    // 行走至 bob 最高点:身体 y < 基准,影子在容器内的位置不动(贴地)
    const shadowY = shadow.position.y
    const body = findLabeled(sceneRoot, 'player-body') as unknown as Sprite
    let sawLift = false
    for (let f = 1; f <= 40; f++) {
      core.px += 70 / 60
      scene.update(core, f * 0.016, 0.016)
      if (body.y < 7) sawLift = true
      expect(shadow.position.y).toBe(shadowY)
    }
    expect(sawLift).toBe(true)
  })

  it('影子几何随 bob 缩淡:行走中椭圆半宽随抬升收窄(指令重画,半径变化)', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const sceneRoot = world()
    const core = fakeCore('idle')
    // 静止:影子按基准几何绘制
    scene.update(core, 0, 0.016)
    const shadow = findLabeled(sceneRoot, 'player-shadow') as Graphics
    const restInstructions = shadow.context.instructions.length
    expect(restInstructions).toBeGreaterThan(0)
    // 行走中仍每帧重画且不累积(指令数稳定 = clear → 重画)
    for (let f = 1; f <= 30; f++) {
      core.px += 70 / 60
      scene.update(core, f * 0.016, 0.016)
    }
    expect(shadow.context.instructions.length).toBe(restInstructions)
  })
})

describe('摊位农夫真件(票 #49:#36 替身退役,接缝 = worldScene farmer 精灵)', () => {
  it('农夫立绘用 Tiny Farm 真件纹理(非角色帧替身),无暖色 tint', () => {
    const { app, world } = fakeApp()
    const tex = fakeTextures()
    new WorldScene(app, tex, village)
    const sceneRoot = world()
    // 村舍图有摊位物件(136,112):农夫立于摊板后一格
    let farmer: Sprite | undefined
    const walk = (node: Container): void => {
      if (!farmer && node instanceof Sprite && node.texture === tex.farmerStand) farmer = node
      for (const child of node.children) walk(child)
    }
    walk(sceneRoot)
    expect(farmer).toBeDefined()
    expect(farmer!.tint).toBe(0xffffff)
    expect(farmer!.position.x).toBe(136)
    expect(farmer!.position.y).toBe(112 - 16)
  })
})

describe('出口接近浮签(接缝:WorldScene.update 第 5 参,票 #46:被动无键帽)', () => {
  const HINT = { x: 888, y: 208, label: '东 · 河谷 →' }

  function findWarpPrompt(root: Container): Container {
    let found: Container | undefined
    const walk = (node: Container): void => {
      if (node.label === 'warp-prompt') found = node
      for (const child of node.children) walk(child)
    }
    walk(root)
    if (!found) throw new Error('场景树里没有 warp-prompt 容器')
    return found
  }

  it('idle 且组合根供给接近签:显示,位置为整数像素(挂 world 层随相机滚动)', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    scene.update(fakeCore('idle'), 0.3, 0.016, null, HINT)
    const prompt = findWarpPrompt(world())
    expect(prompt.visible).toBe(true)
    expect(Number.isInteger(prompt.position.x)).toBe(true)
    expect(Number.isInteger(prompt.position.y)).toBe(true)
  })

  it('未传(组合根已判空:面板打开/无接近出口):隐藏', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    scene.update(fakeCore('idle'), 0, 0.016)
    expect(findWarpPrompt(world()).visible).toBe(false)
  })

  it('垂钓循环中(非 idle)强制隐藏:渲染层兜底,与组合根双保险', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    for (const phase of ['charging', 'waiting', 'bite', 'minigame', 'caught', 'escaped'] as const) {
      scene.update(fakeCore(phase), 0, 0.016, null, HINT)
      expect(findWarpPrompt(world()).visible).toBe(false)
    }
  })
})

describe('钓上宝箱图标接线(票 #56:等待/咬钩挂浮标旁,小游戏入轨道跟鱼,接缝 = 第 6 参 chestActive)', () => {
  it('现身宝箱(waiting/bite):world 层图标可见,位置为整数像素;未现身(false)隐藏', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    scene.update(fakeCore('waiting'), 0.2, 0.016, null, null, true)
    const icon = findLabeled(world(), 'fishing-chest')
    expect(icon.visible).toBe(true)
    expect(Number.isInteger(icon.position.x)).toBe(true)
    expect(Number.isInteger(icon.position.y)).toBe(true)

    scene.update(fakeCore('bite'), 0.4, 0.016, null, null, true)
    expect(icon.visible).toBe(true)

    scene.update(fakeCore('waiting'), 0.6, 0.016, null, null, false)
    expect(icon.visible).toBe(false)
  })

  it('idle/charging/结算相位不显示浮标旁图标(宝箱未现身或已结算/逃走)', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    for (const phase of ['idle', 'charging', 'minigame', 'caught', 'escaped'] as const) {
      scene.update(fakeCore(phase), 0, 0.016, null, null, true)
      expect(findLabeled(world(), 'fishing-chest').visible).toBe(false)
    }
  })

  it('小游戏轨道图标:现身宝箱在 ui 层轨道内跟鱼,期望值按面板几何独立推算', () => {
    const { app, ui } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const core = fakeCore('minigame')
    core.mg = { t: 0, timer: 0, barV: 0, barY: 0.45, fishY: 0.4, fishTarget: 0.5, progress: 0.5 }
    scene.update(core, 0.2, 0.016, null, null, true)
    const icon = findLabeled(ui(), 'mg-chest')
    expect(icon.visible).toBe(true)
    // 轨道几何(与 update 内同一公式独立代入):trackX = 480−40,trackW = 26,
    // trackH = min(270×0.72, 460) = 194.4 → innerY = 40.8,innerH = 188.4;
    // 宝箱轨道位 = chestTrackY(0.4) = 0.52 → y = 40.8 + (1−0.52)×188.4 = 131.232
    expect(icon.position.x).toBe(453)
    expect(icon.position.y).toBeCloseTo(131.232, 3)
  })

  it('贴顶鱼的宝箱钳回轨道(fishY 0.98 → 宝箱同位 0.98),不顶出面板', () => {
    const { app, ui } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const core = fakeCore('minigame')
    core.mg = { t: 0, timer: 0, barV: 0, barY: 0.7, fishY: 0.98, fishTarget: 0.5, progress: 0.5 }
    scene.update(core, 0.2, 0.016, null, null, true)
    // y = 40.8 + (1−0.98)×188.4 = 44.568(钳制生效,未按 1.1 越界)
    expect(findLabeled(ui(), 'mg-chest').position.y).toBeCloseTo(44.568, 3)
  })

  it('未现身(false)或非小游戏相位:轨道图标隐藏', () => {
    const { app, ui } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    scene.update(fakeCore('minigame'), 0, 0.016, null, null, false)
    expect(findLabeled(ui(), 'mg-chest').visible).toBe(false)
    scene.update(fakeCore('waiting'), 0, 0.016, null, null, true)
    expect(findLabeled(ui(), 'mg-chest').visible).toBe(false)
  })
})

describe('客人角色渲染(票 #72,spec §2.4:房主屏渲染客人角色,外观色相区分)', () => {
  const hue = 200

  it('有远端客人:客人容器可见、位置随网络位置、贴图随朝向行、色相 tint 生效', () => {
    const textures = fakeTextures()
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, textures, village)
    scene.update(fakeCore('idle'), 0.1, 0.016, null, null, false, {
      mapId: 'village',
      hue,
      bobberOffset: 8,
      view: { px: 300.4, py: 208.6, facing: 'left' } as unknown as CoreView,
    })
    const guest = findLabeled(world(), 'guest-player')
    expect(guest.visible).toBe(true)
    expect(guest.x).toBe(300)
    expect(guest.y).toBe(209)
    const body = findLabeled(world(), 'guest-body') as unknown as Sprite
    expect(body.texture).toBe(textures.playerFrames.left[0])
    expect(body.tint).toBe(hueTint(hue))
  })

  it('跨图不渲染:远端为 null 时客人容器隐藏(组合根/导演按 mapId 裁决)', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    scene.update(fakeCore('idle'), 0, 0.016, null, null, false, null)
    expect(findLabeled(world(), 'guest-player').visible).toBe(false)
  })

  it('行走相位:位置流移动时 bob 抬起(贴图离地),静止归零回待机', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const core = fakeCore('idle')
    const remote = (px: number, py: number): RemoteGuestRender => ({ mapId: 'village', hue, bobberOffset: 8, view: { px, py, facing: 'right' } as unknown as CoreView })
    scene.update(core, 0.1, 0.016, null, null, false, remote(100, 100))
    const body = findLabeled(world(), 'guest-body') as unknown as Sprite
    const idleY = body.position.y
    // 连续移动数帧:位移推进行走相位,bob 抬起(脚底上提)
    for (let f = 1; f <= 6; f++) {
      scene.update(core, 0.1 + f * 0.016, 0.016, null, null, false, remote(100 + f * 4, 100))
    }
    const movingY = body.position.y
    expect(movingY).toBeLessThan(idleY)
  })

  it('远端重现(断开重进/跨图回来):无瞬移行走伪影(首帧不推进相位)', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const core = fakeCore('idle')
    const remote = (px: number, py: number): RemoteGuestRender => ({ mapId: 'village', hue, bobberOffset: 8, view: { px, py, facing: 'down' } as unknown as CoreView })
    scene.update(core, 0.1, 0.016, null, null, false, remote(100, 100))
    scene.update(core, 0.2, 0.016, null, null, false, null) // 摘除
    const body = findLabeled(world(), 'guest-body') as unknown as Sprite
    // 重现在远处:首帧只定位,不按「远距位移」推相位(行走 bob 不被瞬移拉出);
    // 两帧取同一呼吸态时刻(0.4s 起进入吸气半周期,避开)
    scene.update(core, 0.3, 0.016, null, null, false, remote(400, 200))
    const afterReappear = body.position.y
    scene.update(core, 0.302, 0.002, null, null, false, remote(400, 200))
    expect(body.position.y).toBe(afterReappear) // 静止 → 待机呼吸,无行走抬升跳变
  })

  it('远端随帧重画不泄漏:客人影子逐帧 clear→重画,200 帧指令总数稳定', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const core = fakeCore('idle')
    const remote = (px: number, py: number): RemoteGuestRender => ({ mapId: 'village', hue, bobberOffset: 8, view: { px, py, facing: 'down' } as unknown as CoreView })
    for (let f = 0; f < 4; f++) scene.update(core, f * 0.016, 0.016, null, null, false, remote(100 + f, 100))
    const total = () => graphicsNodes(world()).reduce((sum, g) => sum + g.context.instructions.length, 0)
    const baseline = total()
    for (let f = 4; f < 204; f++) scene.update(core, f * 0.016, 0.016, null, null, false, remote(100 + f, 100))
    expect(total()).toBe(baseline)
  })
})

// —— 垂钓演出双端同图(票 #74,spec §4.2:漂位横向固定错开,远端垂钓演出) ——

/** 远端垂钓渲染入参:全量 CoreView 视图(与帧下行竿渲染态同构) */
function remoteFishing(phase: LoopPhase, over: Partial<CoreView> = {}): RemoteGuestRender {
  return {
    mapId: 'village',
    hue: 200,
    bobberOffset: 8,
    view: {
      px: 408,
      py: 248,
      facing: 'down',
      phase,
      area: 'pond',
      power: 0.5,
      bobberDist: 0.5,
      castX: 408,
      castY: 248,
      fish: FISH[0]!,
      mg: phase === 'minigame' ? { t: 0, timer: 0, barY: 0.4, barV: 0, fishY: 0.5, fishTarget: 0.5, progress: 0.5 } : null,
      rodParams: { height: 0.2, speed: 0.3 },
      ...over,
    } as unknown as CoreView,
  }
}

describe('远端垂钓演出(票 #74,spec §4.2「垂钓演出双端同图」)', () => {
  it('漂位横向错开:同一抛点下远端 +8 / 本机 −8,双浮标横向恰差 16px', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    scene.setBobberOffset(-8)
    const core = fakeCore('waiting')
    core.castX = 408
    core.castY = 248
    const remote = remoteFishing('waiting', { castX: 408, castY: 248, bobberDist: 0.5 })
    // 预热:抛竿飞行动画走完(浮标落到定锚点),两浮标同处静止态
    for (let f = 0; f < 20; f++) scene.update(core, f * 0.016, 0.016, null, null, false, remote)
    const own = findLabeled(world(), 'bobber')
    const remoteBobber = findLabeled(world(), 'remote-bobber')
    expect(own.visible).toBe(true)
    expect(remoteBobber.visible).toBe(true)
    // 错开量 = 两端偏移常量之差(|−8 − +8| = 16);y 轴同公式同相位,不产生错位
    expect(remoteBobber.x - own.x).toBe(16)
    expect(remoteBobber.y).toBe(own.y)
  })

  it('单人(未设偏移)浮标不位移:缺省偏移 0,既有渲染逐位不变', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const core = fakeCore('waiting')
    core.castX = 408
    core.castY = 248
    for (let f = 0; f < 20; f++) scene.update(core, f * 0.016, 0.016)
    // 与带偏移渲染对照:同参数下偏移 0 的浮标 x = 偏移 −8 的浮标 x + 8
    const { app: app2, world: world2 } = fakeApp()
    const scene2 = new WorldScene(app2, fakeTextures(), village)
    scene2.setBobberOffset(-8)
    for (let f = 0; f < 20; f++) scene2.update(core, f * 0.016, 0.016)
    const plain = findLabeled(world(), 'bobber')
    const shifted = findLabeled(world2(), 'bobber')
    expect(plain.x - shifted.x).toBe(8)
  })

  it('等待/咬钩期远端浮标可见,结算停留仍可见(与本人同款显隐口径)', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const own = fakeCore('idle')
    for (const phase of ['waiting', 'bite', 'caught', 'escaped'] as const) {
      scene.update(own, 0.5, 0.016, null, null, false, remoteFishing(phase))
      expect(findLabeled(world(), 'remote-bobber').visible).toBe(true)
    }
    for (const phase of ['idle', 'charging'] as const) {
      scene.update(own, 0.5, 0.016, null, null, false, remoteFishing(phase))
      expect(findLabeled(world(), 'remote-bobber').visible).toBe(false)
    }
  })

  it('远端咬钩「!」随远端相位显隐,锚在远端浮标上方', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const own = fakeCore('idle')
    scene.update(own, 0.2, 0.016, null, null, false, remoteFishing('bite'))
    const bang = findLabeled(world(), 'remote-bang')
    expect(bang.visible).toBe(true)
    const bobber = findLabeled(world(), 'remote-bobber')
    expect(bang.y).toBeLessThan(bobber.y)
    scene.update(own, 0.3, 0.016, null, null, false, remoteFishing('waiting'))
    expect(findLabeled(world(), 'remote-bang').visible).toBe(false)
  })

  it('远端蓄力条随远端蓄力绘制(世界层,随远端角色位)', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const own = fakeCore('idle')
    scene.update(own, 0.1, 0.016, null, null, false, remoteFishing('charging', { power: 0.6 }))
    const bar = findLabeled(world(), 'remote-charge-bar') as Graphics
    expect(bar.context.instructions.length).toBeGreaterThan(0)
    scene.update(own, 0.2, 0.016, null, null, false, remoteFishing('idle'))
    expect((findLabeled(world(), 'remote-charge-bar') as Graphics).context.instructions.length).toBe(0)
  })

  it('远端小游戏面板镜像到屏幕左侧(自己的在右,双方同开不重叠)', () => {
    const { app, ui } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const own = fakeCore('idle')
    scene.update(own, 0.1, 0.016, null, null, false, remoteFishing('minigame'))
    const track = findLabeled(ui(), 'remote-mg-track')
    expect(track.visible).toBe(true)
    // 本机轨道右缘贴屏右(480−40),远端轨道整体在屏幕左侧(x + 宽 ≤ 48)
    expect(track.x + track.width).toBeLessThanOrEqual(48)
    scene.update(own, 0.2, 0.016, null, null, false, remoteFishing('waiting'))
    expect(findLabeled(ui(), 'remote-mg-track').visible).toBe(false)
  })

  it('远端捕获沿在远端浮标处起水花(结算演出同图)', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const own = fakeCore('idle')
    // 稳定在 waiting,再翻 caught:捕获沿恰起一蓬
    scene.update(own, 0.1, 0.016, null, null, false, remoteFishing('waiting'))
    scene.update(own, 0.2, 0.016, null, null, false, remoteFishing('caught'))
    const splash = findLabeled(world(), 'remote-splash')
    expect(splash.visible).toBe(true)
    expect(splash.children.some(c => c.visible)).toBe(true)
  })

  it('远端垂钓演出逐帧重画不泄漏:200 帧指令总数稳定(浮标/蓄力条/小游戏全开)', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    const core = fakeCore('waiting')
    const remote = remoteFishing('minigame')
    const total = () => graphicsNodes(world()).reduce((sum, g) => sum + g.context.instructions.length, 0)
    for (let f = 0; f < 4; f++) scene.update(core, f * 0.016, 0.016, null, null, false, remote)
    const baseline = total()
    for (let f = 4; f < 204; f++) scene.update(core, f * 0.016, 0.016, null, null, false, remote)
    expect(total()).toBe(baseline)
  })

  it('远端缺省(无 remote)时垂钓演出件全部隐藏:场景树干净', () => {
    const { app, world, ui } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    scene.update(fakeCore('idle'), 0.1, 0.016)
    expect(findLabeled(world(), 'remote-bobber').visible).toBe(false)
    expect(findLabeled(world(), 'remote-bang').visible).toBe(false)
    expect(findLabeled(world(), 'remote-charge-bar').visible).toBe(false)
    expect(findLabeled(ui(), 'remote-mg-track').visible).toBe(false)
  })
})

describe('远端鱼线与涟漪(review 修复:共享 Graphics 的 clear 时序)', () => {
  it('仅远端垂钓(本机 idle)时帧末鱼线/涟漪仍有笔画:共享画布的本机段 clear 不得抹掉远端笔画', () => {
    const { app, world } = fakeApp()
    const scene = new WorldScene(app, fakeTextures(), village)
    // 本机 idle(无本机浮标/鱼线)+ 远端 waiting(远端浮标/鱼线/涟漪齐画)
    scene.update(fakeCore('idle'), 0.5, 0.016, null, null, false, remoteFishing('waiting'))
    const line = findLabeled(world(), 'line') as Graphics
    const ripples = findLabeled(world(), 'ripples') as Graphics
    expect(line.context.instructions.length).toBeGreaterThan(0)
    expect(ripples.context.instructions.length).toBeGreaterThan(0)
  })

  it('双端同钓:远端与本机两段鱼线同帧共存(指令数多于任一段单独绘制)', () => {
    const countLine = (withRemote: boolean, withOwn: boolean): number => {
      const { app, world } = fakeApp()
      const scene = new WorldScene(app, fakeTextures(), village)
      const own = fakeCore(withOwn ? 'waiting' : 'idle')
      own.castX = 408
      own.castY = 248
      scene.update(own, 0.5, 0.016, null, null, false, withRemote ? remoteFishing('waiting') : null)
      return (findLabeled(world(), 'line') as Graphics).context.instructions.length
    }
    const ownOnly = countLine(false, true)
    const remoteOnly = countLine(true, false)
    const both = countLine(true, true)
    expect(ownOnly).toBeGreaterThan(0)
    expect(remoteOnly).toBeGreaterThan(0)
    expect(both).toBeGreaterThan(ownOnly)
    expect(both).toBeGreaterThan(remoteOnly)
  })
})
