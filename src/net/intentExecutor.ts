import { BAITS, RODS } from '../config'
import type { BackpackStore } from '../core/backpack'
import { chestDef } from '../core/chests'
import type { ChestOpenedStore } from '../core/chestState'
import { FISH } from '../core/fishCatalog'
import { deliveryPlan, orderReward, type OrderBoardStore } from '../core/orderBoard'
import type { ProgressionStore } from '../core/progression'
import type { FishQuality } from '../core/types'
import type { WalletStore } from '../core/wallet'
import { buyBaitOutcome, grantLoot, sellFishOutcome } from '../ui/economyWiring'
import { transferBetween } from '../ui/storageWiring'
import type { EventPayload } from './protocol'

/**
 * 意图执行器(票 #75,spec #69 §2.3「意图执行」+ §1.2 归属细则):
 * **一切世界变更单点在房主**、按意图到达序执行、outcome 回执。
 *
 * - 房主自己的动作**进程内直调**同一执行器(from = 'host',同步返回 outcome);
 *   客人意图经 `intent` 上行由房主代执行(from = 'guest',outcome 走 `event`
 *   下行回执,行内反馈带一个 RTT,不做乐观反馈,spec §2.3)。
 * - 执行器是**唯一脏标点**:任何成功意图(以及非意图的世界变更沿,如捕获
 *   分流)都经 `markDirty` 通知组合根,`world` 变更即发的发送挂在该回调上。
 *   拒绝分支在任何写入前返回,状态原样、不标脏(冲突时后到者拿
 *   'empty'/'quality' 回执,spec §2.3)。
 * - 归属(spec §1.2):金币 = 共享池(房主钱包即世界钱包);渔获/背包分属
 *   (房主背包持久、客人背包 = 会话态 store);储物箱完全共享;竿购买 =
 *   世界解锁归房主 progression(客人竿镜像由每帧注入跟随);宝箱金币→共享池、
 *   鱼饵→共享库存、收藏品→开箱者自己的包,世界宝箱已开态各记各的(客人那份
 *   是会话集,不消耗房主持久已开态)。
 * - JS 单线程 = 意图到达序天然原子:储物箱并发转移/订单并发交付无需加锁,
 *   后到者在「读数-取货」之间不会被打断(与 economyWiring 同款原子假设)。
 */

/** 卖鱼 outcome(shopPanel.ShopSellOutcome 的执行器单源别名) */
export type IntentSellOutcome = 'ok' | 'empty'
/** 购买 outcome(shopPanel.ShopBuyOutcome 的执行器单源别名) */
export type IntentBuyOutcome = 'ok' | 'insufficient' | 'meaningless'
/** 订单交付 outcome(economyWiring.OrderDeliverOutcome 的执行器单源别名) */
export type IntentDeliverOutcome = 'ok' | 'missing' | 'quality'
/** 储物箱转移 outcome(storageWiring.TransferOutcome 的执行器单源别名) */
export type IntentTransferOutcome = 'ok' | 'empty'
/** 装备/开箱 outcome:目录外或已开(重复)→ meaningless */
export type IntentMeaningfulOutcome = 'ok' | 'meaningless'

/** 开宝箱 outcome(与装备同形,单列以便文案/测试分型) */
export type IntentOpenChestOutcome = IntentMeaningfulOutcome

/** 意图种类 → 该意图的语义结果(执行器是 outcome 单源,面板类型均为别名) */
export interface IntentOutcomeByKind {
  'sell-fish': IntentSellOutcome
  'buy-rod': IntentBuyOutcome
  'buy-bait': IntentBuyOutcome
  'equip-bait': IntentMeaningfulOutcome
  'deliver-order': IntentDeliverOutcome
  'transfer': IntentTransferOutcome
  'open-chest': IntentOpenChestOutcome
}

export type IntentKind = keyof IntentOutcomeByKind
export type IntentOutcome = IntentOutcomeByKind[IntentKind]

/** 一次储物箱转移的物品(与 storageWiring.TransferItem 同形) */
export type IntentTransferItem =
  | { kind: 'fish'; fishId: string; quality: FishQuality }
  | { kind: 'collectible'; id: string }

/** 意图成员(spec §2.2 上行 intent 的类型化形态;参数带齐,执行器不做二次询问) */
export type SellFishIntent = { kind: 'sell-fish'; fishId: string; quality: FishQuality; count: number }
export type BuyRodIntent = { kind: 'buy-rod'; rodId: string }
export type BuyBaitIntent = { kind: 'buy-bait'; baitId: string }
export type EquipBaitIntent = { kind: 'equip-bait'; baitId: string }
export type DeliverOrderIntent = { kind: 'deliver-order' }
export type TransferIntent = { kind: 'transfer'; direction: 'to-storage' | 'to-backpack'; item: IntentTransferItem }
export type OpenChestIntent = { kind: 'open-chest'; chestId: string }

