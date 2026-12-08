import { describe, expect, it, vi } from 'vitest'
import { BackpackStore } from '../core/backpack'
import { CHESTS, chestDef } from '../core/chests'
import { ChestOpenedStore } from '../core/chestState'
import { COLLECTIBLES } from '../core/collectibles'
import { FISH } from '../core/fishCatalog'
import { orderReward, OrderBoardStore, sessionOrderRng } from '../core/orderBoard'
import { ProgressionStore } from '../core/progression'
import { RODS } from '../config'
import { sellPriceFor } from '../core/quality'
import { WalletStore } from '../core/wallet'
import { memoryStorage } from '../testing/memoryStorage'
import { encodeIntent, IntentExecutor, parseIntent, type NetIntent } from './intentExecutor'

/**
 * 意图执行器(票 #75,spec #69 §2.3「意图执行」+ §1.2 归属细则):
 * 一切世界变更单点在房主——房主自己的动作进程内直调同一执行器,客人意图走
 * 网络上行由房主代执行;按意图到达序执行(JS 单线程 = 天然原子,并发冲突
 * 后到者拿 'empty'/'quality' 回执)。执行器是唯一脏标点:成功意图才标脏,
 * world 变更即发挂 onWorldChanged;客人意图的 outcome 回执走 emitEvent。
 */

const FISH_IDS = FISH.map(f => f.id)
const COLLECTIBLE_IDS = COLLECTIBLES.map(c => c.id)

/** 按当前订单播种两包(测试不依赖订单抽签结果) */
function seedForOrder(
  backpack: BackpackStore,
  guestPack: BackpackStore,
  order: { fishId: string; count: number },
  hostCounts: number,
  guestCounts: number,
): void {
  if (hostCounts > 0) backpack.addFish(order.fishId, 'normal', hostCounts)
  if (guestCounts > 0) guestPack.addFish(order.fishId, 'normal', guestCounts)
}

/** 预置一单指定订单(kv 快照注入,测试不依赖轮转抽签) */
function fixedOrder(order: { fishId: string; minQuality: 'normal' | 'silver' | 'gold'; count: number }): OrderBoardStore {
  const store = memoryStorage()
  store.set('starryhook:orders-fixed', JSON.stringify({ current: order }))
  return new OrderBoardStore(sessionOrderRng(1), { storage: store, key: 'starryhook:orders-fixed' })
}

const NORMAL_ORDER = { fishId: 'xiaobaitiao', minQuality: 'normal' as const, count: 3 }

function setup(board: OrderBoardStore = fixedOrder(NORMAL_ORDER)) {
  const wallet = new WalletStore(memoryStorage())
  const backpack = new BackpackStore(FISH_IDS, COLLECTIBLE_IDS, {
    storage: memoryStorage(),
    key: 'starryhook:backpack',
  })
  const guestPack = new BackpackStore(FISH_IDS, COLLECTIBLE_IDS)
  const storageBox = new BackpackStore(FISH_IDS, COLLECTIBLE_IDS, {
    storage: memoryStorage(),
    key: 'starryhook:storage',
  })
  const orders = board
  const chests = new ChestOpenedStore(memoryStorage())
  const progression = new ProgressionStore(memoryStorage())
  const guestOpenedChests = new Set<string>()
  const onWorldChanged = vi.fn()
  const emitEvent = vi.fn()
  const onRodPurchased = vi.fn()
  const executor = new IntentExecutor({
    wallet,
    backpack,
    guestPack,
    storageBox,
    orders,
    chests,
    progression,
    guestOpenedChests,
    onWorldChanged,
    emitEvent,
    onRodPurchased,
  })
  return {
    executor,
    wallet,
    backpack,
    guestPack,
    storageBox,
    orders,
    chests,
    progression,
    guestOpenedChests,
    onWorldChanged,
    emitEvent,
    onRodPurchased,
  }
}

