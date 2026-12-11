import { describe, expect, it } from 'vitest'
import { bgmForScene, phaseEdgeSfx, sfxForEvent } from './sfxMapping'

/**
 * public/sfx 目录实际入库的音效文件标识(手写镜像;素材增删时同步维护,
 * 源头以目录与 THIRD-PARTY-NOTICES.md 为准)。测试进程不做磁盘读取,
 * 依赖面与既有用例保持一致。
 */
const SFX_FILES_ON_DISK = [
  'bite',
  'cast-splash',
  'catch',
  'escape',
  'level-up',
  'new-entry',
  'grand-slam',
  'countdown',
  'footstep',
  'ambient-water',
]

/**
 * 接缝:事件 → 音效映射(纯函数,表驱动,期望值为独立字面量)。
 * 音效文件入库于 public/sfx/<标识>.ogg;标识同时是文件名与播放器寻址键。
 * 期望值逐行手写字面量钉死映射表:任何一行的静默漂移(换文件/漏配)都会在此暴露。
 */
describe('sfxForEvent(接缝:事件 → 音效映射)', () => {
  it('十个事件逐一映射到约定的音效文件标识', () => {
    expect(sfxForEvent('bite')).toBe('bite')
    expect(sfxForEvent('cast-splash')).toBe('cast-splash')
    expect(sfxForEvent('catch')).toBe('catch')
    expect(sfxForEvent('escape')).toBe('escape')
    expect(sfxForEvent('level-up')).toBe('level-up')
    expect(sfxForEvent('new-entry')).toBe('new-entry')
    expect(sfxForEvent('grand-slam')).toBe('grand-slam')
    expect(sfxForEvent('countdown')).toBe('countdown')
    expect(sfxForEvent('footstep')).toBe('footstep')
    expect(sfxForEvent('ambient-water')).toBe('ambient-water')
  })

  it('映射结果必须是已入库清单内的音效文件(表与素材库一致)', () => {
    for (const event of [
      'bite',
      'cast-splash',
      'catch',
      'escape',
      'level-up',
      'new-entry',
      'grand-slam',
      'countdown',
      'footstep',
      'ambient-water',
    ] as const) {
      const id = sfxForEvent(event)
      expect(id, `事件 ${event} 的音效文件 ${id}.ogg 未入库`).not.toBeNull()
      expect(SFX_FILES_ON_DISK, `事件 ${event} 的音效文件 ${id}.ogg 未入库`).toContain(id)
    }
  })
})

/**
 * public/sfx 目录实际入库的 BGM 轨文件标识(手写镜像,票 #54;素材增删时同步
 * 维护,源头以目录与 THIRD-PARTY-NOTICES.md 为准)。与事件音效镜像同款纪律。
 */
const BGM_FILES_ON_DISK = ['bgm-village', 'bgm-river', 'bgm-lake']

/**
 * 接缝:场景 → BGM 轨映射(票 #54,纯函数,表驱动,期望值为独立字面量)。
 * 每场景一轨:进场景听得到对应音乐,场景身份由轨区分——三行必须互不相同;
 * 任何一行的静默漂移(换轨/漏配)都会在此暴露。
 */
describe('bgmForScene(接缝:场景 → BGM 轨映射)', () => {
  it('三个场景逐一映射到约定的 BGM 轨', () => {
    expect(bgmForScene('village')).toBe('bgm-village')
    expect(bgmForScene('river')).toBe('bgm-river')
    expect(bgmForScene('lake')).toBe('bgm-lake')
  })

  it('三轨互不相同(场景身份由配乐区分,不共用一轨)', () => {
    const ids = (['village', 'river', 'lake'] as const).map(bgmForScene)
    expect(new Set(ids).size).toBe(3)
  })

  it('映射结果必须是已入库清单内的 BGM 文件(表与素材库一致)', () => {
    for (const scene of ['village', 'river', 'lake'] as const) {
      const id = bgmForScene(scene)
      expect(BGM_FILES_ON_DISK, `场景 ${scene} 的 BGM 文件 ${id}.ogg 未入库`).toContain(id)
    }
  })
})

describe('phaseEdgeSfx(接缝:垂钓相边沿 → 音效事件,review 修复:边沿源可切)', () => {
  it('四个结算/入水/咬钩沿逐一映射(cast-splash/bite/catch/escape)', () => {
    expect(phaseEdgeSfx('charging', 'waiting')).toBe('cast-splash')
    expect(phaseEdgeSfx('waiting', 'bite')).toBe('bite')
    expect(phaseEdgeSfx('bite', 'caught')).toBe('catch')
    expect(phaseEdgeSfx('minigame', 'escaped')).toBe('escape')
  })

  it('idle/charging/minigame 三相位无边沿音效(不查表)', () => {
    expect(phaseEdgeSfx('waiting', 'idle')).toBeNull()
    expect(phaseEdgeSfx('idle', 'charging')).toBeNull()
    expect(phaseEdgeSfx('bite', 'minigame')).toBeNull()
  })

  it('同相位(非边沿)返回 null:每帧调用的稳态零音效', () => {
    for (const phase of ['idle', 'charging', 'waiting', 'bite', 'minigame', 'caught', 'escaped'] as const) {
      expect(phaseEdgeSfx(phase, phase)).toBeNull()
    }
  })

  it('waiting → minigame 直跳沿出 bite 音(输入缓冲/按住起竿跳过 bite 相位,咬钩提示不可缺席)', () => {
    // 核心循环 startBite:玩家在咬钩时刻按下(输入缓冲 0.25s 内)或按住时,
    // waiting 直接转 minigame,不经过 bite 相位——若此沿无声,这两种高频
    // 操作路径(移动端 impatient 点按尤为常见)的咬钩就全程无提示音。
    expect(phaseEdgeSfx('waiting', 'minigame')).toBe('bite')
  })

  it('bite → minigame 不重复出声(waiting → bite 沿已响过,同一口鱼只提示一次)', () => {
    expect(phaseEdgeSfx('bite', 'minigame')).toBeNull()
  })
})
