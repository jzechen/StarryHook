import { BAITS, RODS } from '../config'
import type { BackpackStore } from '../core/backpack'
import type { OrderBoardStore } from '../core/orderBoard'
import type { ProgressionStore } from '../core/progression'
import type { Weather } from '../core/types'
import type { WalletStore } from '../core/wallet'
import type { ItemStack, OrderSnapshot, WorldSnapshot } from './protocol'

// 组合根的 netWorldSnapshot 返回类型注解消费(单源仍在本目录)
export type { WorldSnapshot }

/**
 * world 快照构建(票 #75,spec #69 §2.2「变更即发 + hello 时全量」):
 * 执行器标脏后的 world 消息与 hello 时的 welcome 内嵌都由本函数构建——
 * 字段清单单源(spec §2.2:金币、图鉴、订单、双方背包、储物箱、客人已开
 * 宝箱集、饵库存与装备位、房主等级竿档),纯读数,不改任何状态。
 *
 * - 客人背包 = 房主侧会话态 store 的实时读数(spec §2.3);离场即散后本
 *   函数读到空包,无需任何快照补丁。
 * - 竿可用性全集(hostRodUnlocked)= 等级解锁 ∪ 已购:客人商店的「已拥有」
 *   判定需要全集——等级 + 当前竿名推导不出「级不够先购」的已购早鸟竿
 *   (progression.purchaseRod 允许级不够购买,spec #17 第二解锁路径)。
 * - 天气:世界只有一份(spec §1.3),随快照下行,客人环境徽章同源不再本地
 *   派生(#74 移交裁决,收编理由见共享笔记 #75 回写节)。
 */

export interface WorldSnapshotSources {
  /** 共享池(金币/鱼饵库存/装备槽 = 世界钱包) */
  wallet: WalletStore
  /** 世界进度图鉴(collectedIds) */
  collectionIds: () => readonly string[]
  /** 共享一单(队列制,恒有一单) */
  orders: OrderBoardStore
  /** 房主背包(持久档) */
  backpack: BackpackStore
  /** 客人会话包(纯内存,离场即散) */
  guestPack: BackpackStore
  /** 储物箱(完全共享) */
  storageBox: BackpackStore
  /** 客人已开宝箱集(会话态) */
  guestOpenedChests: ReadonlySet<string>
  /** 房主成长(等级/竿档/竿可用性) */
  progression: ProgressionStore
  /** 世界天气(房主会话常量) */
  weather: Weather
}

/** 背包两分区合并为线上 ItemStack 形态(渔获 + 收藏品,收藏品品质恒 normal) */
function itemsOf(store: BackpackStore): ItemStack[] {
  const items: ItemStack[] = store.entries().map(e => ({ id: e.fishId, quality: e.quality, count: e.count }))
  for (const entry of store.collectibleEntries()) items.push({ id: entry.id, quality: 'normal', count: entry.count })
  return items
}

export function buildWorldSnapshot(src: WorldSnapshotSources): WorldSnapshot {
  const current = src.orders.current()
  const order: OrderSnapshot = { fishId: current.fishId, minQuality: current.minQuality, count: current.count }
  const baitCounts: Record<string, number> = {}
  for (const bait of BAITS) baitCounts[bait.id] = src.wallet.baitCount(bait.id)
  return {
    coins: src.wallet.coins(),
    collection: [...src.collectionIds()],
    orders: [order],
    backpack: itemsOf(src.backpack),
    guestBackpack: itemsOf(src.guestPack),
    storage: itemsOf(src.storageBox),
    guestOpenedChests: [...src.guestOpenedChests],
    baitCounts,
    baitEquipped: src.wallet.equippedBait(),
    hostLevel: src.progression.level(),
    hostRod: src.progression.rod().name,
    hostRodUnlocked: RODS.filter(r => src.progression.isRodUnlocked(r.id)).map(r => r.id),
    weather: src.weather,
  }
}