describe('意图执行器:卖鱼(归属 #62 §1.2 金币 = 共享池,房主钱包即世界钱包)', () => {
  it('房主卖鱼:扣房主背包,金币入共享池', () => {
    const s = setup()
    s.backpack.addFish('xiaobaitiao', 'normal', 3)
    const unit = sellPriceFor(10, 'normal')
    expect(s.executor.execute({ kind: 'sell-fish', fishId: 'xiaobaitiao', quality: 'normal', count: 2 }, 'host')).toBe('ok')
    expect(s.wallet.coins()).toBe(unit * 2)
    expect(s.backpack.count('xiaobaitiao', 'normal')).toBe(1)
    expect(s.onWorldChanged).toHaveBeenCalledTimes(1)
  })

  it('客人卖鱼:扣客人会话包,金币同入共享池(双端金币同涨的权威侧)', () => {
    const s = setup()
    s.guestPack.addFish('xiaobaitiao', 'silver', 2)
    const unit = sellPriceFor(10, 'silver')
    expect(s.executor.execute({ kind: 'sell-fish', fishId: 'xiaobaitiao', quality: 'silver', count: 2 }, 'guest')).toBe('ok')
    expect(s.wallet.coins()).toBe(unit * 2)
    expect(s.guestPack.count('xiaobaitiao', 'silver')).toBe(0)
    expect(s.backpack.count('xiaobaitiao', 'silver')).toBe(0) // 房主背包不受客人售卖影响
  })

  it('空堆叠卖出 → empty:状态原样、不标脏(spec §2.3 后到者拿 empty 回执)', () => {
    const s = setup()
    expect(s.executor.execute({ kind: 'sell-fish', fishId: 'xiaobaitiao', quality: 'normal', count: 1 }, 'host')).toBe('empty')
    expect(s.wallet.coins()).toBe(0)
    expect(s.onWorldChanged).not.toHaveBeenCalled()
  })

  it('目录外鱼种 → empty', () => {
    const s = setup()
    expect(s.executor.execute({ kind: 'sell-fish', fishId: 'no-such-fish', quality: 'normal', count: 1 }, 'host')).toBe('empty')
  })

  it('客人意图失败同样发 outcome 回执(行内反馈带一个 RTT,不做乐观)', () => {
    const s = setup()
    s.executor.execute({ kind: 'sell-fish', fishId: 'xiaobaitiao', quality: 'normal', count: 1 }, 'guest')
    expect(s.emitEvent).toHaveBeenCalledTimes(1)
    expect(s.emitEvent.mock.calls[0]![0]).toMatchObject({ audience: 'self', kind: 'intent-outcome' })
  })

  it('房主进程内直调不发 outcome 事件(同步返回值即回执)', () => {
    const s = setup()
    s.backpack.addFish('xiaobaitiao', 'normal', 1)
    s.executor.execute({ kind: 'sell-fish', fishId: 'xiaobaitiao', quality: 'normal', count: 1 }, 'host')
    expect(s.emitEvent).not.toHaveBeenCalled()
  })
})

