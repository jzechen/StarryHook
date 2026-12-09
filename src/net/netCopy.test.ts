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

describe('五条错误文案全量对齐 spec §3.5(票 #76:超时/不安全上下文/版本不符/房间已满/相机不可用)', () => {
  it('版本不符 reject:照抄 spec(键名 rejectVersion 归 #72,消费 = main.ts reject 沿)', () => {
    expect(NET_COPY.rejectVersion).toBe('游戏版本不同,请双方更新到相同版本')
  })

  it('已有客人 reject:照抄 spec(键名 rejectRoomFull 归 #72)', () => {
    expect(NET_COPY.rejectRoomFull).toBe('房间已有客人(仅支持双人)')
  })

  it('相机不可用:照抄 spec,扫码失败自动落到配对码回退', () => {
    expect(NET_COPY.cameraUnavailable).toBe('无法打开相机,可改用复制粘贴配对')
  })
})

describe('QR 主流程状态行(spec §3.3 定稿,票 #76)', () => {
  it('房主展示 offer:状态行照抄 spec「请客人扫描此码」', () => {
    expect(NET_COPY.qrHostShowStatus).toBe('请客人扫描此码')
  })

  it('客人扫码:状态行照抄 spec「对准房主的二维码」', () => {
    expect(NET_COPY.qrGuestScanStatus).toBe('对准房主的二维码')
  })

  it('房主扫码次态:状态行对称拟制「对准客人的二维码」(spec §3.3 表外,报告注明)', () => {
    expect(NET_COPY.qrHostScanStatus).toBe('对准客人的二维码')
  })

  it('客人亮出 answer:状态行照抄 spec「连接中…」', () => {
    expect(NET_COPY.qrGuestAnswerStatus).toBe('连接中…')
  })

  it('双路径切换钮:QR ↔ 配对码互转标签单源', () => {
    expect(NET_COPY.switchToPairingCode).toBe('改用复制粘贴配对')
    expect(NET_COPY.switchToQr).toBe('使用二维码配对')
  })
})

describe('会话生命周期文案(票 #77,spec §4.3 离场演出 + §3.2 联机中态定稿)', () => {
  it('连接建立沿 toast:双端「客人已加入」(spec §3.3 定稿,单源收编内联字面量)', () => {
    expect(NET_COPY.guestJoined).toBe('客人已加入')
  })

  it('房主侧 toast:客人离开(主动或掉线,不区分)统一「客人已离开」(§4.3 原文)', () => {
    expect(NET_COPY.guestLeft).toBe('客人已离开')
  })

  it('客人断开屏四件套:标题 + 副句 + 提示行 + 主按钮(§4.3 定稿,照抄不重定)', () => {
    expect(NET_COPY.disconnectTitle).toBe('连接已断开')
    expect(NET_COPY.disconnectSub).toBe('与房主的连接已断开,本次联机结束')
    expect(NET_COPY.disconnectHint).toBe('未寄存的渔获已散失,寄存储物箱才可保留')
    expect(NET_COPY.disconnectBack).toBe('返回加入')
  })

  it('客人主动离开确认摘要(§3.2 定稿沿 #62:列出将消失的物品)', () => {
    expect(NET_COPY.leaveVanishLead).toBe('未寄存的物品将随离场消失:')
    expect(NET_COPY.leaveVanishNone).toBe('无')
    expect(NET_COPY.leaveVanishHint).toBe('寄存进储物箱的物品会保留')
    expect(NET_COPY.leaveCancel).toBe('取消')
    expect(NET_COPY.leaveConfirm).toBe('离开')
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
