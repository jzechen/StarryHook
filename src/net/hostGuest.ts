import type { BarParams } from '../config'
import { CoreLoop, type BaitEffect, type InteractionSource } from '../core/coreLoop'
import type { CoreView } from '../core/coreView'
import { Rng, deriveSeed } from '../core/rng'
import type { FishQuality, MapId, Weather } from '../core/types'
import { rodSnapshot } from './rodSnapshot'
import type { PosPayload, RodRenderState } from './protocol'

/**
 * 房主侧客人竿(票 #72,spec #69 §2.1「客人的竿 = 房主侧第二个 CoreLoop 实例」):
 * 客人连接进场时装配,断开时摘除(热插拔:房主世界不重启不暂停)。
 *
 * - 每帧 update:先以网络位置覆盖(px/py/facing 公开字段直写,#66 实测
 *   数据点;专用 setter 不必要),再以零移动输入推进核心状态机——移动
 *   权威在客人本地,房主侧只跟随。
 * - interact 查询绑客人最新位置(注入来源在 idle 按下时刻被查询):
 *   钓位半径 24px vs 30Hz 位置流 ≈2.3px/帧,无误拒。垂钓的 holding 电平
 *   上行与边沿推导归票 #74——本票来源查得到、按不下去(恒无按下边沿)。
 * - RNG:客人竿主 rng = 主种子 + 固定盐派生(独立流,?seed 可复现);
 *   天气显式对齐房主(spec §2.1:世界只有一份天气)。
 */

/** 客人竿种子派生盐(与品质/订单旁路同构,独立流) */
export const GUEST_SEED_SALT = 0x51a4c3d7

/** 客人竿会话 Rng:主种子派生,同主种子 → 同序列(?seed 可复现) */
export function sessionGuestRng(mainSeed: number): Rng {
  return new Rng(deriveSeed(mainSeed, GUEST_SEED_SALT))
}

export interface HostGuestRodDeps {
  /** 房主主种子(客人竿 rng 由此派生) */
  seed: number
  /** 天气对齐房主(spec §2.1) */
  weather: Weather
  /** 客人外观色相(hello 载荷;房主屏渲染客人角色用) */
  hue: number
  /** interact 查询来源(组合根绑定「客人最新位置 → 该图最近交互点」) */
  interactionSource: InteractionSource
}

export class HostGuestRod {
  private readonly rod: CoreLoop
  private latest: PosPayload | null = null
  private readonly guestHue: number

  constructor(deps: HostGuestRodDeps) {
    this.guestHue = deps.hue
    this.rod = new CoreLoop(sessionGuestRng(deps.seed), { weather: deps.weather })
    this.rod.setInteractionSource(deps.interactionSource)
  }

  /** 客人外观色相(进场时定格;frame/HUD 与角色渲染共用) */
  get hue(): number {
    return this.guestHue
  }

  /** 最新位置流所属场景(未进场 null;跨图不渲染判定,spec §2.4) */
  get mapId(): MapId | null {
    return this.latest?.mapId ?? null
  }

  /** 客人会话得分(frame.guestScore 供给;捕获沿由组合根分流,spec §2.3) */
  get score(): number {
    return this.rod.score
  }

  /** 本次捕获的渔获品质(捕获分流落账读数;CoreView 不含经济结算态) */
  get caughtQuality(): FishQuality {
    return this.rod.caughtQuality
  }

  /**
   * 镜像房主当前竿(spec §1.1 成长只读镜像:客人的竿 = 房主当前装备的竿)。
   * 组合根每帧以房主竿参数覆盖注入(与「网络位置覆盖」同款的每帧镜像姿态,
   * 换竿/升级即时跟随,无遗漏调用点)。
   */
  setRodParams(params: BarParams): void {
    this.rod.setRodParams(params)
  }

  /**
   * 共享鱼饵(spec §1.2「房主装备什么,双方抛竿都吃该效果、都从共享库存扣」,
   * 票 #75):客人竿与本竿走同一饵效果来源(世界钱包的装备槽 + 库存),
   * 组合根装配时注入一次(与房主 core 同一闭包)。
   */
  setBaitEffectSource(source: () => BaitEffect | null): void {
    this.rod.setBaitEffectSource(source)
  }

  /** 客人竿渲染态快照(帧下行 guest.rod;与房主自己的竿同一映射,spec §2.2) */
  get renderState(): RodRenderState {
    return rodSnapshot(this.rod)
  }

  /** 网络位置流(30Hz;每帧 update 前覆盖移动) */
  applyPosition(pos: PosPayload): void {
    this.latest = pos
  }

  /**
   * 每帧推进:网络位置覆盖 → 按电平推进核心状态机。holding 电平缺省恒 false
   * (本票无输入上行,竿按不下去);票 #74 的 `input {holding}` 30Hz 上行
   * 接此缝——房主侧按电平自行推导边沿,同本地键鼠路径(spec §2.2)。
   */
  update(dt: number, holding = false): void {
    if (this.latest) {
      this.rod.px = this.latest.x
      this.rod.py = this.latest.y
      this.rod.facing = this.latest.facing
    }
    this.rod.update(dt, { holding, moveX: 0, moveY: 0 })
  }

  /** 客人竿渲染态(结构化视图,票 #70:WorldScene 同缝消费) */
  get view(): CoreView {
    return this.rod
  }
}