describe('意图执行器:购买(竿解锁归房主 progression,金币花共享池)', () => {
  it('购竿成功:扣共享币、竿解锁写入房主 progression、换竿生效回调恰好一次', () => {
    const s = setup()
    s.wallet.earn(RODS[1]!.price)
    expect(s.executor.execute({ kind: 'buy-rod', rodId: RODS[1]!.id }, 'host')).toBe('ok')
    expect(s.wallet.coins()).toBe(0)
    expect(s.progression.isRodUnlocked(RODS[1]!.id)).toBe(true)
    expect(s.onRodPurchased).toHaveBeenCalledWith(RODS[1]!)
    expect(s.onWorldChanged).toHaveBeenCalledTimes(1)
  })

  it('余额不足 → insufficient:不扣款、不解锁、不标脏', () => {
    const s = setup()
    s.wallet.earn(RODS[1]!.price - 1)
    expect(s.executor.execute({ kind: 'buy-rod', rodId: RODS[1]!.id }, 'host')).toBe('insufficient')
    expect(s.wallet.coins()).toBe(RODS[1]!.price - 1)
    expect(s.progression.isRodUnlocked(RODS[1]!.id)).toBe(false)
    expect(s.onWorldChanged).not.toHaveBeenCalled()
  })

  it('目录外竿 / 初始竿 → meaningless(购买无意义)', () => {
    const s = setup()
    s.wallet.earn(1000)
    expect(s.executor.execute({ kind: 'buy-rod', rodId: 'no-such-rod' }, 'host')).toBe('meaningless')
    expect(s.executor.execute({ kind: 'buy-rod', rodId: RODS[0]!.id }, 'host')).toBe('meaningless')
  })

  it('客人购竿:同走房主 progression(世界解锁),客人竿镜像由每帧注入跟随', () => {
    const s = setup()
    s.wallet.earn(RODS[1]!.price)
    expect(s.executor.execute({ kind: 'buy-rod', rodId: RODS[1]!.id }, 'guest')).toBe('ok')
    expect(s.progression.isRodUnlocked(RODS[1]!.id)).toBe(true)
  })

  it('购饵成功:库存 + 单次竿数并自动装备(买到即生效)', () => {
    const s = setup()
    s.wallet.earn(30)
    expect(s.executor.execute({ kind: 'buy-bait', baitId: 'xianger' }, 'host')).toBe('ok')
    expect(s.wallet.baitCount('xianger')).toBe(10)
    expect(s.wallet.equippedBait()).toBe('xianger')
  })

  it('购饵余额不足 → insufficient', () => {
    const s = setup()
    s.wallet.earn(29)
    expect(s.executor.execute({ kind: 'buy-bait', baitId: 'nonger' }, 'host')).toBe('insufficient')
    expect(s.wallet.baitCount('nonger')).toBe(0)
  })

  it('装备饵:目录内 → ok 且装备槽更新;目录外 → meaningless 状态原样', () => {
    const s = setup()
    expect(s.executor.execute({ kind: 'equip-bait', baitId: 'nonger' }, 'host')).toBe('ok')
    expect(s.wallet.equippedBait()).toBe('nonger')
    expect(s.executor.execute({ kind: 'equip-bait', baitId: 'no-such-bait' }, 'host')).toBe('meaningless')
    expect(s.wallet.equippedBait()).toBe('nonger')
  })
})

