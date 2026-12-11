import type { LoopPhase, MapId } from '../core/types'

/**
 * 音效事件 → 音效文件标识的映射(纯函数,表驱动)。
 *
 * 事件集合 = 组合根里能拿到的十个听觉反馈点:
 * - bite          咬钩(进入 bite 相位边沿)
 * - cast-splash   抛竿入水(进入 waiting 相位边沿)
 * - catch         捕获(进入 caught 相位边沿)
 * - escape        脱钩(进入 escaped 相位边沿)
 * - level-up      升级(组合根算出升级增量处,与升级提示同点)
 * - new-entry     新收录(组合根算出图鉴新收录处,与新收录提示同点)
 * - grand-slam    池塘大满贯(票 #43→#44:与 main.ts 捕获沿的 grandSlam.start()
 *                 同点起播,演出层零改动)
 * - countdown     限时局最后 10 秒每秒一响(票 #44:整秒边沿,归零帧不响)
 * - footstep      行走脚步(票 #44:移动中按步频触发,停止即停)
 * - ambient-water 近水水声循环(票 #44:音量随最近水域距离淡入淡出,
 *                 循环播放走播放器的环境声通道 setAmbient,非一次性 play)
 *
 * 文件标识同时是 public/sfx/ 下的文件名(<标识>.ogg),播放器按标识寻址。
 * 返回 null = 该事件暂无音效(表驱动的扩展位:后续事件沿用此签名)。
 */
export type SfxEvent =
  | 'bite'
  | 'cast-splash'
  | 'catch'
  | 'escape'
  | 'level-up'
  | 'new-entry'
  | 'grand-slam'
  | 'countdown'
  | 'footstep'
  | 'ambient-water'

/** 音效文件标识,即 public/sfx/ 下的文件名(不含扩展名) */
export type SfxId = string

/** 映射表:一行一个事件;未配音效的事件省略行(查询落空 → null) */
const SFX_TABLE: Partial<Record<SfxEvent, SfxId>> = {
  bite: 'bite',
  'cast-splash': 'cast-splash',
  catch: 'catch',
  escape: 'escape',
  'level-up': 'level-up',
  'new-entry': 'new-entry',
  'grand-slam': 'grand-slam',
  countdown: 'countdown',
  footstep: 'footstep',
  'ambient-water': 'ambient-water',
}

/** 查事件对应的音效文件标识;null = 未配音效,播放器对 null 空操作 */
export function sfxForEvent(event: SfxEvent): SfxId | null {
  return SFX_TABLE[event] ?? null
}

/**
 * 场景 → BGM 轨映射(票 #54,纯函数,表驱动):每场景一轨循环配乐,
 * 场景身份由轨区分(村舍/河谷/湖畔各一轨,三轨互不相同)。
 * BGM 是独立于事件音与环境声的第三条通道(bgm 通道,`src/ui/sfx.ts` 的
 * BgmPlayer),切轨由组合根挂世界导演的入图沿(与场景横幅同点)。
 *
 * 表为全函数形态:新增场景而不配轨会在 typecheck 期暴露(与 SCENE_NAMES
 * 同款纪律);文件标识同时是 public/sfx/ 下的文件名(<标识>.ogg)。
 */
const BGM_TABLE: Record<MapId, SfxId> = {
  village: 'bgm-village',
  river: 'bgm-river',
  lake: 'bgm-lake',
}

/** 查场景对应的 BGM 轨文件标识 */
export function bgmForScene(mapId: MapId): SfxId {
  return BGM_TABLE[mapId]
}

/**
 * 垂钓相边沿 → 音效事件(纯函数,review 修复:边沿源与边沿判定收进单源):
 * 组合根每帧以「上一帧相位, 本帧相位」喂入——抛水/咬钩/捕获/脱钩四条沿出
 * 事件,其余沿(idle/charging/minigame)与同相位稳态返回 null。边沿**源**由
 * 组合根决定:单人/房主 = 本机核心相位,客人会话中 = 镜像竿相(本地核心恒
 * idle,不切源客人自己钓鱼全程无声)。
 *
 * waiting → minigame 直跳沿(2026-12-11 修复)同样出 bite 音:核心 startBite
 * 在「按下仍在输入缓冲内 / 按住起竿」时跳过 bite 相位直入小游戏(预判不吃亏
 * 的既有口径),该沿若无声,这两种高频操作(移动端等待期点按尤甚)的咬钩就
 * 全程无提示。minigame 只能从 bite 或 waiting 进入,前者已在 waiting → bite
 * 沿响过,按前相位区分即无重复。
 */
export function phaseEdgeSfx(prev: LoopPhase, curr: LoopPhase): SfxEvent | null {
  if (curr === prev) return null
  switch (curr) {
    case 'waiting':
      return 'cast-splash'
    case 'bite':
      return 'bite'
    case 'minigame':
      return prev === 'waiting' ? 'bite' : null
    case 'caught':
      return 'catch'
    case 'escaped':
      return 'escape'
    default:
      return null
  }
}
