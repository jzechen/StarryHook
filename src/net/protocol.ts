import type { BarParams } from '../config'
import type { Facing, FishQuality, LoopPhase, MapId, Weather } from '../core/types'

/**
 * 联机协议(票 #71,spec #69 §2.2「传输与协议」):单条 reliable+ordered
 * 通道上的 JSON 判别联合,信封 = `{v, type, seq, payload}`。
 *
 * - `v` = 协议版本(NET_PROTOCOL_VERSION),不符的消息在 decode 直接丢弃;
 *   游戏版本的 reject 语义在 hello 载荷的 `v` 上(spec §3.5,消费归 #72)。
 * - `seq` = 发送侧单调序号(NetTransport 发送时盖章,编解码只校验形状)。
 * - 消息目录(spec §2.2):上行 guest→host 四型(hello/pos/input/intent),
 *   下行 host→guest 五型(frame/world/event/welcome/reject)。
 *
 * decode 是网络入口的唯一信任边界:任何非法输入(非 JSON / 版本不符 /
 * 目录外 type / 载荷形状不对)一律返回 null 由调用方丢弃,绝不抛错、绝不
 * 带病放行。载荷字段级定稿归 #72(本票先钉 spec 已列字段,编解码 round-trip)。
 */

/** 协议版本:消息信封字段 v 的唯一来源(改协议形态时递增) */
export const NET_PROTOCOL_VERSION = 1

/**
 * 游戏版本(票 #72,spec §2.4/§3.5):hello 载荷 `v` 的校验源——与
 * package.json version 同源(契约测试钉住),版本不符走 reject 'version'
 * 带原因;与协议信封 `v` 是两个版本字段,勿混(NET_PROTOCOL_VERSION 不符
 * 在 decode 直接丢弃,不到达校验门)。
 */
export const GAME_VERSION = '0.2.1'

/** 联机角色(GLOSSARY:房主 Host / 客人 Guest;装配线双分岔的公共键) */
export type NetRole = 'host' | 'guest'

// —— 上行载荷(guest → host)——

/** hello:加入握手第一拍(spec §2.4 加入流程);v = 游戏版本,appearance = 外观 */
export interface HelloPayload {
  v: string
  appearance: { hue: number }
}

/** pos:30Hz 位置流(客人本地权威,spec §2.1;客人 warp 的 mapId 随此上报) */
export interface PosPayload {
  mapId: MapId
  x: number
  y: number
  facing: Facing
}

/** input:30Hz 动作键电平;房主侧按电平自行推导按下/松开边沿(同本地键鼠路径) */
export interface InputPayload {
  holding: boolean
}

/** intent:世界变更意图(卖鱼/购买/交付订单/储物箱转移/开宝箱,带参数);执行器归 #72 */
export interface IntentPayload {
  kind: string
  data: Record<string, unknown>
}

// —— 下行载荷(host → guest)——

/** 渲染态位置快照(帧与位置流共用形状) */
export interface RenderPos {
  mapId: MapId
  x: number
  y: number
  facing: Facing
}

/** 小游戏渲染快照(票 #74):渲染层消费的三字段;物理内部量(t/timer/barV/
 * fishTarget)不过线——客户端预测不做(spec §2.1),快照即演出事实。 */
export interface MgSnapshot {
  barY: number
  fishY: number
  progress: number
}

/**
 * 竿渲染态快照(票 #74,spec §2.2「房主…竿相渲染态 + 客人竿渲染态」):
 * CoreLoop 垂钓演出面的帧载荷形态——鱼漂(蓄力/远近/抛点)、咬钩「!」、
 * 小游戏演出(绿条/鱼/进度)与结算文本(鱼种 × 品质)的共同来源。
 * 房主自己的竿与房主侧客人竿共用同一形状(src/net/rodSnapshot 单向映射)。
 */
