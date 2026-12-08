import { describe, expect, it } from 'vitest'
import type { WorldSnapshot } from './protocol'
import { WorldMirror } from './worldMirror'

/**
 * 客人侧 world 快照镜像(票 #75):latest-wins 离散态(welcome 内嵌首个 world,
 * 之后 world 变更即发逐拍覆盖),零插值零预测;经济面板族消费的视图适配面
 * (WalletView/BackpackView/OrderBoardView/ProgressionView/CollectionView,
 * ui/economyViews)由同一份快照驱动。无快照(未 welcome/会话已散)= 全缺省,
 * 组合根以「会话事实」决定走镜像还是本地 store(缺省逐位一致纪律)。
 */

function snapshot(overrides: Partial<WorldSnapshot> = {}): WorldSnapshot {
  return {
    coins: 120,
    collection: ['xiaobaitiao', 'wenzhongji'],
    orders: [{ fishId: 'qianzhuinian', minQuality: 'normal', count: 2 }],
    backpack: [
      { id: 'wenzhongji', quality: 'silver', count: 2 },
      { id: 'pearl', quality: 'normal', count: 1 },
    ],
    guestBackpack: [
      { id: 'xiaobaitiao', quality: 'normal', count: 3 },
      { id: 'willow-carving', quality: 'normal', count: 1 },
    ],
    storage: [{ id: 'qiqiuHetun', quality: 'gold', count: 1 }],
    guestOpenedChests: ['village-hedge'],
    baitCounts: { xianger: 5, nonger: 0 },
    baitEquipped: 'xianger',
    hostLevel: 4,
    hostRod: '碳竿',
    hostRodUnlocked: ['zhugan', 'tangan'],
    weather: 'rain',
    ...overrides,
  }
}

describe('world 镜像:latest-wins 离散态', () => {
  it('push 覆盖、reset 清空(会话散场)', () => {
    const mirror = new WorldMirror()
    expect(mirror.world).toBeNull()
    mirror.push(snapshot())
    expect(mirror.world?.coins).toBe(120)
    mirror.push(snapshot({ coins: 150 }))
    expect(mirror.coins).toBe(150)
    mirror.reset()
    expect(mirror.world).toBeNull()
    expect(mirror.coins).toBe(0)
  })

  it('派生读数:饵库存/装备位、天气、客人已开宝箱集、订单', () => {
    const mirror = new WorldMirror()
    mirror.push(snapshot())
    expect(mirror.baitCount('xianger')).toBe(5)
    expect(mirror.baitCount('nonger')).toBe(0)
    expect(mirror.baitCount('unknown')).toBe(0)
    expect(mirror.baitEquipped).toBe('xianger')
    expect(mirror.weather).toBe('rain')
    expect(mirror.hasOpenedChest('village-hedge')).toBe(true)
    expect(mirror.hasOpenedChest('river-bend')).toBe(false)
    expect(mirror.orders).toEqual([{ fishId: 'qianzhuinian', minQuality: 'normal', count: 2 }])
  })

  it('无快照时派生读数全缺省(不抛错,面板不炸)', () => {
    const mirror = new WorldMirror()
    expect(mirror.baitCount('xianger')).toBe(0)
    expect(mirror.baitEquipped).toBeNull()
    expect(mirror.weather).toBeNull()
    expect(mirror.hasOpenedChest('village-hedge')).toBe(false)
    expect(mirror.orders).toEqual([])
  })
})

describe('world 镜像:经济面板视图适配(economyViews 消费面)', () => {
  it('钱包视图:共享池余额 + 饵库存 + 装备槽', () => {
    const mirror = new WorldMirror()
    mirror.push(snapshot())
    expect(mirror.walletView.coins()).toBe(120)
    expect(mirror.walletView.baitCount('xianger')).toBe(5)
    expect(mirror.walletView.equippedBait()).toBe('xianger')
  })

  it('客人背包视图:渔获带品质堆叠 + 收藏品分区(按目录归堆)', () => {
    const mirror = new WorldMirror()
    mirror.push(snapshot())
    expect(mirror.guestPackView.entries()).toEqual([
      { fishId: 'xiaobaitiao', quality: 'normal', count: 3 },
    ])
    expect(mirror.guestPackView.count('xiaobaitiao', 'normal')).toBe(3)
    expect(mirror.guestPackView.count('xiaobaitiao', 'gold')).toBe(0)
    expect(mirror.guestPackView.collectibleEntries()).toEqual([{ id: 'willow-carving', count: 1 }])
    expect(mirror.guestPackView.countCollectible('willow-carving')).toBe(1)
    expect(mirror.guestPackView.countCollectible('pearl')).toBe(0)
  })

  it('两包合计视图:订单校验口径 = 客人包 + 房主包(spec §1.2「校验 = 两包合计」)', () => {
    const mirror = new WorldMirror()
    mirror.push(snapshot())
    expect(mirror.combinedPackView.count('xiaobaitiao', 'normal')).toBe(3) // 客人包
    expect(mirror.combinedPackView.count('wenzhongji', 'silver')).toBe(2) // 房主包
    expect(mirror.combinedPackView.count('xiaobaitiao', 'gold')).toBe(0)
    expect(mirror.combinedPackView.entries()).toHaveLength(2)
    expect(mirror.combinedPackView.collectibleEntries()).toEqual([
      { id: 'willow-carving', count: 1 },
      { id: 'pearl', count: 1 },
    ])
  })

  it('储物箱视图:完全共享的第二栏读数', () => {
    const mirror = new WorldMirror()
    mirror.push(snapshot())
    expect(mirror.storageView.entries()).toEqual([{ fishId: 'qiqiuHetun', quality: 'gold', count: 1 }])
  })

  it('订单视图:当前订单 = 快照首单', () => {
    const mirror = new WorldMirror()
    mirror.push(snapshot())
    expect(mirror.orderView.current()).toEqual({ fishId: 'qianzhuinian', minQuality: 'normal', count: 2 })
  })

  it('成长视图:竿可用性全集 + 当前竿(等级/竿名随快照,不读本地档)', () => {
    const mirror = new WorldMirror()
    mirror.push(snapshot())
    expect(mirror.progressionView.isRodUnlocked('zhugan')).toBe(true)
    expect(mirror.progressionView.isRodUnlocked('tangan')).toBe(true)
    expect(mirror.progressionView.isRodUnlocked('xinggou')).toBe(false)
    expect(mirror.progressionView.rod()).toEqual({ id: 'tangan', name: '碳竿' })
  })

  it('图鉴视图:世界进度共享(已收集列表 × 目录总数)', () => {
    const mirror = new WorldMirror()
    mirror.push(snapshot())
    expect(mirror.collectionView.has('xiaobaitiao')).toBe(true)
    expect(mirror.collectionView.has('qianzhuinian')).toBe(false)
    expect(mirror.collectionView.progress().collected).toBe(2)
    expect(mirror.collectionView.progress().total).toBeGreaterThan(2)
  })
})
