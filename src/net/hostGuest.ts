import type { BarParams } from '../config'
import { CoreLoop, type BaitEffect, type InteractionSource, type InteractionTargetView } from '../core/coreLoop'
import type { CoreView } from '../core/coreView'
import { Rng, deriveSeed } from '../core/rng'
import type { FishQuality, MapId, Weather } from '../core/types'
import { nearestInteraction, type InteractionSpotDef } from '../world/interactions'
import { deriveWaterArea, isKnownMapId, WORLD_MAPS } from '../world/maps'
import { waterEdgeSpot } from '../world/waterSpot'
import { worldCollisionSource } from '../world/worldMap'
import { rodSnapshot } from './rodSnapshot'
import type { PosPayload, RodRenderState } from './protocol'

/**
 * 房主侧客人竿(票 #72,spec #69 §2.1「客人的竿 = 房主侧第二个 CoreLoop 实例」):
 * 客人连接进场时装配,断开时摘除(热插拔:房主世界不重启不暂停)。
 *
 * - 每帧 update:先以网络位置覆盖(px/py/facing 公开字段直写,#66 实测
 *   数据点;专用 setter 不必要),再以零移动输入推进核心状态机——移动
 *   权威在客人本地,房主侧只跟随。世界绑定随客人 mapId 在 applyPosition
 *   一次 rebind 绑全(碰撞 + 水域,镜像 director 装配纪律):第二实例缺省
 *   480×270 单屏世界与缺省村舍水域,不重绑会把实图(960×416)内的网络位置
 *   逐帧钳进四分之一角、出鱼池按错池权重 roll(review 修复)。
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

/**
 * 客人钓位查询(组合根装配缝,review 修复):网络位置 → 「范围内最近交互点是
 * 钓位」的门禁读数。decode 只验「mapId 为非空串」,语义键由消费侧裁决——
 * 未知 mapId 直接返回 null(不拿它查 WORLD_MAPS、不抛),沿 isKnownMapId
 * 既有守卫;无位置流(客人未进场)同样 null。
 * 水边即钓点(UX 改进,与组合根本地路径同口径):命名交互点在范围内时按其
 * kind 裁决(钓位带 spotMul,非钓位 = null 不回退);范围外无命名点且近水时
 * 补通用水边钓位(waterEdgeSpot 单源,与本地路径同缝)。
 */
export function guestSpotSource(
  pos: PosPayload | null,
  spotsOf: (mapId: MapId) => readonly InteractionSpotDef[],
): InteractionTargetView | null {
  if (!pos || !isKnownMapId(pos.mapId)) return null
  const target = nearestInteraction(spotsOf(pos.mapId), pos.x, pos.y)
  if (target) return target.kind === 'spot' ? { kind: 'spot', spotMul: target.spotMul } : null
  const edge = waterEdgeSpot(WORLD_MAPS[pos.mapId], pos.mapId, pos.x, pos.y)
  return edge ? { kind: 'spot', spotMul: edge.spotMul } : null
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
  /** 已绑定碰撞世界的场景(随客人 mapId 重绑的比对基准;null = 尚未绑定) */
  private boundMapId: MapId | null = null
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
    // 世界绑定随客人场景收口(review 修复 + 追加水域,一次 rebind 绑全、无
    // 双入口):①碰撞世界——第二实例缺省 480×270 单屏世界(CoreLoop 构造
    // 缺省),而实际地图 960×416,每帧零移动积分的边界钳制会把实图内的网络
    // 位置钳进左上四分之一角(x>475 / y>267 区域房主屏原地卡界,castX/castY
    // 同记在钳制点,双端漂位错);重绑实图后零移动积分对界内点是恒等变换。
    // ②水域——内层 area 驱动出鱼池权重(cast 的 waterAreaOf(areaId).
    // baseWeights),此前恒缺省村舍池,客人在河谷/湖畔钓位按错池 roll;
    // 推导单源 = deriveWaterArea(与 director 入图同缝)。水域逐样本守卫、
    // 变化才切:「仅 idle 接受」语义在核心侧(setWater 垂钓相拒绝并保持原
    // 水域),拒绝后由后续位置流样本补齐(30Hz,无一次性窗口)。未知 mapId
    // (decode 只验非空串,消费侧裁决语义键)保持原绑定,不构造不抛。
    if (!isKnownMapId(pos.mapId)) return
    if (pos.mapId !== this.boundMapId) {
      this.boundMapId = pos.mapId
      this.rod.setWorldCollision(worldCollisionSource(WORLD_MAPS[pos.mapId]))
    }
    const area = deriveWaterArea(pos.mapId, pos.x, pos.y)
    if (area !== this.rod.area) this.rod.setWater(area)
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
