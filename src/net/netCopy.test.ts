import { describe, expect, it } from 'vitest'
import { NET_COPY, netEntryBlockedReason } from './netCopy'
import { multiplayerPanelAllowed } from '../ui/multiplayerPanelPolicy'

/**
 * 联机文案与入口门禁(票 #71,spec #69 §3.5 + §3.2):
 * 错误与提示文案全文字符串单源(spec 定稿,照抄不重定);
 * 不安全上下文 = web 端 http 非 localhost,点击联机即拦;
 * 入口策略沿面板族先例:仅 idle 可开。
 */

describe('不安全上下文拦截(spec §3.5 文案定稿,点击联机即拦)', () => {
  it('http 非 localhost(isSecureContext=false)→ 返回定稿文案,不放大写', () => {
    expect(netEntryBlockedReason(false)).toBe('联机需要安全连接:请用 https 或 localhost 打开游戏')
  })

  it('https / localhost(isSecureContext=true)→ 放行(null)', () => {
    expect(netEntryBlockedReason(true)).toBeNull()
  })

  it('文案单源:NET_COPY.insecureContext 与拦截文案逐字一致', () => {
    expect(NET_COPY.insecureContext).toBe(netEntryBlockedReason(false))
  })
})

describe('连接超时文案(spec §3.5 定稿单源,8–10s 超时统一一条)', () => {
  it('照抄 spec,供配对/连接超时共用', () => {
    expect(NET_COPY.connectTimeout).toBe('连接超时,请确认两台设备在同一 Wi-Fi 后重试')
  })
})

describe('reject 文案(spec §3.5 定稿单源,票 #72:hello 校验拒绝)', () => {
  it('版本不符 reject:照抄 spec,不重定', () => {
    expect(NET_COPY.rejectVersion).toBe('游戏版本不同,请双方更新到相同版本')
  })

  it('已有客人 reject:照抄 spec,不重定', () => {
    expect(NET_COPY.rejectRoomFull).toBe('房间已有客人(仅支持双人)')
  })
})

describe('联机入口策略(沿 panelExclusion 面板族先例:仅 idle 可开)', () => {
  it('仅待机可开;蓄力/等待/咬钩/小游戏/结算一律禁用', () => {
    expect(multiplayerPanelAllowed('idle')).toBe(true)
    for (const phase of ['charging', 'waiting', 'bite', 'minigame', 'caught', 'escaped'] as const) {
      expect(multiplayerPanelAllowed(phase), phase).toBe(false)
    }
  })
})