/** 意图判别联合 */
export type NetIntent =
  | SellFishIntent
  | BuyRodIntent
  | BuyBaitIntent
  | EquipBaitIntent
  | DeliverOrderIntent
  | TransferIntent
  | OpenChestIntent

/** intent 载荷(协议 IntentPayload 的进出共用形状) */
export interface IntentWire {
  kind: string
  data: Record<string, unknown>
}

/** 编码:NetIntent → 线上载荷(与 parseIntent 互逆,round-trip 由测试钉住) */
export function encodeIntent(intent: NetIntent): IntentWire {
  switch (intent.kind) {
    case 'sell-fish':
      return { kind: intent.kind, data: { fishId: intent.fishId, quality: intent.quality, count: intent.count } }
    case 'buy-rod':
      return { kind: intent.kind, data: { rodId: intent.rodId } }
    case 'buy-bait':
    case 'equip-bait':
      return { kind: intent.kind, data: { baitId: intent.baitId } }
    case 'deliver-order':
      return { kind: intent.kind, data: {} }
    case 'transfer':
      return { kind: intent.kind, data: { direction: intent.direction, item: intent.item } }
    case 'open-chest':
      return { kind: intent.kind, data: { chestId: intent.chestId } }
  }
}

const QUALITY_VALUES: readonly string[] = ['normal', 'silver', 'gold']
const DIRECTION_VALUES: readonly string[] = ['to-storage', 'to-backpack']

const isStr = (x: unknown): x is string => typeof x === 'string' && x !== ''
const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x)
const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)

function parseTransferItem(x: unknown): IntentTransferItem | null {
  if (!isObj(x)) return null
  if (x.kind === 'fish') {
    return isStr(x.fishId) && QUALITY_VALUES.includes(x.quality as string)
      ? { kind: 'fish', fishId: x.fishId, quality: x.quality as FishQuality }
      : null
  }
  if (x.kind === 'collectible') return isStr(x.id) ? { kind: 'collectible', id: x.id } : null
  return null
}

/**
 * 解析(上行信任边界):decode 已保证 {kind, data} 形状,这里做逐型参数校验
 * ——目录外 kind / 参数缺失或非法一律 null 由调用方丢弃,绝不带病放行。
 * 目录内的**语义**校验(鱼种在目录、宝箱在内容表等)归执行器按 outcome 表达。
 */
export function parseIntent(payload: IntentWire): NetIntent | null {
  if (!isObj(payload)) return null
  const { kind, data } = payload
  if (!isObj(data)) return null
  switch (kind) {
    case 'sell-fish':
      return isStr(data.fishId) &&
        QUALITY_VALUES.includes(data.quality as string) &&
        isInt(data.count) &&
        data.count >= 1
        ? { kind: 'sell-fish', fishId: data.fishId, quality: data.quality as FishQuality, count: data.count }
        : null
    case 'buy-rod':
      return isStr(data.rodId) ? { kind: 'buy-rod', rodId: data.rodId } : null
    case 'buy-bait':
    case 'equip-bait':
      return isStr(data.baitId) ? { kind, baitId: data.baitId } : null
    case 'deliver-order':
      return { kind: 'deliver-order' }
    case 'transfer': {
      if (!DIRECTION_VALUES.includes(data.direction as string)) return null
      const item = parseTransferItem(data.item)
      return item
        ? { kind: 'transfer', direction: data.direction as 'to-storage' | 'to-backpack', item }
        : null
    }
    case 'open-chest':
      return isStr(data.chestId) ? { kind: 'open-chest', chestId: data.chestId } : null
    default:
      return null
  }
}

/** outcome 回执的事件载荷(下行 event data;客人屏据此给行内反馈) */
export interface IntentOutcomeEventData {
  intent: IntentKind
  outcome: IntentOutcome
  fishId?: string
  quality?: FishQuality
  count?: number
  rodId?: string
  baitId?: string
  chestId?: string
  direction?: 'to-storage' | 'to-backpack'
  /** 交付回执附订单上下文(拒绝文案「还差 n 条 / 需要银星以上」的派生源) */
  order?: { fishId: string; minQuality: FishQuality; count: number }
}