describe('意图执行器:交付订单(共享一单,校验 = 两包合计,低品质在前贪心扣包)', () => {
  it('两包合计可交付:房主交付,两包按交付者优先扣减,酬金入共享池,订单轮转', () => {
    const s = setup()
    const order = s.orders.current()
    seedForOrder(s.backpack, s.guestPack, order, 2, 1)
    const reward = orderReward(FISH.find(f => f.id === order.fishId)!.score, order.count)
    expect(s.executor.execute({ kind: 'deliver-order' }, 'host')).toBe('ok')
    expect(s.backpack.count(order.fishId, 'normal')).toBe(0)
    expect(s.guestPack.count(order.fishId, 'normal')).toBe(0)
    expect(s.wallet.coins()).toBe(reward)
    expect(s.orders.current()).not.toEqual(order) // 轮转仍世界状态(kv 持久化照旧)
    expect(s.onWorldChanged).toHaveBeenCalledTimes(1)
  })

  it('客人交付:客人包先扣(交付者优先),不足部分扣房主包', () => {
    const s = setup()
    const order = s.orders.current()
    seedForOrder(s.backpack, s.guestPack, order, 1, 2)
    expect(s.executor.execute({ kind: 'deliver-order' }, 'guest')).toBe('ok')
    expect(s.guestPack.count(order.fishId, 'normal')).toBe(0)
    expect(s.backpack.count(order.fishId, 'normal')).toBe(0)
  })

  it('品质达标堆低品质在前:金堆留给玩家,普通堆先出', () => {
    const s = setup()
    const order = s.orders.current()
    s.backpack.addFish(order.fishId, 'gold', order.count)
    s.backpack.addFish(order.fishId, 'normal', order.count)
    expect(s.executor.execute({ kind: 'deliver-order' }, 'host')).toBe('ok')
    expect(s.backpack.count(order.fishId, 'normal')).toBe(0)
    expect(s.backpack.count(order.fishId, 'gold')).toBe(order.count) // 贵堆不动
  })

  it('总数不足 → missing:两包原样、不标脏', () => {
    const s = setup()
    const order = s.orders.current()
    s.backpack.addFish(order.fishId, 'normal', order.count - 1)
    expect(s.executor.execute({ kind: 'deliver-order' }, 'host')).toBe('missing')
    expect(s.backpack.count(order.fishId, 'normal')).toBe(order.count - 1)
    expect(s.wallet.coins()).toBe(0)
    expect(s.onWorldChanged).not.toHaveBeenCalled()
  })

  it('品质不足(总数够、达标堆不够)→ quality:普通堆再多也不补', () => {
    const s = setup(fixedOrder({ fishId: 'xiaobaitiao', minQuality: 'silver', count: 2 }))
    s.backpack.addFish('xiaobaitiao', 'normal', 5)
    expect(s.executor.execute({ kind: 'deliver-order' }, 'host')).toBe('quality')
    expect(s.backpack.count('xiaobaitiao', 'normal')).toBe(5)
    expect(s.wallet.coins()).toBe(0)
    expect(s.onWorldChanged).not.toHaveBeenCalled()
  })

  it('跨堆凑满:达标堆低品质在前,银星 + 金星两段一起扣(客人包空 = 单包行为不变)', () => {
    const s = setup(fixedOrder({ fishId: 'shandiansuo', minQuality: 'silver', count: 4 }))
    s.backpack.addFish('shandiansuo', 'normal', 9)
    s.backpack.addFish('shandiansuo', 'silver', 1)
    s.backpack.addFish('shandiansuo', 'gold', 3)
    expect(s.executor.execute({ kind: 'deliver-order' }, 'host')).toBe('ok')
    expect(s.backpack.count('shandiansuo', 'normal')).toBe(9) // 普通堆不参与(门槛银星)
    expect(s.backpack.count('shandiansuo', 'silver')).toBe(0) // 银星 1 条先出
    expect(s.backpack.count('shandiansuo', 'gold')).toBe(0) // 金星 3 条补满
    expect(s.wallet.coins()).toBe(300) // 50 分 × 4 条 × 1.5(酬金与品质无关)
  })

  it('连续交付:一单交完再交下一单(队列轮转,酬金逐单入共享池)', () => {
    const s = setup(fixedOrder({ fishId: 'xiaobaitiao', minQuality: 'normal', count: 2 }))
    // 全鱼种 × 三品质满仓:池表轮转到哪单都可直接交付(本测只验链路)
    for (const fish of FISH) {
      for (const quality of ['normal', 'silver', 'gold'] as const) s.backpack.addFish(fish.id, quality, 9)
    }
    expect(s.executor.execute({ kind: 'deliver-order' }, 'host')).toBe('ok')
    expect(s.wallet.coins()).toBe(30) // 首单 = 10 分 × 2 条 × 1.5(快照钉死)
    const second = s.orders.current()
    const fish = FISH.find(f => f.id === second.fishId)!
    expect(s.executor.execute({ kind: 'deliver-order' }, 'host')).toBe('ok')
    expect(s.wallet.coins()).toBe(30 + orderReward(fish.score, second.count))
  })
})

