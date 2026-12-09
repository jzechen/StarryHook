import { describe, expect, it } from 'vitest'
import { BackpackStore } from '../core/backpack'
import { ChestOpenedStore } from '../core/chestState'
import { COLLECTIBLES } from '../core/collectibles'
import { FISH } from '../core/fishCatalog'
import { ORDERS_KEY, OrderBoardStore } from '../core/orderBoard'
import { ProgressionStore } from '../core/progression'
import { Rng } from '../core/rng'
import { WalletStore } from '../core/wallet'
import { memoryStorage } from '../testing/memoryStorage'
import { buildWorldSnapshot, type WorldSnapshotSources } from './worldSnapshot'

/**
 * world 快照构建(票 #75,spec #69 §2.2「变更即发 + hello 时全量」):
 * 金币、图鉴、订单、双方背包、储物箱、客人已开宝箱集、饵库存与装备位、
 * 房主等级竿档(+ 竿可用性:客人商店「已拥有」判定需要全集,见 #75 回写)
 * ——执行器标脏后即发,hello 时由 welcome 内嵌全量。
 */

const FISH_IDS = FISH.map(f => f.id)
const COLLECTIBLE_IDS = COLLECTIBLES.map(c => c.id)

function setup() {
  const wallet = new WalletStore(memoryStorage())
  const collection = new (class {
    collected: string[] = []
    collectedIds(): readonly string[] {
      return this.collected
    }
  })()
  const ordersStore = memoryStorage()
  ordersStore.set(ORDERS_KEY, JSON.stringify({ current: { fishId: 'xiaobaitiao', minQuality: 'normal', count: 3 } }))
  const orders = new OrderBoardStore(new Rng(1), { storage: ordersStore, key: ORDERS_KEY })
  const backpack = new BackpackStore(FISH_IDS, COLLECTIBLE_IDS, { storage: memoryStorage(), key: 'starryhook:backpack' })
  const guestPack = new BackpackStore(FISH_IDS, COLLECTIBLE_IDS)
  const storageBox = new BackpackStore(FISH_IDS, COLLECTIBLE_IDS, { storage: memoryStorage(), key: 'starryhook:storage' })
  const chests = new ChestOpenedStore(memoryStorage())
  const progression = new ProgressionStore(memoryStorage())
  const guestOpenedChests = new Set<string>()
  const src: WorldSnapshotSources = {
    wallet,
    collectionIds: () => collection.collectedIds(),
    orders,
    backpack,
    guestPack,
    storageBox,
    guestOpenedChests,
    progression,
    weather: 'sunny',
  }
  return { src, wallet, orders, backpack, guestPack, storageBox, chests, progression, guestOpenedChests }
}

describe('world 快照构建(spec §2.2 hello 全量字段)', () => {
  it('字段齐全:金币/图鉴/订单/双方背包/储物箱/客人已开宝箱集/饵库存与装备位/房主等级竿档', () => {
    const s = setup()
    s.wallet.earn(120)
    s.wallet.grantBait('xianger', 5)
    s.wallet.equip('xianger')
    s.backpack.addFish('wenzhongji', 'silver', 2)
    s.guestPack.addFish('xiaobaitiao', 'normal', 1)
    s.storageBox.addCollectible('pearl', 1)
    s.guestOpenedChests.add('village-hedge')
    const snap = buildWorldSnapshot(s.src)
    expect(snap.coins).toBe(120)
    expect(snap.collection).toEqual([])
    expect(snap.orders).toEqual([{ fishId: 'xiaobaitiao', minQuality: 'normal', count: 3 }])
    expect(snap.backpack).toEqual([{ id: 'wenzhongji', quality: 'silver', count: 2 }])
    expect(snap.guestBackpack).toEqual([{ id: 'xiaobaitiao', quality: 'normal', count: 1 }])
    expect(snap.storage).toEqual([{ id: 'pearl', quality: 'normal', count: 1 }])
    expect(snap.guestOpenedChests).toEqual(['village-hedge'])
    expect(snap.baitCounts).toEqual({ xianger: 5, nonger: 0 })
    expect(snap.baitEquipped).toBe('xianger')
    expect(snap.hostLevel).toBe(1)
    expect(snap.hostRod).toBe('竹竿')
  })

  it('竿可用性全集 = 等级解锁 ∪ 已购(客人商店「已拥有」判定的下行来源)', () => {
    const s = setup()
    const snap = buildWorldSnapshot(s.src)
    expect(snap.hostRodUnlocked).toEqual(['zhugan'])
  })

  it('天气入快照(世界只有一份天气,spec §1.3;#74 移交的环境徽章同源裁决)', () => {
    const s = setup()
    expect(buildWorldSnapshot(s.src).weather).toBe('sunny')
  })

  it('空世界 = 全字段缺省(空包 / 无饵 / 首单在板,快照永不缺字段)', () => {
    const s = setup()
    const snap = buildWorldSnapshot(s.src)
    expect(snap.coins).toBe(0)
    expect(snap.backpack).toEqual([])
    expect(snap.guestBackpack).toEqual([])
    expect(snap.storage).toEqual([])
    expect(snap.guestOpenedChests).toEqual([])
    expect(snap.baitEquipped).toBeNull()
    expect(snap.orders.length).toBe(1) // 队列制构造起恒有一单
  })
})
