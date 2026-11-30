import type { BarParams } from '../config'
import type { WorldCollisionSource } from './movement'
import type { Facing, FishDef, LoopPhase, MinigameState, WaterAreaId } from './types'

/**
 * CoreView(票 #70,spec §2.4「表现层与模块落点」):渲染层实际消费的核心状态
 * 结构化视图接口。WorldScene/worldDirector 只认此接口——单人装配线传 CoreLoop
 * 本体(结构化匹配,零适配);联机客人侧 RemoteMirror(快照镜像)实现同接口
 * 即可插入同一套渲染层代码(spec §2.4:双端同图互渲染)。
 *
 * 字段集 = WorldScene/worldDirector 逐帧实际读取的面。刻意**不含**:
 * - 权威写入面(setMode/setWater/update/注入源 setter)——归装配线与意图执行器;
 * - 经济与结算状态(score/best/caughtQuality)——HUD 与捕获沿归组合根。
 *   镜像侧(RemoteMirror)不存在这些成员,视图面因此收窄到「可被快照喂饱」的形。
 *
 * 可写面只有 px/py/facing 三个(spec §2.6 数据点:网络位置覆盖可用公开字段
 * 直写;过场落位「朝向保持行进方向」与跨会话恢复同缝直写,票 #35)——
 * 其余字段只读,渲染层零写入。
 */
export interface CoreView {
  /** 玩家位置(世界像素,脚部点;可写:位置覆盖缝——过场落位/网络位置/存档恢复) */
  px: number
  py: number
  /** 玩家朝向(可写:过场保持行进方向与跨会话恢复直写,票 #35) */
  facing: Facing
  /** 当前循环相位(GLOSSARY「核心循环」五阶段) */
  readonly phase: LoopPhase
  /** 当前水域(渲染层按水域 tint;切换走装配线,不在视图面) */
  readonly area: WaterAreaId
  /** 蓄力 0..1(蓄力条) */
  readonly power: number
  /** 本次抛竿远近 0..1(浮标落点) */
  readonly bobberDist: number
  /** 抛竿瞬间的玩家位置(浮标起飞点,等待中不随移动漂移) */
  readonly castX: number
  readonly castY: number
  /** 当前咬钩的鱼(非垂钓相位 = null;浮标/小游戏贴图按 id 换装) */
  readonly fish: FishDef | null
  /** 钓鱼小游戏状态(非小游戏相位 = null;轨道/绿条/进度渲染消费) */
  readonly mg: MinigameState | null
  /** 当前竿参数(绿条绘制与物理同源,换竿即视觉跟随) */
  readonly rodParams: Readonly<BarParams>
}

/**
 * 世界绑定面(票 #70):开机恢复与换图落位时按图注入碰撞来源与水域的装配缝。
 * 单人 = CoreLoop 本体自带(结构化满足);客人本地移动层同款(客人的 warp
 * 本地权威,spec §2.1)。RemoteMirror(远端镜像)**不实现**此面——镜像只读
 * 帧快照,不绑定世界。WorldDirectorDeps.core 要求 `CoreView & CoreMapBinding`:
 * 换图落位的消费者在导演层,场景层(WorldScene)只认纯视图。
 */
export interface CoreMapBinding {
  /** 注入世界碰撞来源(票 #34 注入缝;随图切换,仅换参数来源不改状态机) */
  setWorldCollision(source: WorldCollisionSource): void
  /** 切换水域:仅 idle 接受;返回是否被接受(核心门禁口径) */
  setWater(area: WaterAreaId): boolean
}