describe('意图执行器:储物箱转移(完全共享,双向往返)', () => {
  it('房主存入:背包 → 储物箱', () => {
    const s = setup()
    s.backpack.addFish('wenzhongji', 'normal', 2)
    expect(s.executor.execute({ kind: 'transfer', direction: 'to-storage', item: { kind: 'fish', fishId: 'wenzhongji', quality: 'normal' } }, 'host')).toBe('ok')
    expect(s.backpack.count('wenzhongji', 'normal')).toBe(0)
    expect(s.storageBox.count('wenzhongji', 'normal')).toBe(2)
  })

  it('客人存入:客人会话包 → 储物箱(寄存 = 唯一保值路径,离场即散的豁免口)', () => {
    const s = setup()
    s.guestPack.addFish('wenzhongji', 'silver', 1)
    expect(s.executor.execute({ kind: 'transfer', direction: 'to-storage', item: { kind: 'fish', fishId: 'wenzhongji', quality: 'silver' } }, 'guest')).toBe('ok')
    expect(s.guestPack.count('wenzhongji', 'silver')).toBe(0)
    expect(s.storageBox.count('wenzhongji', 'silver')).toBe(1)
  })

  it('客人取回:储物箱 → 客人会话包', () => {
    const s = setup()
    s.storageBox.addFish('wenzhongji', 'normal', 3)
    expect(s.executor.execute({ kind: 'transfer', direction: 'to-backpack', item: { kind: 'fish', fishId: 'wenzhongji', quality: 'normal' } }, 'guest')).toBe('ok')
    expect(s.storageBox.count('wenzhongji', 'normal')).toBe(0)
    expect(s.guestPack.count('wenzhongji', 'normal')).toBe(3)
  })

  it('并发后到:堆叠已被取空 → empty,状态原样(单线程到达序天然原子)', () => {
    const s = setup()
    s.backpack.addFish('wenzhongji', 'normal', 2)
    expect(s.executor.execute({ kind: 'transfer', direction: 'to-storage', item: { kind: 'fish', fishId: 'wenzhongji', quality: 'normal' } }, 'host')).toBe('ok')
    // 客人随后转移同一堆叠(已不在客人包)→ empty
    expect(s.executor.execute({ kind: 'transfer', direction: 'to-storage', item: { kind: 'fish', fishId: 'wenzhongji', quality: 'normal' } }, 'guest')).toBe('empty')
  })

  it('收藏品双向:存入与取回(收集品归获得者,储物箱 = 馈赠通道)', () => {
    const s = setup()
    s.guestPack.addCollectible('pearl', 1)
    expect(s.executor.execute({ kind: 'transfer', direction: 'to-storage', item: { kind: 'collectible', id: 'pearl' } }, 'guest')).toBe('ok')
    expect(s.storageBox.countCollectible('pearl')).toBe(1)
    expect(s.executor.execute({ kind: 'transfer', direction: 'to-backpack', item: { kind: 'collectible', id: 'pearl' } }, 'host')).toBe('ok')
    expect(s.backpack.countCollectible('pearl')).toBe(1)
    expect(s.storageBox.countCollectible('pearl')).toBe(0)
  })
})

describe('意图执行器:开宝箱(金币→共享池、饵→共享库存、收藏品→开箱者自己的包)', () => {
  it('房主开金币箱:共享池入账 + 房主已开态落持久 store', () => {
    const s = setup()
    const chest = CHESTS.find(c => c.loot.type === 'coins')!
    expect(s.executor.execute({ kind: 'open-chest', chestId: chest.id }, 'host')).toBe('ok')
    expect(s.wallet.coins()).toBe(chest.loot.type === 'coins' ? chest.loot.coins : 0)
    expect(s.chests.isOpen(chest.id)).toBe(true)
    expect(s.onWorldChanged).toHaveBeenCalledTimes(1)
  })

  it('房主开收藏品箱:收藏品入房主背包', () => {
    const s = setup()
    const chest = CHESTS.find(c => c.loot.type === 'collectible')!
    expect(s.executor.execute({ kind: 'open-chest', chestId: chest.id }, 'host')).toBe('ok')
    expect(s.backpack.countCollectible(chest.loot.type === 'collectible' ? chest.loot.collectibleId : '')).toBe(1)
  })

  it('客人开箱:收藏品入客人会话包;房主持久已开态不被消耗(各记各的)', () => {
    const s = setup()
    const chest = CHESTS.find(c => c.loot.type === 'collectible')!
    const id = chest.loot.type === 'collectible' ? chest.loot.collectibleId : ''
    expect(s.executor.execute({ kind: 'open-chest', chestId: chest.id }, 'guest')).toBe('ok')
    expect(s.guestPack.countCollectible(id)).toBe(1)
    expect(s.chests.isOpen(chest.id)).toBe(false) // 客人那份是会话态
    expect(s.guestOpenedChests.has(chest.id)).toBe(true)
    // 房主照旧可开(房主视角未开、收益归房主)
    expect(s.executor.execute({ kind: 'open-chest', chestId: chest.id }, 'host')).toBe('ok')
    expect(s.backpack.countCollectible(id)).toBe(1)
  })

  it('客人开金币箱:金币入共享池(双端金币同涨的权威侧)', () => {
    const s = setup()
    const chest = CHESTS.find(c => c.loot.type === 'coins')!
    expect(s.executor.execute({ kind: 'open-chest', chestId: chest.id }, 'guest')).toBe('ok')
    expect(s.wallet.coins()).toBe(chest.loot.type === 'coins' ? chest.loot.coins : 0)
  })

  it('客人开饵箱:饵入共享库存', () => {
    const s = setup()
    const chest = CHESTS.find(c => c.loot.type === 'bait')!
    expect(s.executor.execute({ kind: 'open-chest', chestId: chest.id }, 'guest')).toBe('ok')
    if (chest.loot.type === 'bait') expect(s.wallet.baitCount(chest.loot.baitId)).toBe(chest.loot.count)
  })

  it('客人重复开同一箱 → meaningless(客人已开集把关)', () => {
    const s = setup()
    const chest = CHESTS[0]!
    expect(s.executor.execute({ kind: 'open-chest', chestId: chest.id }, 'guest')).toBe('ok')
    expect(s.executor.execute({ kind: 'open-chest', chestId: chest.id }, 'guest')).toBe('meaningless')
  })

  it('目录外宝箱 → meaningless', () => {
    const s = setup()
    expect(s.executor.execute({ kind: 'open-chest', chestId: 'no-such-chest' }, 'host')).toBe('meaningless')
    expect(chestDef('no-such-chest')).toBeNull()
  })
})

