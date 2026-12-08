import type { BackpackEntry, CollectibleEntry } from '../core/backpack'
import type { OrderDef } from '../core/orderBoard'
import type { FishQuality } from '../core/types'

/**
 * 面板族的经济读数视图(票 #75,沿 #70 CoreView 先例:渲染层只认结构化接口):
 * 单人/房主传核心 store 本体(结构化匹配,零适配);客人会话中传 world 快照
 * 镜像的适配实现(快照即事实,零本地可变世界状态)。消费面 = 各面板逐帧
 * 实际读取的字段集,收窄到「可被 world 快照喂饱」的形。
 */

/** 钱包读数(金币余额 / 鱼饵库存 / 装备槽;写操作全走回调,视图只读) */
export interface WalletView {
  coins(): number
  baitCount(baitId: string): number
  equippedBait(): string | null
}

/** 成长读数(竿可用性 / 当前竿;客人 = 房主成长只读镜像,spec §1.1) */
export interface ProgressionView {
  isRodUnlocked(rodId: string): boolean
  rod(): { id: string; name: string }
}

/** 背包读数(渔获 + 收藏品两分区;房主背包 / 客人会话包 / 储物箱共用) */
export interface BackpackView {
  entries(): BackpackEntry[]
  count(fishId: string, quality: FishQuality): number
  collectibleEntries(): CollectibleEntry[]
  countCollectible(id: string): number
}

/** 公告板读数(当前订单;写操作走交付回调) */
export interface OrderBoardView {
  current(): OrderDef
}

/** 图鉴读数(世界进度共享,spec §1.2) */
export interface CollectionView {
  has(fishId: string): boolean
  progress(): { collected: number; total: number }
}
