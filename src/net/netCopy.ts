/**
 * 联机文案单源(票 #71/#72/#76,spec #69 §3.5「错误与提示文案(定稿)」+ §3.3 状态行):
 * 全文字符串照抄 spec,不重定。五条错误文案至此齐备:超时/不安全上下文/版本不符/
 * 房间已满/相机不可用;其中版本不符与房间已满是 reject 语义,消费点 = #72 的
 * hello 校验(main.ts reject 沿 → rejectVersion/rejectRoomFull)。
 * QR 主流程的标题(等待客人加入/扫描客人的码/让房主扫描此码)与「创建房间」等
 * 动作标签同款,是 index.html 的静态位,不入本表;状态行由面板逻辑写出,单源在此。
 */

export const NET_COPY = {
  /** 不安全上下文(web 端 http 非 localhost,点击联机即拦) */
  insecureContext: '联机需要安全连接:请用 https 或 localhost 打开游戏',
  /** 配对/连接超时(8–10s),与物理故障(AP 隔离/访客 Wi-Fi)统一一条顶 */
  connectTimeout: '连接超时,请确认两台设备在同一 Wi-Fi 后重试',
  /** 版本不符 reject(spec §3.5,票 #72 hello 校验):toast 送达客人侧 */
  rejectVersion: '游戏版本不同,请双方更新到相同版本',
  /** 已有客人 reject(spec §3.5,票 #72):toast 送达客人侧 */
  rejectRoomFull: '房间已有客人(仅支持双人)',
  /** 相机不可用(spec §3.5 定稿,票 #76):扫码失败即落配对码回退,双路径并存 */
  cameraUnavailable: '无法打开相机,可改用复制粘贴配对',
  /**
   * 粘贴校验行内反馈(§3.5 表外最小行内提示,票 #71 新增,#76 复核结论:保留)。
   * 只在配对码回退态的粘贴校验消费;QR 扫码态的不可识别内容静默忽略继续扫,
   * 两条路径语义不同,不混用此文案。拒绝文案沿商店/订单面板行内先例,不用 alert。
   */
  badCode: '配对码无法识别,请复制完整内容后重试',
  /** 端口调用失败(建连/应答异常)的行内兜底(§3.5 表外,#76 复核结论:保留,QR 态同样兜底) */
  pairingFailed: '配对失败,请重试',
  /** 配对码回退态:第 2 步粘贴有效后的等待状态行(spec §3.3 三步形态的状态语) */
  waitingPeer: '把配对码发给对方,等待连接…',
  /** QR 态 → 配对码回退态的切换钮(双路径并存,互不拆尝试) */
  switchToPairingCode: '改用复制粘贴配对',
  /** 配对码回退态 → QR 态的切换钮 */
  switchToQr: '使用二维码配对',

  // —— 意图执行回执的行内/轻提示(票 #75,§2.3 后到者拿回执)——
  /** 储物箱转移空取(并发后到:堆叠已被取走):双端同文案,toast 兜底 */
  transferEmpty: '转移失败:该物品已不在原处',

  // —— QR 主流程状态行(票 #76,spec §3.3)——
  /** 房主展示 offer 大码时的状态行(spec 原文) */
  qrHostShowStatus: '请客人扫描此码',
  /** 房主扫码次态的状态行(spec 表内无对应行,按客人侧「对准房主的二维码」对称拟制) */
  qrHostScanStatus: '对准客人的二维码',
  /** 客人扫码态的状态行(spec 原文) */
  qrGuestScanStatus: '对准房主的二维码',
  /** 客人亮出 answer 后的状态行(spec 原文「连接中…」;与配对码回退态的 hostConnect 等待语同串) */
  qrGuestAnswerStatus: '连接中…',

  // —— 会话生命周期(票 #77,spec §4.3 离场演出 + §3.2 联机中态)——
  /**
   * 连接建立沿 toast(spec §3.3 定稿「客人已加入」):双端同文案;消费点 =
   * 面板 onSessionOpened(main.ts 在 welcome 到达 / hello 放行两沿各挂一次)。
   * 单源收编面板的内联字面量(review 发现,与 guestLeft 同款纪律)。
   */
  guestJoined: '客人已加入',
  /**
   * 房主侧 toast(spec §4.3 原文):客人离开(主动或掉线)统一一条,不区分;
   * 消费点 = onPeerLeft 与 3s 静默判死两条路径(#71 的 main.ts 内联串收编进单源)。
   */
  guestLeft: '客人已离开',
  /** 客人侧断开屏四件套(spec §4.3 定稿,照抄不重写):标题 */
  disconnectTitle: '连接已断开',
  /** 断开屏副句(spec §4.3 原文) */
  disconnectSub: '与房主的连接已断开,本次联机结束',
  /** 断开屏提示行(spec §4.3 原文) */
  disconnectHint: '未寄存的渔获已散失,寄存储物箱才可保留',
  /** 断开屏主按钮(spec §4.3 原文):回加入页 */
  disconnectBack: '返回加入',
  /**
   * 客人「离开房间」确认摘要(spec §3.2「主动离开的确认摘要列出将消失的物品,
   * 沿 #62」):摘要 = 引导行 + 物品行(顿号串接,空包以「无」占位)+ 保留提示行。
   */
  leaveVanishLead: '未寄存的物品将随离场消失:',
  /** 空包占位(将消失物品一个也没有) */
  leaveVanishNone: '无',
  /** 保留说明行(储物箱寄存不受影响,GLOSSARY 客人词条口径) */
  leaveVanishHint: '寄存进储物箱的物品会保留',
  /** 确认摘要的取消钮 */
  leaveCancel: '取消',
  /** 确认摘要的离开钮(按下即拆会话,无二次确认) */
  leaveConfirm: '离开',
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