export interface RodRenderState {
  phase: LoopPhase
  /** 蓄力 0..1(蓄力条) */
  power: number
  /** 本次抛竿远近 0..1(浮标落点) */
  bobberDist: number
  /** 抛竿瞬间的玩家位置(浮标起飞点) */
  castX: number
  castY: number
  /** 当前咬钩的鱼(非垂钓相位 null;小游戏贴图按 id 换装,接收侧经目录还原) */
  fishId: string | null
  /** 小游戏渲染快照(非小游戏相位 null) */
  mg: MgSnapshot | null
  /** 竿参数(绿条绘制与物理同源;客人竿镜像房主当前装备,spec §1.1) */
  rodParams: BarParams
  /** 本次捕获的渔获品质(结算文本注星标;CoreView 无此成员,帧载荷补齐) */
  caughtQuality: FishQuality
}

/** frame 客人段:竿锚点位置(渲染客人角色)+ 客人竿渲染态(垂钓演出面)。
 * 位置来自房主侧第二 CoreLoop 的网络位置覆盖(竿锚点语义,非和解回显——
 * 客人自己的位置本地权威,消费侧不读)。 */
export interface GuestFrameSegment {
  x: number
  y: number
  facing: Facing
  rod: RodRenderState
}

/** frame:20Hz 渲染帧(房主位置/朝向/竿渲染态 + 客人竿渲染态与客人会话得分;
 * 客人自己的位置不在下行——本地权威,无回显,spec §2.2)。 */
export interface FramePayload {
  host: RenderPos
  hostRod: RodRenderState
  guest: GuestFrameSegment | null
  guestScore: number
}

/** 渔获/收藏品堆叠条目(背包/储物箱/客人会话包共用形状) */
export interface ItemStack {
  id: string
  quality: FishQuality
  count: number
}

/** 当前订单的世界快照形态(与 core/orderBoard.OrderDef 同形,协议侧自持定义) */
export interface OrderSnapshot {
  fishId: string
  minQuality: FishQuality
  count: number
}

/**
 * world 快照(spec §2.2:金币、图鉴、订单、双方背包、储物箱、客人已开宝箱集、
 * 饵库存与装备位、房主等级竿档);变更即发 + hello 时全量。
 * 票 #75 字段级定稿:orders 收窄为订单快照(队列制一单,数组承载);新增
 * `hostRodUnlocked`(竿可用性全集 = 等级解锁 ∪ 已购——客人商店「已拥有」
 * 判定需要全集,等级 + 当前竿名推导不出已购早鸟竿)与 `weather`(spec §1.3
 * 「世界只有一份天气」;#74 移交的客人环境徽章同源裁决)。
 */
export interface WorldSnapshot {
  coins: number
  collection: readonly string[]
  orders: readonly OrderSnapshot[]
  backpack: readonly ItemStack[]
  guestBackpack: readonly ItemStack[]
  storage: readonly ItemStack[]
  guestOpenedChests: readonly string[]
  baitCounts: Readonly<Record<string, number>>
  baitEquipped: string | null
  hostLevel: number
  hostRod: string
  hostRodUnlocked: readonly string[]
  weather: Weather
}

/** welcome:内嵌首个 world(spec §2.4 加入流程) */
export interface WelcomePayload {
  world: WorldSnapshot
}

/** event:一次性演出(toast、outcome 回执、图鉴新登记等);audience self|both */
export interface EventPayload {
  audience: 'self' | 'both'
  kind: string
  data?: unknown
}

/** reject:房主拒绝加入(spec §3.5 文案单源:版本不符/已有客人) */
export interface RejectPayload {
  reason: 'version' | 'room-full'
}

// —— 判别联合(信封 v/seq 两字段九型同形,以 type 窄化) ——

export type NetMessageType =
  | 'hello'
  | 'pos'
  | 'input'
  | 'intent'
  | 'frame'
  | 'world'
  | 'event'
  | 'welcome'
  | 'reject'

export interface HelloMessage {
  v: number
  type: 'hello'
  seq: number
  payload: HelloPayload
}
export interface PosMessage {
  v: number
  type: 'pos'
  seq: number
  payload: PosPayload
}
export interface InputMessage {
  v: number
  type: 'input'
  seq: number
  payload: InputPayload
}
export interface IntentMessage {
  v: number
  type: 'intent'
  seq: number
  payload: IntentPayload
}
export interface FrameMessage {
  v: number
  type: 'frame'
  seq: number
  payload: FramePayload
}
export interface WorldMessage {
  v: number
  type: 'world'
  seq: number
  payload: WorldSnapshot
}
export interface EventMessage {
  v: number
  type: 'event'
  seq: number
  payload: EventPayload
}
export interface WelcomeMessage {
  v: number
  type: 'welcome'
  seq: number
  payload: WelcomePayload
}
export interface RejectMessage {
  v: number
  type: 'reject'
  seq: number
  payload: RejectPayload
}