export interface IntentExecutorDeps {
  /** 共享池(金币/鱼饵库存/装备槽 = 世界钱包) */
  wallet: WalletStore
  /** 共享一单(轮转仍世界状态) */
  orders: OrderBoardStore
  /** 房主背包(持久档) */
  backpack: BackpackStore
  /** 客人会话包(纯内存,离场即散;spec §2.3「客人背包实体 = 房主侧会话态 store」) */
  guestPack: BackpackStore
  /** 储物箱(完全共享) */
  storageBox: BackpackStore
  /** 房主的世界宝箱已开态(持久;客人那份在 guestOpenedChests 会话集) */
  chests: ChestOpenedStore
  /** 房主成长(购竿 = 世界解锁归此处;客人只读镜像) */
  progression: ProgressionStore
  /** 客人已开宝箱集(会话态;离场即散随 resetGuestSession 清空) */
  guestOpenedChests: Set<string>
  /** world 变更即发(唯一脏标点的出口;组合根接 transport.send) */
  onWorldChanged: () => void
  /** 一次性演出下行(outcome 回执等;组合根接 transport.send) */
  emitEvent: (event: EventPayload) => void
  /** 购竿成功的世界生效(换竿参数注入 + 顶栏成长刷新) */
  onRodPurchased: (rod: (typeof RODS)[number]) => void
}

export class IntentExecutor {
  constructor(private readonly deps: IntentExecutorDeps) {}

  /**
   * 执行一个意图并返回其语义结果。到达序即执行序(调用方在单线程内依序
   * 调用);成功才标脏(world 变更即发),客人意图无论成败都发 outcome 回执。
   * 按意图种类的重载:返回类型随 kind 收窄(面板回调类型逐一对应)。
   */
  execute(intent: SellFishIntent, from: 'host' | 'guest'): IntentSellOutcome
  execute(intent: BuyRodIntent, from: 'host' | 'guest'): IntentBuyOutcome
  execute(intent: BuyBaitIntent, from: 'host' | 'guest'): IntentBuyOutcome
  execute(intent: EquipBaitIntent, from: 'host' | 'guest'): IntentMeaningfulOutcome
  execute(intent: DeliverOrderIntent, from: 'host' | 'guest'): IntentDeliverOutcome
  execute(intent: TransferIntent, from: 'host' | 'guest'): IntentTransferOutcome
  execute(intent: OpenChestIntent, from: 'host' | 'guest'): IntentOpenChestOutcome
  /** 判别联合入口(类型在调用点无法收窄时,如泛型透传;运行时同一条 switch) */
  execute(intent: NetIntent, from: 'host' | 'guest'): IntentOutcome
  execute(intent: NetIntent, from: 'host' | 'guest'): IntentOutcome {
    switch (intent.kind) {
      case 'sell-fish': {
        // 卖鱼入共享池:扣交付者自己的包(客人 = 会话包,spec §1.2「售卖入共享池」)
        const pack = from === 'guest' ? this.deps.guestPack : this.deps.backpack
        const outcome = sellFishOutcome(pack, this.deps.wallet)(intent.fishId, intent.quality, intent.count)
        return this.settle(intent, from, outcome)
      }
      case 'buy-rod': {
        // 购竿 = 世界解锁归房主 progression(客人购竿同样写这里;客人竿由每帧
        // 镜像注入跟随)。预检与 spend 同步块内完成,与 main.ts 既有接线同款
        // 原子假设(spend 的拒绝分支理论不可达,保留兜底:拒绝时状态原样)。
        const rod = RODS.find(r => r.id === intent.rodId)
        if (!rod) return this.settle(intent, from, 'meaningless')
        if (this.deps.wallet.coins() < rod.price) return this.settle(intent, from, 'insufficient')
        const purchased = this.deps.progression.purchaseRod(intent.rodId)
        if (!purchased) return this.settle(intent, from, 'meaningless')
        if (!this.deps.wallet.spend(rod.price).ok) return this.settle(intent, from, 'insufficient')
        this.deps.onRodPurchased(purchased)
        return this.settle(intent, from, 'ok')
      }
      case 'buy-bait': {
        // 购饵 = buyBaitOutcome 既有接线(扣款 + 库存 + 自动装备一体,买到即生效)
        const outcome = buyBaitOutcome(this.deps.wallet)(intent.baitId)
        return this.settle(intent, from, outcome)
      }
      case 'equip-bait': {
        if (!BAITS.some(b => b.id === intent.baitId)) return this.settle(intent, from, 'meaningless')
        this.deps.wallet.equip(intent.baitId)
        return this.settle(intent, from, 'ok')
      }
      case 'deliver-order': {
        // 共享一单,校验 = 两包合计(既有低品质在前的贪心扣包);交付者优先
        // 扣自己的包(票面未细化的裁决:自家的鱼先出,不足再扣对方包)。
        const order = this.deps.orders.current()
        const own = from === 'guest' ? this.deps.guestPack : this.deps.backpack
        const other = from === 'guest' ? this.deps.backpack : this.deps.guestPack
        const combined = (q: FishQuality): number => own.count(order.fishId, q) + other.count(order.fishId, q)
        const plan = deliveryPlan(order, {
          normal: combined('normal'),
          silver: combined('silver'),
          gold: combined('gold'),
        })
        if (!plan.ok) return this.settle(intent, from, plan.reason)
        let taken = 0
        for (const step of plan.takes) {
          const fromOwn = Math.min(step.count, own.count(order.fishId, step.quality))
          if (fromOwn > 0) taken += own.take(order.fishId, step.quality, fromOwn)
          const rest = step.count - fromOwn
          if (rest > 0) taken += other.take(order.fishId, step.quality, rest)
        }
        // 计划读数与取货同同步块(与 sellFishOutcome 同款原子假设),短取不可达;
        // 防御分支保持状态可解释(不刷酬金)
        if (taken !== order.count) return this.settle(intent, from, 'missing')
        const fish = FISH.find(f => f.id === order.fishId)
        if (!fish) return this.settle(intent, from, 'missing')
        this.deps.wallet.earn(orderReward(fish.score, order.count))
        this.deps.orders.complete()
        return this.settle(intent, from, 'ok', { order })
      }
      case 'transfer': {
        // 储物箱完全共享:to-storage = 自己的包 → 储物箱;to-backpack = 储物箱 → 自己的包
        const own = from === 'guest' ? this.deps.guestPack : this.deps.backpack
        const source = intent.direction === 'to-storage' ? own : this.deps.storageBox
        const target = intent.direction === 'to-storage' ? this.deps.storageBox : own
        const outcome = transferBetween(source, target)(intent.item)
        return this.settle(intent, from, outcome)
      }
      case 'open-chest': {
        const def = chestDef(intent.chestId)
        if (!def) return this.settle(intent, from, 'meaningless')
        if (from === 'guest') {
          // 客人开箱:收益按类型入账(金币→共享池、饵→共享库存、收藏品→开箱者
          // 自己的会话包);已开态记入客人会话集,**不消耗房主持久那份**
          // (spec §1.2「世界宝箱已开态各记各的,客人『已开』是会话态」)
          if (this.deps.guestOpenedChests.has(intent.chestId)) return this.settle(intent, from, 'meaningless')
          this.deps.guestOpenedChests.add(intent.chestId)
          grantLoot(def.loot, this.deps.wallet, this.deps.guestPack)
        } else {
          // 房主开箱:一次性判定单点在 ChestOpenedStore(既有语义不变)
          if (!this.deps.chests.open(intent.chestId)) return this.settle(intent, from, 'meaningless')
          grantLoot(def.loot, this.deps.wallet, this.deps.backpack)
        }
        return this.settle(intent, from, 'ok')
      }
    }
  }

