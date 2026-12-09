import type { CoreView } from '../core/coreView'
import { TUNE } from '../config'
import { DEFAULT_AREA } from '../core/waterAreas'
import type { Facing, LoopPhase, MapId, MinigameState } from '../core/types'
import { fishById, minigameFromSnapshot } from './rodSnapshot'
import type { FramePayload, MgSnapshot, RenderPos, RodRenderState } from './protocol'

/**
 * RemoteMirror(票 #73,spec #69 §2.2 frame 下行 + §2.4「表现层与模块落点」
 * + §2.6 数字基线):客人侧的房主快照镜像,**实现 CoreView 同接口**(票 #70)
 * ——WorldScene/worldDirector 只认接口,客人屏渲染房主角色走渲染层同一套代码。
 *
 * - 远端角色 = **双快照线性插值**,缓冲 ~100ms(两帧 @20Hz,#66 实测顺畅基线):
 *   渲染时刻 = 本地时钟 − 100ms,位置在相邻两帧间线性插值;越界钳制不外推
 *   (帧流停了 = 冻结在末帧,3s 判死摘除归票 #77)。
 * - 离散态(朝向/竿相/竿演出面)取插值段**前帧**——与可视位置同源的「渲染
 *   时刻世界状态」,不抢跑;对方区三态状态签消费同一份(两端观感一致)。
 *   票 #74 扩:小游戏三个连续量(barY/fishY/progress)随段线性插值——垂钓
 *   演出面在客人屏 60fps 平滑呈现,离散量仍取段前帧。
 * - 跨图帧是硬切:相邻帧 mapId 不同不跨图插值(村舍坐标不外溢到河谷渲染);
 *   跨图不渲染的裁决在导演层(mapId 比对,票 #72 装配缝)。
 *
 * frame 载荷自票 #74 起携带完整竿渲染态(hostRod,src/net/rodSnapshot 形态):
 * 鱼漂/蓄力/小游戏/结算文本的演出面随帧走,视图不再以中性缺省充数;未收到
 * 任何帧时的空视图仍为中性缺省(idle、零位、初始手感)。
 */

/** 插值深度(毫秒):两帧 @20Hz,#66 实测基线(spec §2.6) */
export const MIRROR_INTERP_DELAY_MS = 100

/** 缓冲保留窗(毫秒):渲染深度 100ms 之外的陈旧帧回收,长会话有界 */
const MIRROR_BUFFER_WINDOW_MS = 1_000

/** 一帧快照:接收时刻(镜像时钟)+ 下行渲染态(host 段 + 竿演出面) */
interface MirrorSnapshot {
  t: number
  mapId: MapId
  x: number
  y: number
  facing: Facing
  rod: RodRenderState
}

export class RemoteMirror {
  private buffer: MirrorSnapshot[] = []
  private readonly now: () => number

  constructor(now: () => number = () => performance.now()) {
    this.now = now
  }

  /** 最新帧所属场景(跨图不渲染判定;未收到任何帧 = null) */
  get mapId(): MapId | null {
    return this.buffer.length > 0 ? this.buffer[this.buffer.length - 1]!.mapId : null
  }

  /** 收一帧下行(20Hz):盖章入缓冲,回收渲染深度外的陈旧帧 */
  push(payload: FramePayload): void {
    const host: RenderPos = payload.host
    this.buffer.push({
      t: this.now(),
      mapId: host.mapId,
      x: host.x,
      y: host.y,
      facing: host.facing,
      rod: payload.hostRod,
    })
    const horizon = this.now() - MIRROR_BUFFER_WINDOW_MS
    let stale = 0
    while (stale < this.buffer.length && this.buffer[stale]!.t < horizon) stale++
    if (stale > 0) this.buffer = this.buffer.slice(stale)
  }

  /**
   * 渲染时刻(时钟 − 100ms)的 CoreView:位置线性插值,离散态取段前帧,
   * 小游戏连续量沿段线性插值。每次读取现算(组合根每帧读一次),零可变
   * 世界状态落在渲染层。
   */
  get view(): CoreView {
    const empty: MirrorSnapshot | null = null
    const latest = this.buffer.length > 0 ? this.buffer[this.buffer.length - 1]! : empty
    if (!latest) {
      return this.snapshotView({ t: 0, mapId: 'village', x: 0, y: 0, facing: 'down', rod: neutralRod() })
    }
    const renderTime = this.now() - MIRROR_INTERP_DELAY_MS
    // 钳制:早于首帧 → 首帧;晚于末帧 → 末帧(不外推)
    if (renderTime <= this.buffer[0]!.t) return this.snapshotView(this.buffer[0]!)
    if (renderTime >= latest.t) return this.snapshotView(latest)
    // 线性插值段定位(缓冲 ≤ 窗口内 20 帧左右,线性扫描足矣)
    for (let i = this.buffer.length - 1; i > 0; i--) {
      const b = this.buffer[i]!
      const a = this.buffer[i - 1]!
      if (a.t <= renderTime && renderTime < b.t) {
        // 跨图硬切:不跨图插值,渲染跳到新帧
        if (a.mapId !== b.mapId) return this.snapshotView(b)
        const alpha = (renderTime - a.t) / (b.t - a.t)
        const lerped = lerpMg(a.rod.mg, b.rod.mg, alpha)
        return this.snapshotView(
          { ...a, x: a.x + (b.x - a.x) * alpha, y: a.y + (b.y - a.y) * alpha },
          { mg: lerped ? minigameFromSnapshot(lerped) : null },
        )
      }
    }
    return this.snapshotView(latest)
  }

  /** 快照 → CoreView(离散演出面取快照整份;mg 覆写用于段内连续量插值) */
  private snapshotView(s: MirrorSnapshot, mg?: { mg: MinigameState | null }): CoreView {
    const rod = s.rod
    return {
      px: s.x,
      py: s.y,
      facing: s.facing,
      phase: rod.phase,
      area: DEFAULT_AREA,
      power: rod.power,
      bobberDist: rod.bobberDist,
      castX: rod.castX,
      castY: rod.castY,
      fish: rod.fishId ? fishById(rod.fishId) : null,
      mg: mg ? mg.mg : rod.mg ? minigameFromSnapshot(rod.mg) : null,
      rodParams: rod.rodParams,
    }
  }
}

/** 段内小游戏连续量插值:两侧都有快照才线性,否则取段前帧整份(离散口径) */
function lerpMg(a: MgSnapshot | null, b: MgSnapshot | null, alpha: number): MgSnapshot | null {
  if (!a || !b) return a
  return {
    barY: a.barY + (b.barY - a.barY) * alpha,
    fishY: a.fishY + (b.fishY - a.fishY) * alpha,
    progress: a.progress + (b.progress - a.progress) * alpha,
  }
}

/** 空视图的中性竿态(未收到任何帧:idle、零演出、初始手感) */
function neutralRod(): RodRenderState {
  return {
    phase: 'idle' satisfies LoopPhase,
    power: 0,
    bobberDist: 0,
    castX: 0,
    castY: 0,
    fishId: null,
    mg: null,
    rodParams: TUNE.bar,
    caughtQuality: 'normal',
  }
}
