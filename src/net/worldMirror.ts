import { RODS } from '../config'
import type { BackpackEntry, CollectibleEntry } from '../core/backpack'
import { COLLECTIBLES } from '../core/collectibles'
import { FISH } from '../core/fishCatalog'
import { ORDER_TEMPLATES, type OrderDef } from '../core/orderBoard'
import type { FishQuality, Weather } from '../core/types'
import type {
  BackpackView,
  CollectionView,
  OrderBoardView,
  ProgressionView,
  WalletView,
} from '../ui/economyViews'
import type { ItemStack, OrderSnapshot, WorldSnapshot } from './protocol'

/**
 * 客人侧 world 快照镜像(票 #75):latest-wins 离散态——welcome 内嵌首个
 * world,之后 world 变更即发逐拍覆盖;无插值无预测(快照即事实,与 #73
 * frame 的位置插值是两条通道)。零可变世界状态落渲染层(spec §2.3「客人
 * 本地只渲染快照镜像」)。
 *
 * 经济面板族消费的视图适配面(WalletView/BackpackView/OrderBoardView/
 * ProgressionView/CollectionView,见 ui/economyViews)由同一份快照驱动:
 * 视图对象镜像期一次构造、稳定持有,组合根以「会话事实」决定走镜像还是
 * 本地 store(单人路径零改动,缺省逐位一致)。无快照(未 welcome/会话
 * 已散)= 全缺省读数,不抛错。
 */
export class WorldMirror {
  private snap: WorldSnapshot | null = null

  /** 覆盖最新快照(welcome 全量 / world 变更即发,同缝) */
  push(snapshot: WorldSnapshot): void {
    this.snap = snapshot
  }

  /** 会话散场清空(离场即散的镜像侧兑现;之后视图回落全缺省) */
  reset(): void {
    this.snap = null
  }

  /** 最新快照(未收到时 null;组合根以「有无快照」判会话数据可用性) */
  get world(): WorldSnapshot | null {
    return this.snap
  }

  // —— 派生读数(HUD 徽章 / 浮签 / 门禁的直读面)——

  get coins(): number {
    return this.snap?.coins ?? 0
  }

  baitCount(baitId: string): number {
    return this.snap?.baitCounts[baitId] ?? 0
  }

  get baitEquipped(): string | null {
    return this.snap?.baitEquipped ?? null
  }

  /** 世界天气(spec §1.3 世界只有一份;null = 快照未到,回落本地派生) */
  get weather(): Weather | null {
    return this.snap?.weather ?? null
  }

  /** 客人已开宝箱集(会话态;客人视角的宝箱外观按此渲染) */
  hasOpenedChest(chestId: string): boolean {
    return this.snap?.guestOpenedChests.includes(chestId) ?? false
  }

  get orders(): readonly OrderSnapshot[] {
    return this.snap?.orders ?? []
  }

  /** 房主等级/竿名(客人屏成长常驻展示的下行来源) */
  get hostLevel(): number {
    return this.snap?.hostLevel ?? 1
  }

  get hostRod(): string {
    return this.snap?.hostRod ?? ''
  }

  // —— 经济面板视图适配(镜像期一次构造,稳定引用)——

  readonly walletView: WalletView = {
    coins: () => this.coins,
    baitCount: id => this.baitCount(id),
    equippedBait: () => this.baitEquipped,
  }

  /** 客人会话包视图(背包面板左栏 / 商店渔获区块 / 储物箱左栏) */
  readonly guestPackView: BackpackView = {
    entries: () => fishEntriesOf(this.snap?.guestBackpack ?? []),
    count: (fishId, quality) =>
      this.snap?.guestBackpack.find(i => i.id === fishId && i.quality === quality)?.count ?? 0,
    collectibleEntries: () => collectibleEntriesOf(this.snap?.guestBackpack ?? []),
    countCollectible: id => this.snap?.guestBackpack.find(i => i.id === id)?.count ?? 0,
  }

  /** 两包合计视图(订单交付校验口径,spec §1.2「校验 = 两包合计」:持有进度
   * 与可交付判定同源——客人屏的「持有 x/n」必须是合计数,不是客人单包) */
  readonly combinedPackView: BackpackView = {
    entries: () => [...fishEntriesOf(this.snap?.guestBackpack ?? []), ...fishEntriesOf(this.snap?.backpack ?? [])],
    count: (fishId, quality) =>
      (this.snap?.guestBackpack.find(i => i.id === fishId && i.quality === quality)?.count ?? 0) +
      (this.snap?.backpack.find(i => i.id === fishId && i.quality === quality)?.count ?? 0),
    collectibleEntries: () => [
      ...collectibleEntriesOf(this.snap?.guestBackpack ?? []),
      ...collectibleEntriesOf(this.snap?.backpack ?? []),
    ],
    countCollectible: id =>
      (this.snap?.guestBackpack.find(i => i.id === id)?.count ?? 0) +
      (this.snap?.backpack.find(i => i.id === id)?.count ?? 0),
  }

  /** 储物箱视图(完全共享的第二栏) */
  readonly storageView: BackpackView = {
    entries: () => fishEntriesOf(this.snap?.storage ?? []),
    count: (fishId, quality) =>
      this.snap?.storage.find(i => i.id === fishId && i.quality === quality)?.count ?? 0,
    collectibleEntries: () => collectibleEntriesOf(this.snap?.storage ?? []),
    countCollectible: id => this.snap?.storage.find(i => i.id === id)?.count ?? 0,
  }

  /** 公告板视图(当前订单 = 快照首单;面板只在会话中打开,首单缺省不可达) */
  readonly orderView: OrderBoardView = {
    current: (): OrderDef =>
      this.snap?.orders[0] ?? { ...ORDER_TEMPLATES[0]! },
  }

  /** 成长视图(竿可用性全集 + 当前竿;竿名反查 id,目录内恒可查) */
  readonly progressionView: ProgressionView = {
    isRodUnlocked: rodId => this.snap?.hostRodUnlocked.includes(rodId) ?? false,
    rod: () => {
      const rod = RODS.find(r => r.name === this.hostRod) ?? RODS[0]!
      return { id: rod.id, name: rod.name }
    },
  }

  /** 图鉴视图(世界进度共享;总数 = 目录长度,与 CollectionStore 同源) */
  readonly collectionView: CollectionView = {
    has: fishId => this.snap?.collection.includes(fishId) ?? false,
    progress: () => ({ collected: this.snap?.collection.length ?? 0, total: FISH.length }),
  }
}

/** 渔获分区:目录内鱼种的堆叠(收藏品条目不混入) */
function fishEntriesOf(items: readonly ItemStack[]): BackpackEntry[] {
  return items
    .filter(i => FISH.some(f => f.id === i.id))
    .map(i => ({ fishId: i.id, quality: i.quality as FishQuality, count: i.count }))
}

/** 收藏品分区:目录内收藏品的堆叠(渔获条目不混入;收集品无品质维) */
function collectibleEntriesOf(items: readonly ItemStack[]): CollectibleEntry[] {
  return items
    .filter(i => COLLECTIBLES.some(c => c.id === i.id))
    .map(i => ({ id: i.id, count: i.count }))
}
