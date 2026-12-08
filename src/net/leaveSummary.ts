import type { BackpackEntry, CollectibleEntry } from '../core/backpack'
import { collectibleName } from '../core/collectibles'
import { fishById } from './rodSnapshot'
import { qualityLabel } from '../ui/qualityLabel'

/**
 * 离场物品摘要(票 #77,spec #69 §3.2「离开房间:主动离开的确认摘要列出将
 * 消失的物品,沿 #62」):客人会话包的两分区堆叠 → 摘要行文案。
 *
 * - 渔获行 = 「鱼名·星标 ×数量」(普通无星标,qualityLabel 单源);收藏品行 =
 *   「显示名 ×数量」(无品质维)。目录外条目不列(与背包/面板同款目录纪律)。
 * - 消费点 = 联机面板客人「离开房间」确认摘要(组合根以客人会话包镜像供给,
 *   src/net/worldMirror.guestPackView;离场即散的实体兑现归执行器
 *   resetGuestSession,#75 既有缝,本模块只管「列出」)。
 */

/** 渔获/收藏品堆叠 → 摘要行(目录序即输入序;目录外忽略) */
export function leaveVanishLines(
  fish: readonly BackpackEntry[],
  collectibles: readonly CollectibleEntry[],
): string[] {
  const lines: string[] = []
  for (const e of fish) {
    const def = fishById(e.fishId)
    if (!def) continue
    const mark = qualityLabel(e.quality)
    lines.push(mark ? `${def.name}·${mark} ×${e.count}` : `${def.name} ×${e.count}`)
  }
  for (const e of collectibles) {
    const name = collectibleName(e.id)
    if (!name) continue
    lines.push(`${name} ×${e.count}`)
  }
  return lines
}

/** 摘要行 → 顿号串接文本;空表 = null(面板以「无」占位,不在此定串) */
export function leaveVanishText(lines: readonly string[]): string | null {
  return lines.length > 0 ? lines.join('、') : null
}
