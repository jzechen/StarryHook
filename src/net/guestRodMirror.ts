import type { CoreView } from '../core/coreView'
import type { LoopPhase } from '../core/types'
import { fishById, minigameFromSnapshot } from './rodSnapshot'
import type { FramePayload, RodRenderState } from './protocol'

/**
 * 客人竿镜像(票 #74,spec #69 §2.1「客人的竿 = 房主侧第二个 CoreLoop 实例」
 * + §2.2 frame 下行「客人竿渲染态」):客人屏自己的竿演出事实——房主侧第二
 * CoreLoop 的渲染态随 `frame.guest.rod` 下行,本镜像持**最新样本**(不做插值、
 * 不加延迟:客人的竿是「自己的」,输入反馈链路 = 按下 → 30Hz 上行 → 房主推进
 * → 20Hz 下行,再叠 ~100ms 插值深度会拖慢小游戏可玩性;位置类演出(鱼漂)
 * 本就是抛竿定锚的静态点,20Hz 离散样本直贴)。
 *
 * - 镜像相位(`phase`)是客人本地侧的门禁读数:垂钓锁移动、交互浮签、钓位
 *   自动切水、触控动作钮签都按它走(spec §2.1「垂钓锁移动本地按镜像相位执行」)
 *   ——客人本地核心自身恒 idle(垂钓权威在房主),不另行判。
 * - `ownView(local)` = 本地移动(实时)+ 镜像竿演出(最新帧)的组合 CoreView:
 *   客人屏自己的角色仍由本地权威渲染,垂钓演出面(鱼漂/咬钩「!」/小游戏/
 *   蓄力条)随帧走——WorldScene 只认 CoreView 接口(票 #70),场景层零改动。
 * - `score` = frame.guestScore(客人 HUD 会话得分联动;客人本地核心不计分)。
 */

export class GuestRodMirror {
  private rod: RodRenderState | null = null
  private scoreValue = 0

  /** 收一帧下行(20Hz):取客人段竿渲染态与客人会话得分(最新样本直贴) */
  push(payload: FramePayload): void {
    this.rod = payload.guest?.rod ?? null
    this.scoreValue = payload.guestScore
  }

  /** 镜像竿相(未收到任何帧 = idle:客人本地自由行走、无垂钓演出) */
  get phase(): LoopPhase {
    return this.rod?.phase ?? 'idle'
  }

  /** 客人会话得分(frame.guestScore 同源;客人本地核心不计分) */
  get score(): number {
    return this.scoreValue
  }

  /** 镜像竿渲染态原样(HUD 结算文本消费:鱼种 × 品质;未收到帧 null) */
  get rodState(): RodRenderState | null {
    return this.rod
  }

  /**
   * 客人屏自己的 CoreView:位置/朝向/水域取本地(权威,无回显无和解),
   * 垂钓演出面取镜像;未收到竿样本时即本地视图原样。
   */
  ownView(local: CoreView): CoreView {
    const rod = this.rod
    if (!rod) return local
    return {
      px: local.px,
      py: local.py,
      facing: local.facing,
      phase: rod.phase,
      area: local.area,
      power: rod.power,
      bobberDist: rod.bobberDist,
      castX: rod.castX,
      castY: rod.castY,
      fish: rod.fishId ? fishById(rod.fishId) : null,
      mg: rod.mg ? minigameFromSnapshot(rod.mg) : null,
      rodParams: rod.rodParams,
    }
  }
}