describe('意图执行器:脏标单点与会话态摘除', () => {
  it('markDirty 公开缝:非意图世界变更沿(捕获分流)经执行器发 world', () => {
    const s = setup()
    s.executor.markDirty()
    expect(s.onWorldChanged).toHaveBeenCalledTimes(1)
  })

  it('resetGuestSession:客人会话包清空 + 客人已开宝箱集清空(离场即散)', () => {
    const s = setup()
    s.guestPack.addFish('xiaobaitiao', 'normal', 2)
    s.guestOpenedChests.add('village-hedge')
    s.executor.resetGuestSession()
    expect(s.guestPack.entries()).toEqual([])
    expect(s.guestPack.collectibleEntries()).toEqual([])
    expect(s.guestOpenedChests.size).toBe(0)
  })
})

describe('意图编解码(上行 intent 载荷 ↔ NetIntent,信任边界在 parseIntent)', () => {
  const SAMPLES: readonly NetIntent[] = [
    { kind: 'sell-fish', fishId: 'xiaobaitiao', quality: 'silver', count: 2 },
    { kind: 'buy-rod', rodId: 'tangan' },
    { kind: 'buy-bait', baitId: 'xianger' },
    { kind: 'equip-bait', baitId: 'nonger' },
    { kind: 'deliver-order' },
    { kind: 'transfer', direction: 'to-storage', item: { kind: 'fish', fishId: 'wenzhongji', quality: 'normal' } },
    { kind: 'transfer', direction: 'to-backpack', item: { kind: 'collectible', id: 'pearl' } },
    { kind: 'open-chest', chestId: 'village-hedge' },
  ]

  it('encode → parse round-trip 逐型恒等', () => {
    for (const intent of SAMPLES) {
      expect(parseIntent(encodeIntent(intent))).toEqual(intent)
    }
  })

  it('目录外 kind / 载荷形状不对 → null(decode 后的第二道语义门)', () => {
    expect(parseIntent({ kind: 'no-such-kind', data: {} })).toBeNull()
    expect(parseIntent({ kind: 'sell-fish', data: {} })).toBeNull()
    expect(parseIntent({ kind: 'sell-fish', data: { fishId: 'xiaobaitiao', quality: 'silver', count: 0 } })).toBeNull()
    expect(parseIntent({ kind: 'sell-fish', data: { fishId: 'xiaobaitiao', quality: 'ultra', count: 1 } })).toBeNull()
    expect(parseIntent({ kind: 'transfer', data: { direction: 'sideways', item: { kind: 'fish', fishId: 'x', quality: 'normal' } } })).toBeNull()
    expect(parseIntent({ kind: 'transfer', data: { direction: 'to-storage', item: { kind: 'tool', id: 'x' } } })).toBeNull()
    expect(parseIntent({ kind: 'open-chest', data: {} })).toBeNull()
  })
})
