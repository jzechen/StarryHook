/**
 * 联机文案单源(票 #71,spec #69 §3.5「错误与提示文案(定稿)」):
 * 全文字符串照抄 spec,不重定;reject 两条随票 #72 落表,相机不可用一条随 #76。
 */

export const NET_COPY = {
  /** 不安全上下文(web 端 http 非 localhost,点击联机即拦) */
  insecureContext: '联机需要安全连接:请用 https 或 localhost 打开游戏',
  /** 配对/连接超时(8–10s),与物理故障(AP 隔离/访客 Wi-Fi)统一一条顶 */
  connectTimeout: '连接超时,请确认两台设备在同一 Wi-Fi 后重试',
  /**
   * 粘贴校验行内反馈(§3.5 表外最小行内提示,票 #71 新增;
   * QR 票 #76 复核是否收编/换稿)。拒绝文案沿商店/订单面板行内先例,不用 alert。
   */
  badCode: '配对码无法识别,请复制完整内容后重试',
  /** 端口调用失败(建连/应答异常)的行内兜底(§3.5 表外,同上归 #76/#74 复核) */
  pairingFailed: '配对失败,请重试',
  /** 第 2 步粘贴有效后的等待状态行(spec §3.3 三步形态的状态语) */
  waitingPeer: '把配对码发给对方,等待连接…',
  /** 版本不符 reject(spec §3.5,票 #72 hello 校验):toast 送达客人侧 */
  rejectVersion: '游戏版本不同,请双方更新到相同版本',
  /** 已有客人 reject(spec §3.5,票 #72):toast 送达客人侧 */
  rejectRoomFull: '房间已有客人(仅支持双人)',
} as const

/**
 * 不安全上下文拦截(纯函数):isSecureContext=false 即拦。
 * 浏览器口径已含 localhost 豁免(http://localhost 的 isSecureContext 为 true),
 * web 端 http + LAN-IP 下 ICE 收集静默为空(spec §3.1 硬约束 a),入口层先行拦截;
 * Capacitor 默认 androidScheme: https + hostname: localhost 天然 secure context。
 */
export function netEntryBlockedReason(isSecureContext: boolean): string | null {
  return isSecureContext ? null : NET_COPY.insecureContext
}
