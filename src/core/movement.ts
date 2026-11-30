import { TUNE } from '../config'
import type { Facing } from './types'

/**
 * 移动积分器(票 #70,spec §2.1「移动积分器抽纯函数」/§2.4 预制缝):
 * 单帧世界像素移动的唯一积分点——边界钳制 → X/Y 轴分离 try/cancel →
 * 朝向按实际位移主轴推导。核心循环与联机侧三处复用同一积分
 * (房主本人 / 客人本地 / 房主侧客人,spec §2.4:单机时所有者与权威是同一人);
 * 本模块只做算术,不持状态、不感知地图/渲染/存档。
 */

/** 角色脚部碰撞盒半尺寸(像素;spec §1.3:碰撞盒 < 1 tile) */
export const PLAYER_HALF_W = 5
export const PLAYER_HALF_H = 3

/** 判定「在移动」的每帧最小位移(逻辑像素;与渲染侧行走判定同阈) */
export const MOVE_EPS = 0.1

/**
 * 世界碰撞来源(票 #34 注入缝,随积分器迁入本模块):移动阻挡与边界钳制的参数来源。
 * 核心不 import 地图/渲染,只消费「这个脚部盒是否被挡」的谓词输出
 * (图 #25 纪律:核心循环只允许参数来源参数化级扩展)。
 */
export interface WorldCollisionSource {
  /** 世界像素尺寸(边界钳制) */
  readonly widthPx: number
  readonly heightPx: number
  /** 脚部碰撞盒(中心 cx,cy,半宽 halfW,半高 halfH)是否与不可走区域(水 tile/大件)重叠 */
  blockedBox(cx: number, cy: number, halfW: number, halfH: number): boolean
}

/** 移动积分的持态面(位置 + 朝向;调用方持有状态,积分器逐帧返回下一态) */
export interface MovementState {
  /** 玩家位置(世界像素,脚部点) */
  px: number
  py: number
  /** 玩家朝向(静止保持) */
  facing: Facing
}

/** 单帧移动输入(票 #34 契约:方向分量已斜向归一,|v| ≤ 1) */
export interface MovementInput {
  /** 帧长(秒) */
  dt: number
  /** 移动方向分量(速度 = TUNE.move.speed 世界像素/秒) */
  moveX: number
  moveY: number
}

/**
 * 单帧积分:纯函数,不修改传入状态。
 * 先钳到地图边界(脚部盒内缩),再 X/Y 轴分离尝试——被挡的轴整步取消
 * (try/cancel:停在墙沿一个步长 ≤ 70/60 ≈ 1.2px 之内,可沿墙滑行,
 * 单帧步长远小于 tile 边长,无穿墙);碰撞查询走注入来源,核心不感知地图。
 * 朝向 = 本帧实际位移的主轴方向(票 #35):被挡轴整步取消 → 沿墙滑动时
 * 自然转向滑行方向;静止(位移 < MOVE_EPS)保持原朝向。判定阈值与渲染侧
 * 行走贴图的原推导一致(渲染侧读核心状态,不再自行推导)。
 */
export function integrateMovement(
  prev: MovementState,
  input: MovementInput,
  world: WorldCollisionSource,
): MovementState {
  const nx = prev.px + input.moveX * TUNE.move.speed * input.dt
  const ny = prev.py + input.moveY * TUNE.move.speed * input.dt
  const cx = Math.max(PLAYER_HALF_W, Math.min(world.widthPx - PLAYER_HALF_W, nx))
  const cy = Math.max(PLAYER_HALF_H, Math.min(world.heightPx - PLAYER_HALF_H, ny))
  let px = prev.px
  let py = prev.py
  if (!world.blockedBox(cx, prev.py, PLAYER_HALF_W, PLAYER_HALF_H)) px = cx
  if (!world.blockedBox(px, cy, PLAYER_HALF_W, PLAYER_HALF_H)) py = cy
  const ex = px - prev.px
  const ey = py - prev.py
  const facing =
    Math.hypot(ex, ey) > MOVE_EPS
      ? Math.abs(ex) >= Math.abs(ey)
        ? ex > 0
          ? 'right'
          : 'left'
        : ey > 0
          ? 'down'
          : 'up'
      : prev.facing
  return { px, py, facing }
}