  /**
   * 非意图世界变更沿(捕获分流:图鉴登记 + 渔获入包)的标脏缝——执行器是
   * 唯一脏标点,`world` 变更即发只从这里出(含组合根直调本方法)。
   */
  markDirty(): void {
    this.deps.onWorldChanged()
  }

  /** 客人离场:会话包与客人已开宝箱集一并摘除(离场即散,spec §1.3) */
  resetGuestSession(): void {
    this.deps.guestPack.clear()
    this.deps.guestOpenedChests.clear()
  }

  /** 统一收尾:成功标脏;客人意图发 outcome 回执(成败都发,拒绝也是反馈) */
  private settle<O extends IntentOutcome>(
    intent: NetIntent,
    from: 'host' | 'guest',
    outcome: O,
    extra?: { order?: IntentOutcomeEventData['order'] },
  ): O {
    if (outcome === 'ok') this.markDirty()
    if (from === 'guest') {
      this.deps.emitEvent({
        audience: 'self',
        kind: 'intent-outcome',
        data: outcomeData(intent, outcome, extra?.order),
      })
    }
    return outcome
  }
}

/** outcome 回执 data 组装(单源:执行器与消费侧共用同一形状) */
function outcomeData(
  intent: NetIntent,
  outcome: IntentOutcome,
  order?: IntentOutcomeEventData['order'],
): IntentOutcomeEventData {
  const base: IntentOutcomeEventData = { intent: intent.kind, outcome }
  switch (intent.kind) {
    case 'sell-fish':
      return { ...base, fishId: intent.fishId, quality: intent.quality, count: intent.count }
    case 'buy-rod':
      return { ...base, rodId: intent.rodId }
    case 'buy-bait':
    case 'equip-bait':
      return { ...base, baitId: intent.baitId }
    case 'deliver-order':
      return order ? { ...base, order } : base
    case 'transfer':
      return { ...base, direction: intent.direction }
    case 'open-chest':
      return { ...base, chestId: intent.chestId }
  }
}
