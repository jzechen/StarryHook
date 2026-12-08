import type { CoreView } from '../core/coreView'
import { DEFAULT_AREA } from '../core/waterAreas'
import { TUNE } from '../config'
import type { Facing, LoopPhase, MapId } from '../core/types'
import type { FramePayload, RenderPos } from './protocol'

/**
 * RemoteMirror(票 #73,spec #69 §2.2 frame 下行 + §2.4「表现层与模块落点」
 * + §2.6 数字基线):客人侧的房主快照镜像,**实现 CoreView 同接口**(票 #70)
 * ——WorldScene/worldDirector 只认接口,客人屏渲染房主角色走渲染层同一套代码。
 *
 * - 远端角色 = **双快照线性插值**,缓冲 ~100ms(两帧 @20Hz,#66 实测顺畅基线):
 *   渲染时刻 = 本地时钟 − 100ms,位置在相邻两帧间线性插值;越界钳制不外推
 *   (帧流停了 = 冻结在末帧,3s 判死摘除归票 #77)。
 * - 离散态(朝向/竿相)取插值段**前帧**——与可视位置同源的「渲染时刻世界状态」,
 *   不抢跑;对方区三态状态签消费同一份(两端观感一致)。
 * - 跨图帧是硬切:相邻帧 mapId 不同不跨图插值(村舍坐标不外溢到河谷渲染);
 *   跨图不渲染的裁决在导演层(mapId 比对,票 #72 装配缝)。
 *
 * frame 载荷只携带位置/朝向/竿相(HUD 消费的最小集),CoreView 其余字段
 * (area/power/bobberDist/castX/castY/fish/mg/rodParams)以中性缺省存在——
 * 镜像侧不存在权威值,垂钓演出接入时随票 #74 扩帧。
 */

/** 插值深度(毫秒):两帧 @20Hz,#66 实测基线(spec §2.6) */
export const MIRROR_INTERP_DELAY_MS = 100

/** 缓冲保留窗(毫秒):渲染深度 100ms 之外的陈旧帧回收,长会话有界 */
const MIRROR_BUFFER_WINDOW_MS = 1_000

/** 一帧快照:接收时刻(镜像时钟)+ 下行渲染态 */
interface MirrorSnapshot {
  t: number
  mapId: MapId
  x: number
  y: number
  facing: Facing
  phase: LoopPhase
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
      phase: payload.hostPhase,
    })
    const horizon = this.now() - MIRROR_BUFFER_WINDOW_MS
    let stale = 0
    while (stale < this.buffer.length && this.buffer[stale]!.t < horizon) stale++
    if (stale > 0) this.buffer = this.buffer.slice(stale)
  }

  /**
   * 渲染时刻(时钟 − 100ms)的 CoreView:位置线性插值,离散态取段前帧。
   * 每次读取现算(组合根每帧读一次),零可变世界状态落在渲染层。
   */
  get view(): CoreView {
    const empty: MirrorSnapshot | null = null
    const latest = this.buffer.length > 0 ? this.buffer[this.buffer.length - 1]! : empty
    if (!latest) return this.snapshotView({ t: 0, mapId: 'village', x: 0, y: 0, facing: 'down', phase: 'idle' })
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
        return this.snapshotView({ ...a, x: a.x + (b.x - a.x) * alpha, y: a.y + (b.y - a.y) * alpha })
      }
    }
    return this.snapshotView(latest)
  }

  /** 快照 → CoreView(载荷未携带的字段以中性缺省存在,见模块注释) */
  private snapshotView(s: MirrorSnapshot): CoreView {
    return {
      px: s.x,
      py: s.y,
      facing: s.facing,
      phase: s.phase,
      area: DEFAULT_AREA,
      power: 0,
      bobberDist: 0,
      castX: s.x,
      castY: s.y,
      fish: null,
      mg: null,
      rodParams: TUNE.bar,
    }
  }
}
