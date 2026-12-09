import { describe, expect, it } from 'vitest'
import { leaveVanishLines, leaveVanishText } from './leaveSummary'

/**
 * 离场物品摘要(票 #77,spec #69 §3.2「离开房间:主动离开的确认摘要列出将
 * 消失的物品,沿 #62」+ GLOSSARY 客人「离场时未寄存进储物箱的随身物品随会话
 * 消失」):纯函数,输入 = 客人会话包的两分区堆叠快照,输出 = 摘要行文案。
 */

describe('离场物品摘要(spec §3.2 确认摘要:列出将消失的物品)', () => {
  it('渔获堆叠带鱼名与品质星标(普通无星标)', () => {
    const lines = leaveVanishLines(
      [
        { fishId: 'qianzhuinian', quality: 'silver', count: 2 },
        { fishId: 'xiaobaitiao', quality: 'normal', count: 1 },
      ],
      [],
    )
    expect(lines).toEqual(['铅坠鲶·银星 ×2', '小白条 ×1'])
  })

  it('收藏品堆叠带显示名(无品质维)', () => {
    const lines = leaveVanishLines([], [{ id: 'pearl', count: 3 }])
    expect(lines).toEqual(['河蚌珍珠 ×3'])
  })

  it('渔获与收藏品合并列出(渔获在前)', () => {
    const lines = leaveVanishLines(
      [{ fishId: 'wenzhongji', quality: 'gold', count: 1 }],
      [{ id: 'willow-carving', count: 1 }],
    )
    expect(lines).toEqual(['稳重鲫·金星 ×1', '柳纹木雕 ×1'])
  })

  it('目录外条目不列(与背包/面板同款目录纪律)', () => {
    const lines = leaveVanishLines(
      [{ fishId: 'no-such-fish', quality: 'normal', count: 1 }],
      [{ id: 'no-such-thing', count: 1 }],
    )
    expect(lines).toEqual([])
  })

  it('摘要文本 = 顿号串接;空包 = null(面板以「无」占位)', () => {
    expect(leaveVanishText(['铅坠鲶·银星 ×2', '河蚌珍珠 ×3'])).toBe('铅坠鲶·银星 ×2、河蚌珍珠 ×3')
    expect(leaveVanishText([])).toBeNull()
  })
})