export type NetMessage =
  | HelloMessage
  | PosMessage
  | InputMessage
  | IntentMessage
  | FrameMessage
  | WorldMessage
  | EventMessage
  | WelcomeMessage
  | RejectMessage

/** 消息工厂:填 v 与缺省 seq(seq 由 NetTransport 发送时盖章) */
export function netMessage<T extends NetMessage['type']>(
  type: T,
  payload: Extract<NetMessage, { type: T }>['payload'],
  seq = 0,
): NetMessage {
  return { v: NET_PROTOCOL_VERSION, type, seq, payload } as NetMessage
}

/** 编码:JSON 文本(≤64KB 约束见 spec #60;帧体量推算 ≤2KB 远小于此) */
export function encodeNetMessage(msg: NetMessage): string {
  return JSON.stringify(msg)
}

/** decode 信任边界:任何非法输入返回 null,调用方直接丢弃 */
export function decodeNetMessage(raw: string): NetMessage | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
  const env = parsed as Record<string, unknown>
  if (env.v !== NET_PROTOCOL_VERSION) return null
  if (typeof env.seq !== 'number' || !Number.isInteger(env.seq) || env.seq < 0) return null
  switch (env.type) {
    case 'hello':
      return isHello(env) ? (env as unknown as HelloMessage) : null
    case 'pos':
      return isPos(env) ? (env as unknown as PosMessage) : null
    case 'input':
      return isInput(env) ? (env as unknown as InputMessage) : null
    case 'intent':
      return isIntent(env) ? (env as unknown as IntentMessage) : null
    case 'frame':
      return isFrame(env) ? (env as unknown as FrameMessage) : null
    case 'world':
      return isWorld(env) ? (env as unknown as WorldMessage) : null
    case 'event':
      return isEvent(env) ? (env as unknown as EventMessage) : null
    case 'welcome':
      return isWelcome(env) ? (env as unknown as WelcomeMessage) : null
    case 'reject':
      return isReject(env) ? (env as unknown as RejectMessage) : null
    default:
      return null
  }
}

// —— 载荷形状校验(结构性最小校验:字段在、类型对;mapId 等语义键由消费侧裁决) ——

const isStr = (x: unknown): x is string => typeof x === 'string'
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const isInt = (x: unknown): x is number => isNum(x) && Number.isInteger(x)
const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)
const isBool = (x: unknown): x is boolean => typeof x === 'boolean'
const isStrArray = (x: unknown): x is string[] => Array.isArray(x) && x.every(isStr)
const FACING_VALUES: readonly string[] = ['down', 'up', 'left', 'right']
const isFacing = (x: unknown): x is Facing => isStr(x) && (FACING_VALUES as readonly string[]).includes(x)
const PHASE_VALUES: readonly string[] = ['idle', 'charging', 'waiting', 'bite', 'minigame', 'caught', 'escaped']
const isPhase = (x: unknown): x is LoopPhase => isStr(x) && (PHASE_VALUES as readonly string[]).includes(x)

function isRenderPos(x: unknown): x is RenderPos {
  return isObj(x) && isStr(x.mapId) && x.mapId !== '' && isNum(x.x) && isNum(x.y) && isFacing(x.facing)
}

function isHello(env: Record<string, unknown>): boolean {
  const p = env.payload
  return isObj(p) && isStr(p.v) && p.v !== '' && isObj(p.appearance) && isNum(p.appearance.hue)
}

function isPos(env: Record<string, unknown>): boolean {
  return isRenderPos(env.payload)
}

function isInput(env: Record<string, unknown>): boolean {
  const p = env.payload
  return isObj(p) && isBool(p.holding)
}

function isIntent(env: Record<string, unknown>): boolean {
  const p = env.payload
  return isObj(p) && isStr(p.kind) && p.kind !== '' && isObj(p.data)
}

function isMgSnapshot(x: unknown): x is MgSnapshot {
  return isObj(x) && isNum(x.barY) && isNum(x.fishY) && isNum(x.progress)
}

function isBarParams(x: unknown): x is BarParams {
  return (
    isObj(x) &&
    isNum(x.height) &&
    isNum(x.vUp) &&
    isNum(x.vDown) &&
    isNum(x.response) &&
    isNum(x.tapBoost) &&
    isNum(x.bounce)
  )
}

const QUALITY_VALUES: readonly string[] = ['normal', 'silver', 'gold']
const isQuality = (x: unknown): x is FishQuality =>
  isStr(x) && (QUALITY_VALUES as readonly string[]).includes(x)

function isRodRenderState(x: unknown): x is RodRenderState {
  return (
    isObj(x) &&
    isPhase(x.phase) &&
    isNum(x.power) &&
    isNum(x.bobberDist) &&
    isNum(x.castX) &&
    isNum(x.castY) &&
    (x.fishId === null || (isStr(x.fishId) && x.fishId !== '')) &&
    (x.mg === null || isMgSnapshot(x.mg)) &&
    isBarParams(x.rodParams) &&
    isQuality(x.caughtQuality)
  )
}

function isGuestSegment(x: unknown): x is GuestFrameSegment {
  return isObj(x) && isNum(x.x) && isNum(x.y) && isFacing(x.facing) && isRodRenderState(x.rod)
}

function isFrame(env: Record<string, unknown>): boolean {
  const p = env.payload
  if (!isObj(p) || !isRenderPos(p.host) || !isRodRenderState(p.hostRod) || !isInt(p.guestScore)) return false
  if (p.guest === null) return true
  return isGuestSegment(p.guest)
}

function isItemStack(x: unknown): x is ItemStack {
  return (
    isObj(x) &&
    isStr(x.id) &&
    x.id !== '' &&
    (x.quality === 'normal' || x.quality === 'silver' || x.quality === 'gold') &&
    isInt(x.count) &&
    x.count >= 0
  )
}

function isItemStackArray(x: unknown): x is ItemStack[] {
  return Array.isArray(x) && x.every(isItemStack)
}

function isOrderSnapshot(x: unknown): x is OrderSnapshot {
  return (
    isObj(x) &&
    isStr(x.fishId) &&
    (x.minQuality === 'normal' || x.minQuality === 'silver' || x.minQuality === 'gold') &&
    isInt(x.count) &&
    x.count >= 0
  )
}

const WEATHER_VALUES: readonly string[] = ['sunny', 'rain']
const isWeather = (x: unknown): x is Weather => isStr(x) && (WEATHER_VALUES as readonly string[]).includes(x)

function isWorld(env: Record<string, unknown>): boolean {
  const p = env.payload
  return (
    isObj(p) &&
    isNum(p.coins) &&
    isStrArray(p.collection) &&
    Array.isArray(p.orders) &&
    p.orders.every(isOrderSnapshot) &&
    isItemStackArray(p.backpack) &&
    isItemStackArray(p.guestBackpack) &&
    isItemStackArray(p.storage) &&
    isStrArray(p.guestOpenedChests) &&
    isObj(p.baitCounts) &&
    Object.values(p.baitCounts).every(isInt) &&
    (p.baitEquipped === null || (isStr(p.baitEquipped) && p.baitEquipped !== '')) &&
    isInt(p.hostLevel) &&
    p.hostLevel >= 0 &&
    isStr(p.hostRod) &&
    p.hostRod !== '' &&
    isStrArray(p.hostRodUnlocked) &&
    isWeather(p.weather)
  )
}

function isWelcome(env: Record<string, unknown>): boolean {
  const p = env.payload
  if (!isObj(p)) return false
  return isWorld({ payload: p.world })
}

function isEvent(env: Record<string, unknown>): boolean {
  const p = env.payload
  return (
    isObj(p) && (p.audience === 'self' || p.audience === 'both') && isStr(p.kind) && p.kind !== ''
  )
}

function isReject(env: Record<string, unknown>): boolean {
  const p = env.payload
  return isObj(p) && (p.reason === 'version' || p.reason === 'room-full')
}
