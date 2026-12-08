import { Application } from 'pixi.js'
// 像素字体自托管(spec #12):fontsource 纯 CSS + woff2,Vite 负责打包与按需加载。
// font-display: swap → 首帧可能以系统字体闪现再切换(轻微 FOUT,票面接受);
// 不做预载:该包为单文件全量中文字集(woff2 约 600KB),预载会挤占首屏关键资源
import '@fontsource/fusion-pixel-12px-proportional-sc'
import { RODS } from './config'
import { BackpackStore } from './core/backpack'
import { chestDef, chestOpenToastText, fishingChestToastText } from './core/chests'
import { ChestOpenedStore } from './core/chestState'
import { CollectionStore, type KvStorage } from './core/collection'
import { COLLECTIBLES } from './core/collectibles'
import { CoreLoop } from './core/coreLoop'
import { FISH } from './core/fishCatalog'
import { ORDERS_KEY, OrderBoardStore, sessionOrderRng } from './core/orderBoard'
import { ProgressionStore } from './core/progression'
import { Rng } from './core/rng'
import { TimedBestStore } from './core/timedBest'
import type { LoopPhase } from './core/types'
import { WalletStore } from './core/wallet'
import { WorldDirector } from './render/worldDirector'
import { GrandSlamOverlay } from './render/grandSlam'
import { FishingChestTracker } from './render/fishingChest'
import { loadSceneTextures } from './render/textures'
import { applyViewportToCanvas } from './render/viewport'
import { NetTransport } from './net/netTransport'
import { decodePairingCode, encodePairingCode } from './net/pairingCode'
import { drawQrCanvas } from './net/qrRender'
import { WebQrCamera } from './net/qrCameraWeb'
import { WebQrFrameDecoder } from './net/qrDecoderWeb'
import { netMessage, GAME_VERSION, type NetRole, type PosPayload, type WorldSnapshot } from './net/protocol'
import { helloGate } from './net/helloGate'
import { APPEARANCE_HUES, loadAppearanceHue, saveAppearanceHue } from './net/guestAppearance'
import { HostGuestRod } from './net/hostGuest'
import { RemoteMirror } from './net/remoteMirror'
import { GuestRodMirror } from './net/guestRodMirror'
import { rodSnapshot } from './net/rodSnapshot'
import { NET_COPY } from './net/netCopy'
import { BOBBER_OFFSET_GUEST, BOBBER_OFFSET_HOST } from './render/worldScene'
import { MultiplayerPanel, type NetPairingPorts } from './ui/multiplayerPanel'
import { OpponentZone, opponentStatusText } from './ui/opponentZone'
import { interactionLabel, interactionPromptText, nearestInteraction, parseInteractionSpots } from './world/interactions'
import { warpHintAt } from './world/warpHint'
import { waterDistancePx } from './world/waterDistance'
import { WORLD_MAPS } from './world/maps'
import type { MapId } from './core/types'
import { baitBadgeText } from './ui/baitBadgeText'
import { ambientWaterLevel } from './ui/ambientWater'
import { BgmChannel } from './ui/bgm'
import { countdownTick } from './ui/countdownTick'
import { advanceStepClock } from './ui/footstepClock'
import { CollectionPanel } from './ui/collectionPanel'
import { collectionToasts, snapshotOf } from './ui/collectionToastPolicy'
import { countdownBadgeText } from './ui/countdownBadgeText'
import { baitEffectSource, buyBaitOutcome, deliverOrderOutcome, equippedBaitView, grantChestLoot, grantLoot, sellFishOutcome } from './ui/economyWiring'
import { BackpackPanel } from './ui/backpackPanel'
import { Hud, guestHudInput } from './ui/hud'
import { ModePanel } from './ui/modePanel'
import { OrderPanel } from './ui/orderPanel'
import { MuteStore } from './ui/muteStore'
import { PanelExclusion } from './ui/panelExclusion'
import { progressionToastText } from './ui/progressionToastPolicy'
import { roundJustEnded } from './ui/roundEdgePolicy'
import { roundSettlementText } from './ui/roundSettlementText'
import { AudioSfxPlayer, MuteAwareSfxPlayer } from './ui/sfx'
import { bgmForScene, sfxForEvent } from './ui/sfxMapping'
import { ShopPanel, type ShopBuyOutcome } from './ui/shopPanel'
import { StoragePanel } from './ui/storagePanel'
import { transferBetween } from './ui/storageWiring'
import { stallPressAction } from './ui/interactionPolicy'
import { ToastLayer } from './ui/toastLayer'
import { TouchControls } from './ui/touchControls'

/** 浏览器 localStorage 适配器:读写两侧都吞异常(隐私模式/配额),游戏不受影响 */
function localStorageKv(): KvStorage {
  return {
    get: key => {
      try {
        return localStorage.getItem(key)
      } catch {
        return null
      }
    },
    set: (key, value) => {
      try {
        localStorage.setItem(key, value)
      } catch {
        // 写入失败不影响游戏
      }
    },
  }
}

async function main(): Promise<void> {
  // ?seed=123 可复现整局(调手感时对比用)
  const params = new URLSearchParams(location.search)
  const seed = Number(params.get('seed')) || (Date.now() % 2147483647)

  // 视口(ADR-0002):画布固定 480×270 逻辑分辨率,渲染 1x;
  // CSS 整数倍放大 + nearest-neighbor(index.html image-rendering),resize 时纯函数重算信箱。
  // DOM 覆盖层(#hud)不在此列,保持原生分辨率。
  const app = new Application()
  await app.init({
    width: 480,
    height: 270,
    background: '#2c3b2a',
    antialias: false,
    resolution: 1,
    autoDensity: true,
  })
  document.getElementById('game')!.appendChild(app.canvas)
  const refitViewport = (): void => applyViewportToCanvas(app.canvas, window.innerWidth, window.innerHeight)
  refitViewport()
  window.addEventListener('resize', refitViewport)

  const core = new CoreLoop(new Rng(seed))
  // 场景素材:图集加载 + 切片(素材文件 → 图集 → 精灵 管线入口)
  const textures = await loadSceneTextures()
  // 世界(票 #35):三图村舍↔河谷↔湖畔的编排层——开机按位置快照恢复
  // (位置 + 朝向 + 图级水域推导;无/坏快照回村舍出生点)、地图驱动碰撞
  // 注入、出口过场(淡黑 300ms,输入锁、不写存档)、仅 idle 落盘。
  // 核心循环只消费注入的碰撞来源与 setWater,不感知过场与存档。
  const storage = localStorageKv()
  // 宝箱已开态(票 #41,spec §4.5/§4.6):一次性开启的 kv 集合键,损坏按全未开降级;
  // 供两处消费——世界场景两态外观(空箱跟随已开态)与动作键开箱的一次性判定
  const chests = new ChestOpenedStore(storage)
  // 场景配乐 BGM 通道(票 #54,spec 术语「场景配乐」):每场景一轨循环,
  // 切轨挂世界导演入图沿(过场淡入完成沿 = 场景横幅同点),交叉淡入淡出约 1s;
  // 通道只管状态机,每帧供给经静音门(sfx.setBgm)透传给播放器——静音全覆盖
  const bgm = new BgmChannel()
  const director = new WorldDirector({
    app,
    textures,
    core,
    storage,
    chestIsOpen: id => chests.isOpen(id),
    onSceneEntered: mapId => bgm.setTarget(bgmForScene(mapId)),
  })
  // 钓上宝箱(票 #56,spec #52 内容扩充):渲染层追踪器消费核心**已暴露**的
  // 相位与小游戏状态(条/鱼位置),核心循环零改动。抛竿落水沿按 TUNE 概率
  // 现身(独立派生种子的会话 Rng,主随机序列一个 draw 不动,?seed 可复现),
  // 小游戏中累计「绿条同步罩住鱼与宝箱」的时长占比;捕获沿由组合根判定发放
  // (掉落复用既有宝箱内容表,economyWiring 既有入账路径)。
  const fishingChest = new FishingChestTracker(seed)
  const seedEl = document.getElementById('seed')
  if (seedEl) seedEl.textContent = `seed ${seed}`

  // 收集册:捕获自动登记,跨会话持久(隐私模式下写入失败自动降级为内存收集)
  // 限时单局最高纪录(票 #23 纪录双轨):独立键跨会话持久,损坏按 0 降级。
  // 消费三处,写入只有一处——顶栏限时轨展示(顶栏「最高纪录」,票 #22 review)、
  // 归零结算的破纪录判定源(recordIfHigher,唯一写入点)与模式面板的纪录展示
  const timedBest = new TimedBestStore(storage)
  // 静音:纯 UI 层状态,独立键持久(损坏按默认非静音降级);
  // 音效播放器注入式 —— 外层静音门 + 内层浏览器 Audio 实现,测试可整体替换
  const mute = new MuteStore(storage)
  const sfx = new MuteAwareSfxPlayer(new AudioSfxPlayer(), () => mute.muted())
  const hud = new Hud(
    () => core.resetSession(),
    () => mute.toggle(),
    timedBest,
  )
  hud.setMuted(mute.muted())
  const collection = new CollectionStore(FISH.map(f => f.id), storage)
  // 成长:经验/等级/竿,独立键名跨会话持久;启动时从恢复的等级注入当前竿参数,
  // 顶栏同步显示恢复的真实等级/竿(老玩家上线即见,不从 1 级竹竿开始闪)
  const progression = new ProgressionStore(storage)
  core.setRodParams(progression.rod().params)
  hud.setProgression(progression.level(), progression.rod().name)
  // 经济(票 #18):金币/鱼饵钱包,独立键名跨会话持久(损坏按初始状态降级);
  // 本票接香饵抛竿消耗,商店购竿与购饵 UI 属后续票。
  // 票 #39 起:金币唯一来源 = 摊位卖鱼 + 宝箱(spec §4.1),捕获不再即时入账
  const wallet = new WalletStore(storage)
  // 背包(票 #39 堆叠语义 + 票 #40 kv 持久化):渔获按(鱼种 × 品质)堆叠,
  // 收藏品为第二分区(目录 = collectibles 表,票 #41 填充内容,本票为空表)。
  // 变动即落盘(独立键),损坏快照按空包降级;储物箱 = 同一 store 形态的第二
  // 实例(家中仓库,独立键),两块面板与转移接线消费。
  const collectibleIds = COLLECTIBLES.map(c => c.id)
  const backpack = new BackpackStore(FISH.map(f => f.id), collectibleIds, {
    storage,
    key: 'starryhook:backpack',
  })
  const storageBox = new BackpackStore(FISH.map(f => f.id), collectibleIds, {
    storage,
    key: 'starryhook:storage',
  })
  // 客人会话包(票 #74,spec §1.2/§2.3「渔获/背包分属;客人背包是会话态」):
  // 包实体 = 房主侧会话态 store——不注入持久化即纯内存,客人离场即散(随
  // netEndSession 一并丢弃);捕获分流的落账点在 ticker 客人竿捕获沿,
  // 意图(售卖/订单/寄存)消费归票 #75 执行器。
  const guestPack = new BackpackStore(FISH.map(f => f.id), collectibleIds)
  // 公告板(票 #55,spec 内容扩充「公告板与订单」):当前订单一单(队列制),
  // 订单轮转走独立派生种子的 Rng(sessionOrderRng,与品质旁路同构,主序列一个
  // draw 不动);kv 持久化跨会话保留(独立键),损坏按重出首单降级。
  // 交付 = deliverOrderOutcome 接线(扣背包渔获 + 酬金入钱包 + 出新单一体)
  const orders = new OrderBoardStore(sessionOrderRng(seed), {
    storage,
    key: ORDERS_KEY,
  })
  // 鱼饵生效(票 #19 香饵 + 票 #21 浓饵;review 修复后两缝合一):核心循环在抛竿时刻
  // (进入 waiting 边沿,core cast 内)调用单一饵效果来源恰好一次,本竿饵消耗恰好一次,
  // 消耗与效果同源产出,不再有调用次序契约:
  // - 香饵:装备且消耗成功 → 等待时长减半(TUNE.wait.min/max 同乘 0.5,分布形状不变);
  // - 浓饵:装备且消耗成功 → 权重引擎浓饵入参生效,难鱼权重提升(等待不减半);
  // - 未装备/耗尽 → null,本竿无饵效果,自动回退现行。
  // 接线本体抽至 ui/economyWiring(可测单源,组合层集成测试直接驱动同一段接线)
  core.setBaitEffectSource(baitEffectSource(wallet))
  // 面板互斥协调器:任一面板打开即收起其余,右侧同位不重叠遮挡;
  // 面板构造时自注册,组合根不再串互斥回调,商店面板(GLOSSARY 经济与模式)注册即入
  const panelExclusion = new PanelExclusion()
  // 图鉴面板:只读消费收集册,入口常驻(可用性随阶段变化)
  const collectionPanel = new CollectionPanel(collection, panelExclusion)
  // 商店面板(票 #20):购买回调在组合根接线 wallet/progression 的既有公开方法,core/ 零改动。
  // 购竿 = 可负担预检(读 wallet.coins)→ progression.purchaseRod(无意义购买在此拒绝:
  // 已拥有/初始竿/降档)→ wallet.spend 扣款 → 竿立即生效(绿条参数注入 + 顶栏竿名刷新)。
  // spend 的拒绝分支在此不可达,理由可查证:金额取竿表正数常量(invalid 分支不成立);
  // 预检与 spend 处于同一同步块,中间仅调用 progression.purchaseRod(独立存储键,
  // 不触钱包),余额不可能在两步之间变少(insufficient 的唯一成因不成立)。
  // 若未来在两步之间引入会动余额的路径,spend 会如实拒绝并反馈 insufficient
  // (拒绝时状态原样,不会扣成负数),不会静默出账。
  const buyRodOutcome = (rodId: string): ShopBuyOutcome => {
    const rod = RODS.find(r => r.id === rodId)
    if (!rod) return 'meaningless'
    if (wallet.coins() < rod.price) return 'insufficient'
    const purchased = progression.purchaseRod(rodId)
    if (!purchased) return 'meaningless'
    if (!wallet.spend(rod.price).ok) return 'insufficient'
    core.setRodParams(purchased.params)
    hud.setProgression(progression.level(), progression.rod().name)
    return 'ok'
  }
  // 购饵 = wallet.buyBait(价格扣款 + 库存增加一体)+ 成功即自动装备(review 修复:
  // 买到即生效,效果实玩可达);目录外/非法 id 映射为无意义购买。
  // 装备切换同样经组合根回调接线 wallet.equip(装备槽一种,切换不清余量)——
  // 面板保持只读消费钱包,写操作全走回调(与购竿/购饵同款纪律)
  const equipBait = (baitId: string): void => wallet.equip(baitId)
  // 商店摊位兼收购(票 #39,spec §4.3):卖鱼回调接线 sellFishOutcome
  // (背包取出 + wallet.earn 按分值×品质倍率入账一体),面板保持只读消费背包堆叠
  const shopPanel = new ShopPanel(
    wallet,
    progression,
    buyRodOutcome,
    buyBaitOutcome(wallet),
    equipBait,
    backpack,
    sellFishOutcome(backpack, wallet),
    panelExclusion,
  )
  // 模式面板(票 #24):顶栏「模式」入口 + 选择面板(无限休闲/限时挑战 + 单局最高纪录),
  // 只读消费核心模式状态(core.phase/mode/roundActive)与限时纪录,切换走核心 setMode
  // ——垂钓中核心层同样拒绝,与入口策略(modePanelAllowed,仅待机)双保险。
  // 局毕(归零强制结算)自动回面板可再来一局;第四面板经 PanelExclusion 注册即入
  const modePanel = new ModePanel(core, timedBest, panelExclusion)
  // 背包面板(票 #40,spec §4.4):顶栏「背包」pill 开总览面板(无快捷键),
  // 渔获区(鱼种 × 品质堆叠 + 星标)+ 收藏品区(内容表 #41 填充,空区占位);
  // 鱼饵不进包——余量走钱包/顶栏徽章,本面板只读
  const backpackPanel = new BackpackPanel(backpack, panelExclusion)
  // 储物箱面板(票 #40,spec §4.4):村舍储物箱交互点 E 开两栏转移面板
  // (左背包/右储物箱,点按整堆转移);转移 = 源取出 + 目标存入一体
  // (transferBetween 接线,组合根注入回调;面板只管展示与转发)
  const storagePanel = new StoragePanel(
    backpack,
    storageBox,
    transferBetween(backpack, storageBox),
    transferBetween(storageBox, backpack),
    panelExclusion,
  )
  // 公告板面板(票 #55):河谷公告板交互点 E 开小面板——查看当前订单(鱼种 ×
  // 品质门槛 × 数量 + 酬金与持有进度)、交付(扣包 + 酬金入钱包 + 出新单一体,
  // 行内反馈沿商店 ShopBuyOutcome 风格,缺鱼/品质不足分列拒绝)
  const orderPanel = new OrderPanel(orders, backpack, deliverOrderOutcome(orders, backpack, wallet), panelExclusion)
  // 轻提示层:新收录等常规轻提示,顶部居中,不拦截游戏输入
  const toasts = new ToastLayer()
  // —— 联机(票 #71 信令配对 + 票 #72 上行半边:hello/welcome/reject + pos 上行
  // + 房主侧客人竿,spec #69 §2.1/§2.4)——
  // 信令配对(手工带外 SDP 交换)按 spec 留组合根:裸 RTCPeerConnection,
  // iceServers: [](同 LAN 只需 host/mDNS 候选,零信令依赖)+ 非 trickle
  // (等 gathering complete,1s 超时;spec §3.1 硬约束)。NetTransport 只包裹
  // 已建立的 DataChannel,不泄漏任何 WebRTC 概念;消息 = {v,type,seq,payload}
  // JSON 判别联合(src/net/protocol)。
  // 本票(#72/#73)接线:加入屏选外观(设备本地键)→ hello(版本/已有客人校验,
  // 拒绝带原因)→ welcome → 客人本地移动 30Hz pos 上行(warp 本地权威);
  // 房主侧装配客人竿(第二 CoreLoop,网络位置覆盖 + interact 绑最新位置)并
  // 起 20Hz frame 下行;客人侧消费 frame(票 #73):RemoteMirror 双快照插值
  // (~100ms,spec §2.6)渲染房主角色 + 顶栏对方区。意图执行器与 world
  // 「变更即发」归票 #74/#75;断线屏与 3s 判死归票 #77。
  const ICE_GATHER_TIMEOUT_MS = 1_000
  // 下行 frame 节拍(spec §2.6 数字基线:20Hz)
  const NET_FRAME_INTERVAL_MS = 50
  // 客人位置上行节拍(spec §2.6:30Hz;warp 的 mapId 随位置流上报)
  const NET_POS_INTERVAL_MS = 33
  // 客人动作键电平上行节拍(spec §2.6:30Hz;房主侧按电平自行推导边沿)
  const NET_INPUT_INTERVAL_MS = 33
  // reject 投递窗口:发完 reject 留一拍再拆线(reliable+ordered 上先送达再关闭)
  const NET_REJECT_CLOSE_DELAY_MS = 300

  let netPc: RTCPeerConnection | null = null
  let netTransport: NetTransport | null = null
  let netFrameTimer: ReturnType<typeof setInterval> | null = null
  let netPosTimer: ReturnType<typeof setInterval> | null = null
  let netInputTimer: ReturnType<typeof setInterval> | null = null
  let netRejectTimer: ReturnType<typeof setTimeout> | null = null
  // 房主侧客人竿(热插拔:hello 放行时装配,断开/重开时摘除,房主世界不停)
  let netHostGuest: HostGuestRod | null = null
  /** 客人侧房主快照镜像(票 #73:双快照插值 ~100ms,会话级装配/摘除) */
  let netMirror: RemoteMirror | null = null
  /** 客人侧自己的竿镜像(票 #74:frame.guest.rod 最新样本,镜像相位门禁读数) */
  let netGuestRodMirror: GuestRodMirror | null = null
  /** 客人最新位置流(30Hz;interact 查询与跨图渲染判定的组合根读数) */
  let netGuestPos: PosPayload | null = null
  /** 客人会话进行中(客人侧:已进场,移动本地权威 + 零落盘) */
  let netGuestActive = false
  /** 客人已受欢迎但未进场(垂钓/过场/面板中等待 idle 就绪,同「仅 idle」门纪律) */
  let netPendingGuestEnter = false
  /** 客人侧本地动作键电平(ticker 聚合,上行源;房主侧惰性不消费) */
  let guestHoldingLevel = false
  /** 最近一次已上行电平(变化沿比对基准) */
  let netGuestSentHolding = false
  /** 房主侧收到的客人电平(input {holding} 30Hz 最新样本;边沿推导在第二 CoreLoop 内) */
  let netGuestInputLevel = false
  let netOnSessionOpened: ((transport: NetTransport, role: NetRole) => void) | null = null

  const netEndSession = (): void => {
    if (netFrameTimer !== null) {
      clearInterval(netFrameTimer)
      netFrameTimer = null
    }
    if (netPosTimer !== null) {
      clearInterval(netPosTimer)
      netPosTimer = null
    }
    if (netInputTimer !== null) {
      clearInterval(netInputTimer)
      netInputTimer = null
    }
    if (netRejectTimer !== null) {
      clearTimeout(netRejectTimer)
      netRejectTimer = null
    }
    if (netGuestActive || netPendingGuestEnter) {
      // 客人退场:恢复本机落盘(spec §3.2 客人零落盘只在会话内生效;断开屏归 #77)
      if (netGuestActive) {
        director.exitGuestSession()
        director.setBobberOffset(0) // 单人漂位无偏移(缺省逐位一致)
      }
      netGuestActive = false
      netPendingGuestEnter = false
    }
    netHostGuest = null
    netMirror = null
    netGuestRodMirror = null
    netGuestPos = null
    guestHoldingLevel = false
    netGuestSentHolding = false
    netGuestInputLevel = false
    prevGuestPhase = 'idle'
    netTransport?.close()
    netTransport = null
    netPc?.close()
    netPc = null
  }

  /** 非 trickle 的 gathering 等待(spec §3.1):complete 沿或 1s 超时,先到先走 */
  const waitIceGathering = (pc: RTCPeerConnection): Promise<void> =>
    new Promise(resolve => {
      if (pc.iceGatheringState === 'complete') {
        resolve()
        return
      }
      const onChange = (): void => {
        if (pc.iceGatheringState !== 'complete') return
        pc.removeEventListener('icegatheringstatechange', onChange)
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(() => {
        pc.removeEventListener('icegatheringstatechange', onChange)
        resolve()
      }, ICE_GATHER_TIMEOUT_MS)
      pc.addEventListener('icegatheringstatechange', onChange)
    })

  const netWireChannel = (channel: RTCDataChannel, role: NetRole): void => {
    channel.onopen = () => {
      netTransport = new NetTransport(channel)
      netOnSessionOpened?.(netTransport, role)
    }
  }

  // 配对端口(信令细节):面板只认「产出我的码 / 接受对方的码」四个动作
  const netPorts: NetPairingPorts = {
    hostPrepare: async () => {
      netEndSession()
      const pc = new RTCPeerConnection({ iceServers: [] })
      netPc = pc
      netWireChannel(pc.createDataChannel('starryhook-net'), 'host')
      await pc.setLocalDescription(await pc.createOffer())
      await waitIceGathering(pc)
      const sdp = pc.localDescription?.sdp
      if (!sdp) throw new Error('offer sdp unavailable')
      return encodePairingCode('offer', sdp)
    },
    guestAccept: async theirCode => {
      const parsed = decodePairingCode(theirCode)
      if (!parsed || parsed.kind !== 'offer') throw new Error('not an offer code')
      netEndSession()
      const pc = new RTCPeerConnection({ iceServers: [] })
      netPc = pc
      pc.ondatachannel = ev => netWireChannel(ev.channel, 'guest')
      await pc.setRemoteDescription({ type: 'offer', sdp: parsed.sdp })
      await pc.setLocalDescription(await pc.createAnswer())
      await waitIceGathering(pc)
      const sdp = pc.localDescription?.sdp
      if (!sdp) throw new Error('answer sdp unavailable')
      return encodePairingCode('answer', sdp)
    },
    hostConnect: async theirCode => {
      const parsed = decodePairingCode(theirCode)
      if (!parsed || parsed.kind !== 'answer' || !netPc) throw new Error('not an answer code')
      await netPc.setRemoteDescription({ type: 'answer', sdp: parsed.sdp })
    },
    endSession: netEndSession,
  }

  // world 快照(票 #74 收口捕获分流相关字段:图鉴共享登记 + 客人会话包;
  // 「变更即发」的挂点暂在客人竿捕获沿,执行器与脏标单点归票 #75 收口——
  // 届时订单/双方背包/储物箱/宝箱/饵等剩余字段的接线一并归位)
  const netWorldSnapshot = (): WorldSnapshot => ({
    coins: wallet.coins(),
    collection: collection.collectedIds(),
    orders: [],
    backpack: [],
    guestBackpack: guestPack.entries().map(e => ({ id: e.fishId, quality: e.quality, count: e.count })),
    storage: [],
    guestOpenedChests: [],
    baitCounts: {},
    baitEquipped: null,
    hostLevel: progression.level(),
    hostRod: progression.rod().name,
  })

  // 联机面板(第七块互斥面板):入口「仅 idle 可开」+ panelExclusion 互斥在面板族内,
  // 不安全上下文拦截文案单源 netCopy(spec §3.5)。QR 主流程(票 #76,spec §3.3/
  // §3.4)= 默认路径:相机/解码/渲染三缝注入,web 与 Capacitor 壳同一份代码;
  // 配对码三步为回退路径(票 #71 形态保留,面板内一键互转)。
  // 外观选席(票 #72,spec §1.1/§2.4):加入屏本地先选外观(色相变体),设备本地键
  // 记住偏好(guestAppearance 单源;「客人零落档」的唯一例外,spec §3.2)
  const netPanel = new MultiplayerPanel({
    core,
    isSecure: window.isSecureContext,
    notify: text => toasts.showText(text),
    ports: netPorts,
    qr: {
      camera: new WebQrCamera(),
      decoder: new WebQrFrameDecoder(),
      renderer: drawQrCanvas,
    },
    exclusion: panelExclusion,
    appearance: {
      variants: APPEARANCE_HUES,
      hue: loadAppearanceHue(storage),
      onSelect: hue => saveAppearanceHue(storage, hue),
    },
  })

  // 顶栏对方区(票 #73,spec §4.1):色相圆点 + 对方显示名 + 会话得分 + 三态
  // 状态短签;单人整元素隐藏,对方跨场景照常显示(写回哨兵:变化才写 DOM)。
  // 显隐供给 = 会话事实(哪侧的对方对象在场),不用连接事实:房主侧客人竿
  // 装配即对方在场,客人侧首帧到达即对方在场——配对中/拒绝路径不闪空签。
  // 对方显示名口径(GLOSSARY):房主屏显「客人」、客人屏显「房主」,不读存档名。
  // 会话得分本票恒 0,垂钓票联动:房主屏读 frame 同源(客人竿得分,现恒 0),
  // 客人屏的房主得分无下行字段,恒 0。
  const GUEST_VIEW_OPPONENT_SCORE = 0
  const opponentZone = new OpponentZone()

  // 连接建立沿的会话装配(票 #72,spec §2.4 加入流程;票 #76 面板沿挂位复核):
  // 客人发 hello(选席外观 + 游戏版本)→ 房主校验(版本不符/已有客人 → reject
  // 带原因,短延后拆线)→ welcome(内嵌首个 world)→ 客人等 idle 就绪进场
  // (出生点 = 村舍出生点)→ 30Hz pos 上行。房主侧放行即装配客人竿(第二
  // CoreLoop)+ 起真实 20Hz frame(下行消费 = RemoteMirror + 顶栏对方区,票 #73);
  // #71 回显面已随票 #73 退役(会话态上屏归顶栏对方区,spec §4.1)。
  // 面板连接沿 = 会话建立沿(welcome 到达 / hello 放行两分支各挂一次),不在
  // 通道 open 沿——被 reject 的客人通道同样打开,挂 open 沿会误弹「客人已加入」。
  netOnSessionOpened = (transport, role) => {
    // 拒终会话标记(本连接闭包内):reject 送达后客人自拆会先触发房主侧
    // 对端离开沿——那是拒绝的终结,不是「客人已离开」断线演出
    let rejectSent = false
    if (role === 'guest') {
      // 加入屏选的外观偏好(设备本地键,spec §3.2「外观偏好除外」)随 hello 上行
      transport.send(netMessage('hello', { v: GAME_VERSION, appearance: { hue: loadAppearanceHue(storage) } }))
      // 房主快照镜像(票 #73,spec §2.6):20Hz frame 入缓冲,渲染时刻 = 时钟 − 100ms
      netMirror = new RemoteMirror()
      // 自己的竿镜像(票 #74):frame.guest.rod 最新样本 = 客人屏垂钓演出事实
      // 与本地门禁(垂钓锁移动/浮签/自动切水)的镜像相位读数
      netGuestRodMirror = new GuestRodMirror()
      let welcomed = false
      transport.onMessage(msg => {
        if (netTransport !== transport) return
        if (msg.type === 'reject') {
          // 拒绝带原因送达客人侧(spec §3.5 定稿文案):自拆抑制对端离开沿
          // (拒绝是会话终点,不再走「连接已断开」断线演出),回加入页可重试
          transport.close()
          netEndSession()
          netPanel.onSessionEnded()
          toasts.showText(msg.payload.reason === 'version' ? NET_COPY.rejectVersion : NET_COPY.rejectRoomFull)
          return
        }
        if (msg.type === 'welcome' && !welcomed) {
          welcomed = true
          // 会话建立沿(spec §3.3):面板收起 + toast「客人已加入」;进场门:
          // 垂钓/过场/面板中先挂起(同「仅 idle」门纪律),ticker 就绪沿进场
          netPanel.onSessionOpened('guest')
          netPendingGuestEnter = true
          return
        }
        if (msg.type === 'frame') {
          netMirror?.push(msg.payload)
          netGuestRodMirror?.push(msg.payload)
        }
      })
    } else {
      let hellos = 0
      transport.onMessage(msg => {
        if (netTransport !== transport) return
        // 位置流(30Hz):暂存最新位置(每帧 update 前覆盖;interact 查询同源)
        if (msg.type === 'pos') {
          netGuestPos = msg.payload
          netHostGuest?.applyPosition(msg.payload)
          return
        }
        // 动作键电平流(30Hz,票 #74 spec §2.2):暂存最新电平,每帧喂第二
        // CoreLoop——按下/松开边沿由核心内部按电平自行推导(同本地键鼠路径)
        if (msg.type === 'input') {
          netGuestInputLevel = msg.payload.holding
          return
        }
        if (msg.type !== 'hello') return
        // hello 幂等闩锁:同一连接的重复 hello 静默忽略;跨连接的「已有客人」
        // 由校验门以会话态裁决(第二个客人连接 → reject room-full)
        if (hellos > 0) return
        hellos++
        const decision = helloGate(msg.payload, { gameVersion: GAME_VERSION, guestJoined: netHostGuest !== null })
        if (decision.action === 'reject') {
          rejectSent = true
          transport.send(netMessage('reject', { reason: decision.reason }))
          // 留出投递窗口再拆线(自拆不算对端离开;客人先自拆触发的离开沿按
          // rejectSent 静默,不弹「客人已离开」)
          netRejectTimer = setTimeout(() => {
            netRejectTimer = null
            if (netTransport === transport) netEndSession()
          }, NET_REJECT_CLOSE_DELAY_MS)
          return
        }
        // 放行:装配客人竿(热插拔——房主世界不重启不暂停)+ 回 welcome + 起 20Hz frame
        netGuestPos = null
        netHostGuest = new HostGuestRod({
          seed,
          weather: core.weather, // 天气显式对齐房主(spec §2.1:世界只有一份天气)
          hue: msg.payload.appearance.hue,
          // interact 查询绑客人最新位置(钓位半径 24px vs 30Hz ≈2.3px/帧,无误拒);
          // holding 电平上行本票已接(spec §2.2 input 30Hz,见 netInputTimer)
          interactionSource: () => {
            if (!netGuestPos) return null
            const target = nearestInteraction(interactionsOf(netGuestPos.mapId), netGuestPos.x, netGuestPos.y)
            return target?.kind === 'spot' ? { kind: 'spot', spotMul: target.spotMul } : null
          },
        })
        // 漂位横向错开(票 #74,spec §4.2):房主机自己 −8 / 对方(客人)+8
        director.setBobberOffset(BOBBER_OFFSET_HOST)
        transport.send(netMessage('welcome', { world: netWorldSnapshot() }))
        // 会话建立沿(spec §3.3):面板收起 + 双端 toast「客人已加入」
        netPanel.onSessionOpened('host')
        netFrameTimer = setInterval(() => {
          if (netTransport !== transport) return
          // 下行快照构造(票 #73/#74,验收「客人位置不出现在下行帧」的构造侧验证):
          // host 段唯一来源 = 房主本机权威态(core + 本图 mapId + 房主竿演出面),
          // guest 段唯一来源 = 客人竿渲染态(房主侧第二 CoreLoop 视图,竿锚点
          // 语义 + 竿演出面)——客人上报的 pos 流(netGuestPos)从不进下行帧,
          // 本地权威无回显无和解(spec §2.2);消费侧同验证见 RemoteMirror/GuestRodMirror。
          const view = netHostGuest?.view
          transport.send(
            netMessage('frame', {
              host: { mapId: director.mapId, x: core.px, y: core.py, facing: core.facing },
              hostRod: rodSnapshot(core),
              guest: view ? { x: view.px, y: view.py, facing: view.facing, rod: netHostGuest!.renderState } : null,
              guestScore: netHostGuest?.score ?? 0,
            }),
          )
        }, NET_FRAME_INTERVAL_MS)
      })
    }
    // 对端离开沿(spec §2.5「断线」):两侧回未联机态;房主侧 toast 沿 spec §4.3
    // 定稿文案「客人已离开」,客人侧断线屏归票 #74,本票以「连接已断开」定稿标题兜底;
    // 拒终会话(reject 已送出)的离开沿静默——拒绝不是断线演出
    transport.onPeerLeft(() => {
      netEndSession()
      netPanel.onSessionEnded()
      if (!rejectSent) toasts.showText(role === 'host' ? '客人已离开' : '连接已断开')
    })
  }
  // 大满贯全屏演出(票 #43,spec §5.2):替代既有 toast——画布内横幅 +
  // 星芒/彩带粒子(约 2s),屏空间挂组合根 stage(场景过场遮罩之上;换图时
  // director 经 pinOnTop 按开机层序复位,演出不随场景重建被掩埋)。
  // 「集齐」状态与一辈子一次的幂等标记沿用 collection 既有
  // (collectionToasts 决策 + acknowledgeCompletion),本层只管演出本身。
  const grandSlam = new GrandSlamOverlay()
  app.stage.addChild(grandSlam.container)
  director.pinOnTop(grandSlam.container)
  let prevPhase: LoopPhase = core.phase
  // 限时局进行中边沿基准(票 #24):判定单源在 roundJustEnded(roundEdgePolicy),
  // 此处只存上一帧局标志——true→false 且模式仍限时 = 归零强制结算完成
  let prevRoundActive = core.roundActive
  // 动作键按下边沿基准(票 #36):与核心同帧消费同一 holding 信号
  let prevHolding = false
  // 音效状态基准(票 #44):脚步相位钟(跨帧积累,静止归零)与上一帧限时剩余
  // (倒计时 tick 的跨秒边沿判定需要上一帧值,同 prevPhase/prevRoundActive 姿态)
  let footstepAccum = 0
  let prevTimeRemaining = core.timeRemaining
  // 客人竿相位基准(票 #74):房主侧第二 CoreLoop 的捕获沿判定消费(同 prevPhase 姿态)
  let prevGuestPhase: LoopPhase = 'idle'

  // —— 交互点系统(票 #36,spec §2.1–2.3):物件层声明 → 触发判定 → 动作 ——
  // 解析交互点(钓位/摊位;note 等后续票 kind 不在本票解析范围);
  // 触发 = 统一 1.5 tile(radius 属性可覆盖),重叠取最近。
  // 交互点随图切换(票 #35 三图):按 mapId 惰性解析缓存,过场换图后即用新图集合。
  const interactionCache = new Map<string, ReturnType<typeof parseInteractionSpots>>()
  const interactionsOf = (mapId: MapId): ReturnType<typeof parseInteractionSpots> => {
    let list = interactionCache.get(mapId)
    if (!list) {
      const map = WORLD_MAPS[mapId]
      list = parseInteractionSpots(map.objects, map.tileWidth)
      interactionCache.set(mapId, list)
    }
    return list
  }
  // 已开面板(互斥协调器保证至多一个):面板打开时世界动作全歇、浮签全隐、移动锁死
  const openPanel = (): { close(): void } | null =>
    [collectionPanel, shopPanel, modePanel, backpackPanel, storagePanel, orderPanel, netPanel].find(p => p.isOpen()) ?? null
  // 每帧刷新的「范围内最近交互点」:交互门禁/浮签/自动切水/摊位动作四方同源,
  // 不因各自取值时机不同而打架(核心门禁在 core.update 内消费的即本帧值)
  let nearestTarget: ReturnType<typeof nearestInteraction> = null
  const anyPanelOpen = (): boolean => openPanel() !== null
  /**
   * 本机垂钓门禁相位(票 #74,spec §2.1「垂钓锁移动本地按镜像相位执行」):
   * 客人会话中 = 镜像竿相(frame.guest.rod 最新样本,垂钓权威在房主);单人/
   * 房主 = 本地核心相位。本地 UI 门禁(移动锁/浮签/触控钮签/自动切水)统一
   * 消费此读数——客人本地核心自身恒 idle,不另行判。
   */
  const rodPhase = (): LoopPhase =>
    netGuestActive && netGuestRodMirror !== null ? netGuestRodMirror.phase : core.phase
  // 移动触控(票 #78,spec §6):DOM 控件层——固定虚拟摇杆(方向分量,死区 10px/
  // 行程 44px)+ 右下动作钮(蓄力 = 按住,复用既有 holding 通道,与桌面端语义
  // 逐位一致);触摸只走控件层,画布点按无动作。浮签随最近交互点变文案
  // (interactionLabel 动作短词,与画布浮签同源),面板打开控件全隐(panelOpen
  // 挂点),摇杆位置 = 设备本地键(客人也可持久);仅触屏环境启用(pointer: coarse
  // + 首次触摸兜底),桌面输入路径逐位不变
  const touchControls = new TouchControls({
    panelOpen: anyPanelOpen,
    actionLabel: () =>
      !director.inputLocked && rodPhase() === 'idle' && nearestTarget
        ? interactionLabel(nearestTarget.kind)
        : null,
    storage,
  })
  // 交互点来源注入(核心门禁:idle 按下须最近交互点是钓位才蓄力;
  // 面板打开时来源恒 null——动作键优先关面板,同一次按下不会「关面板又开竿」;
  // 客人会话中同样恒 null(票 #72:客人不抛竿,垂钓上行归 #74))。
  // 钓位微差(票 #38):钓位物件的倍率表随来源透传,抛竿按当前钓位读取
  core.setInteractionSource(() => {
    if (anyPanelOpen() || netGuestActive) return null
    return nearestTarget?.kind === 'spot' ? { kind: 'spot', spotMul: nearestTarget.spotMul } : null
  })

  // —— 输入:鼠标/触摸 + 键盘(动作键 = E/空格/按住鼠标三等效,WASD/方向键 = 移动,ESC = 关面板) ——
  // 触屏(票 #78 spec §6):触摸只走控件层,画布点按无动作——touch 指针不再当
  // 动作键(mouseHold);桌面鼠标/触控笔按住语义逐位不变
  const keys = new Set<string>()
  let mouseHold = false

  app.canvas.addEventListener('pointerdown', e => {
    e.preventDefault()
    if (e.pointerType === 'touch') return
    mouseHold = true
  })
  window.addEventListener('pointerup', () => {
    mouseHold = false
  })
  window.addEventListener('pointercancel', () => {
    mouseHold = false
  })
  window.addEventListener('keydown', e => {
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
    keys.add(e.code)
  })
  window.addEventListener('keyup', e => {
    keys.delete(e.code)
  })
  window.addEventListener('blur', () => {
    keys.clear()
    mouseHold = false
  })
  // ESC 关面板(票 #36 spec §2.2 新增键位):与关闭钮/再按动作键同口径,幂等
  window.addEventListener('keydown', e => {
    if (e.code !== 'Escape') return
    openPanel()?.close()
  })

  app.ticker.add(tk => {
    const dt = Math.min(tk.deltaMS / 1000, 0.05) // 钳制大帧,防止切后台跳变

    // 移动方向:斜向归一(票 #34 世界像素坐标;原「x 按宽高比折算」是屏内
    // 归一化坐标的产物,迁移后废除——核心速度为世界像素/秒,合速度恒定)
    let dx = 0
    let dy = 0
    if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1
    if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1
    if (keys.has('KeyS') || keys.has('ArrowDown')) dy += 1
    if (keys.has('KeyW') || keys.has('ArrowUp')) dy -= 1
    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy)
      dx = dx / len
      dy = dy / len
    }

    // 移动触控(票 #78):控件层每帧采样——方向分量(已归一,摇杆非零时覆盖
    // 键盘合成;触屏设备本无键盘)与动作钮电平并入动作键聚合(同帧同源,
    // 蓄力/收竿/小游戏与桌面端同一 holding 通道,核心循环零改动)
    const touch = touchControls.sample()
    if (touch.dx !== 0 || touch.dy !== 0) {
      dx = touch.dx
      dy = touch.dy
    }

    // 动作键(票 #36 spec §2.2)= E ∨ 空格 ∨ 鼠标按住 ∨ 触控动作钮,同语义等效;
    // 按下边沿与核心同帧同源(同一 holding 信号),摊位开面板/关面板按意图策略走
    const holding = mouseHold || keys.has('Space') || keys.has('KeyE') || touch.holding
    const pressed = holding && !prevHolding
    prevHolding = holding
    // 客人动作键电平上行(票 #74,spec §2.2 input {holding} 30Hz):电平聚合
    // 单源在本地(与桌面端同款 holding 信号);变化沿即发——33ms 采样会吞掉
    // <33ms 的短按(小游戏「连点」),按下/松开两沿即发保证到达,电平语义不变
    // (房主侧按电平推导边沿);30Hz 心跳在 netInputTimer
    guestHoldingLevel = holding
    if (netGuestActive && netTransport !== null && holding !== netGuestSentHolding) {
      netGuestSentHolding = holding
      netTransport.send(netMessage('input', { holding }))
    }
    // 范围内最近交互点(本帧单源);面板打开时世界交互全歇(浮签全隐、无动作)。
    // 客人会话中恢复供给(票 #74,spec §2.1:浮签/触控钮签/钓位自动切水按
    // 镜像相位恢复)——但本地核心的交互来源仍恒 null(垂钓权威在房主侧客人竿),
    // 世界动作(摊位/宝箱/叙物)与会话禁开口径维持(#72,本地面板/经济归 #75)
    const panelOpen = anyPanelOpen()
    nearestTarget = panelOpen ? null : nearestInteraction(interactionsOf(director.mapId), core.px, core.py)

    // 客人垂钓锁移动(票 #74,spec §2.1):镜像竿相非 idle 时方向分量清零——
    // 移动权威在本地,锁相来自房主侧第二 CoreLoop 的渲染态(带一个 RTT,可接受)
    if (netGuestActive && rodPhase() !== 'idle') {
      dx = 0
      dy = 0
    }

    // 过场中输入锁定(票 #35):组合根停止喂输入,核心停在 idle——
    // 核心循环不感知过场;位置冻结,存档门禁同样跳过(worldDirector 内判)
    // 面板打开锁移动(spec §2.4):方向分量清零,核心侧无需感知面板
    // 脚步声地面真值(票 #44):取本帧核心循环前后的实际位移——被墙挡住/
    // 锁移动/面板开时位移 ≈ 0,脚步钟视同静止(按方向键的意图不作依据)
    const footPrevX = core.px
    const footPrevY = core.py
    if (!director.inputLocked) {
      core.update(dt, { holding, moveX: panelOpen ? 0 : dx, moveY: panelOpen ? 0 : dy })
    }
    // 脚步声(票 #44):移动中按步频触发、停止即停(相位钟纯函数,余量制)
    const step = advanceStepClock(footstepAccum, dt, Math.hypot(core.px - footPrevX, core.py - footPrevY))
    footstepAccum = step.accum
    if (step.fire) sfx.play(sfxForEvent('footstep'))
    // 限时倒计时(票 #44):最后 10 秒每秒一响;归零强制结算帧不新增音效
    // (纯函数边沿判定,上一帧剩余为基准,同 prevPhase 的跨帧姿态)
    if (countdownTick(prevTimeRemaining, core)) sfx.play(sfxForEvent('countdown'))
    prevTimeRemaining = core.timeRemaining
    // 钓上宝箱追踪器(票 #56):在 core.update 之后消费本帧核心公开态
    // (现身沿/同步累计/捕获沿结算都在追踪器内,场景图标显隐随其 active 供给)
    fishingChest.update(core, dt)

    // 房主侧客人竿(票 #72/#74,spec §2.1):先镜像房主当前竿(spec §1.1 成长
    // 只读镜像,每帧覆盖注入),再以客人上行电平推进(位置流在 onMessage 已
    // applyPosition;每帧覆盖 + 零移动 update,热插拔不暂停世界)
    if (netHostGuest) {
      netHostGuest.setRodParams(core.rodParams)
      netHostGuest.update(dt, netGuestInputLevel)
      // 客人竿捕获沿(票 #74,spec §2.3 捕获分流:结算在房主)——图鉴共享登记
      // (世界进度;大满贯/新收录演出双方同看的房主侧半边),渔获入客人会话包
      // (离场即散,#75 消费),金币无入账(现行经济捕获不入账,#39),客人捕获
      // 不给任何人加经验(不触 progression,spec §1.1)
      const gv = netHostGuest.view
      if (gv.phase === 'caught' && prevGuestPhase !== 'caught' && gv.fish) {
        const before = snapshotOf(collection, gv.fish.id)
        collection.recordCatch(gv.fish.id)
        const decision = collectionToasts(before, snapshotOf(collection, gv.fish.id))
        if (decision.newEntry) {
          toasts.show('new-entry')
          sfx.play(sfxForEvent('new-entry'))
        }
        if (decision.grandSlam) {
          grandSlam.start()
          sfx.play(sfxForEvent('grand-slam'))
          collection.acknowledgeCompletion()
        }
        guestPack.addFish(gv.fish.id, netHostGuest.caughtQuality)
        // world 变更即发(暂挂捕获沿:执行器与脏标单点归 #75,届时整体收编)
        netTransport?.send(netMessage('world', netWorldSnapshot()))
      }
      prevGuestPhase = gv.phase
    }

    // 动作键按下边沿 → 意图(关闭口径优先):关面板 / 摊位开商店 / 储物箱开转移
    // 面板 / 宝箱一次性开启 / 公告板开订单面板 / 叙事物读彩蛋;钓位蓄力抛竿不经
    // 此处——核心已按交互门禁在本帧 update 内处理。
    // 叙事物(票 #37)仅在待机响应:小游戏连按 E 是玩法操作,垂钓中不弹彩蛋
    // (与摊位「仅 idle 可开」同口径);toast 一句静态文案,零奖励、可重复查看
    // 过场中同样不响应(输入锁定的组成部分,票 #35)
    // 宝箱(票 #41)同样仅待机响应:开箱是世界动作,垂钓中不结算;已开箱
    // open() 返回 false = 不结算不弹提示(一次性判定单点在 ChestOpenedStore)
    // 客人会话中不响应(票 #72:世界动作全歇,意图上行归 #74/#75)
    if (pressed && !director.inputLocked && !netGuestActive) {
      const intent = stallPressAction(panelOpen, nearestTarget?.kind ?? null)
      if (intent === 'close-panel') openPanel()?.close()
      else if (intent === 'open-shop') shopPanel.open()
      else if (intent === 'open-storage') storagePanel.open()
      else if (intent === 'open-board') orderPanel.open()
      else if (intent === 'open-chest' && core.phase === 'idle') {
        const chestId = nearestTarget?.chestId
        if (chestId && chests.open(chestId)) {
          const def = chestDef(chestId)
          if (def) {
            grantChestLoot(def, wallet, backpack)
            toasts.showText(chestOpenToastText(def))
          }
        }
      } else if (intent === 'read-narrative' && core.phase === 'idle') {
        const narrative = nearestTarget?.text
        if (narrative) toasts.showNarrative(narrative)
      }
    }

    // 钓位走近自动切所属水域(仅垂钓门禁 idle;setWater 核心门禁保留,票 #15
    // 禁切口径零改动;水域来源 = 钓位物件 area 属性;图级兜底推导已随 #35 并入
    // (deriveWaterArea,组合根开机/换图落位时调用),此处只做钓位级精修。
    // 客人会话中按镜像相位恢复供给(票 #74):切的是本地核心水域(客人屏
    // 水色演出),不影响房主侧权威)
    if (
      !panelOpen &&
      !director.inputLocked &&
      rodPhase() === 'idle' &&
      nearestTarget?.kind === 'spot' &&
      nearestTarget.area !== undefined &&
      core.area !== nearestTarget.area
    ) {
      core.setWater(nearestTarget.area)
    }
    // 交互浮签供给(垂钓门禁 idle ∧ 无面板 ∧ 范围内有交互点):渲染层另有非
    // idle 兜底;钓位名进浮签(票 #38,spec §3:「深湾 · 抛竿」),其余 kind 沿
    // 动作短词。已开宝箱不供给浮签(票 #41):空箱外观即状态,「开启」浮签不再误导
    const chestOpened = nearestTarget?.kind === 'chest' && chests.isOpen(nearestTarget.chestId ?? '')
    const promptState =
      rodPhase() === 'idle' && nearestTarget && !chestOpened
        ? { x: nearestTarget.x, y: nearestTarget.y, label: interactionPromptText(nearestTarget) }
        : null
    // 出口接近浮签(票 #46,spec 术语「出口」):被动无键帽「东 · 河谷 →」,
    // 挂出口触发区接近判定上——非交互点(不新增 kind、不进 stallPressAction)。
    // 门禁:idle ∧ 无面板 ∧ 非过场(垂钓循环与过场中不显);有交互签则让位
    // (出口旁的路牌签优先,二者不叠加);过场中由 director 侧再兜一层底
    const warpHint =
      !panelOpen && !director.inputLocked && rodPhase() === 'idle' && !promptState
        ? warpHintAt(WORLD_MAPS[director.mapId], core.px, core.py)
        : null
    // 客人就绪进场(票 #72,spec §2.4):welcome 已到、等「idle ∧ 无面板 ∧
    // 非过场」就绪沿——出生点 = 村舍出生点(导演直落),随后起 30Hz pos/input
    // 上行(warp 本地权威:过场客户端自跑,mapId 随位置流上报)+ 漂位错开偏移
    if (netPendingGuestEnter && !panelOpen && !director.inputLocked && core.phase === 'idle') {
      netPendingGuestEnter = false
      netGuestActive = true
      director.enterGuestSession()
      // 漂位横向错开(票 #74,spec §4.2):客人机自己 +8 / 对方(房主)−8
      director.setBobberOffset(BOBBER_OFFSET_GUEST)
      if (netTransport !== null && netPosTimer === null) {
        netPosTimer = setInterval(() => {
          if (netTransport === null || !netGuestActive) return
          netTransport.send(
            netMessage('pos', { mapId: director.mapId, x: core.px, y: core.py, facing: core.facing }),
          )
        }, NET_POS_INTERVAL_MS)
      }
      if (netTransport !== null && netInputTimer === null) {
        // 动作键电平上行(spec §2.2 input {holding} 30Hz):30Hz 心跳 + ticker 内
        // 变化沿即发(见上),房主侧按电平自行推导按下/松开边沿(同本地键鼠路径)
        netInputTimer = setInterval(() => {
          if (netTransport === null || !netGuestActive) return
          netTransport.send(netMessage('input', { holding: guestHoldingLevel }))
        }, NET_INPUT_INTERVAL_MS)
      }
    }
    // 世界推进(票 #35):过场状态机、出口检测、换图落位、存档门禁、场景渲染
    // (交互浮签随场景渲染一并供给,放最后——过场完成/换图在本帧内生效;
    // 入图场景名横幅由导演在淡入完成沿起演,组合根不经手)
    // 远端对方渲染(票 #72/#73 双端同缝):房主屏 = 客人竿渲染态;客人屏 =
    // RemoteMirror 插值视图(无外观 = 原色不 tint)。同图才渲染,跨图裁决在导演。
    // 漂位横向错开(票 #74,spec §4.2):房主 −8 / 客人 +8,纯渲染层偏移
    const remoteRender =
      netHostGuest && netHostGuest.mapId !== null
        ? { mapId: netHostGuest.mapId, hue: netHostGuest.hue, bobberOffset: BOBBER_OFFSET_GUEST, view: netHostGuest.view }
        : netMirror && netMirror.mapId !== null
          ? { mapId: netMirror.mapId, hue: null, bobberOffset: BOBBER_OFFSET_HOST, view: netMirror.view }
          : null
    // 客人屏自己的视图(票 #74):本地移动 + 镜像竿相组合(垂钓演出随帧走);
    // 单人/房主缺省 = 核心本体(导演逐位不改)
    const ownView = netGuestActive && netGuestRodMirror !== null ? netGuestRodMirror.ownView(core) : undefined
    director.update(tk.lastTime / 1000, dt, promptState, warpHint, fishingChest.active, remoteRender, ownView)
    // 顶栏对方区(票 #73):联机中随对方竿相翻签;单人整元素隐藏。
    // 对方跨场景时世界不渲染(导演裁决),对方区照常显示(frame 跨图照发)。
    // 两侧供给按「对方对象在场」分流:客人竿(房主屏)/ 房主镜像首帧后(客人屏)——
    // 两对象按装配线互斥,同帧至多一侧在场
    opponentZone.update(
      netHostGuest !== null
        ? {
            hue: netHostGuest.hue,
            name: '客人',
            score: netHostGuest.score,
            status: opponentStatusText(netHostGuest.view.phase),
          }
        : netMirror && netMirror.mapId !== null
          ? {
              hue: null,
              name: '房主',
              score: GUEST_VIEW_OPPONENT_SCORE,
              status: opponentStatusText(netMirror.view.phase),
            }
          : null,
    )
    // 场景配乐(票 #54):入图沿(本帧 director.update 内)切轨后,交叉淡入淡出
    // 的双轨供给每帧透传给播放器(outgoing = 淡出旧轨,incoming = 当前轨);
    // 静音覆盖 = MuteAwareSfxPlayer.setBgm(静音即对整条通道显式停)
    const bgmMix = bgm.update(dt)
    sfx.setBgm(bgmMix.outgoing, bgmMix.incoming)
    // 近水水声(票 #44):距离 = 世界层纯函数(到最近水 cell 的矩形距离,
    // 单一来源),音量随距离淡入淡出;常驻循环走 setAmbient 通道,
    // 静音覆盖 = MuteAwareSfxPlayer.setAmbient(静音即显式停循环)
    sfx.setAmbient(sfxForEvent('ambient-water'), ambientWaterLevel(waterDistancePx(WORLD_MAPS[director.mapId], core.px, core.py)))
    // 结算捕获 → 登记进收集册与成长(两系统无耦合,核心循环自身不感知)。
    // 顺序不可换:先读捕获前快照 → 登记 → 再读快照 → 按纯函数决策弹提示
    if (core.phase === 'caught' && prevPhase !== 'caught' && core.fish) {
      const fishId = core.fish.id
      const before = snapshotOf(collection, fishId)
      collection.recordCatch(fishId)
      const decision = collectionToasts(before, snapshotOf(collection, fishId))
      if (decision.newEntry) {
        toasts.show('new-entry')
        // 与既有提示同点触发:新收录音效跟提示一起出
        sfx.play(sfxForEvent('new-entry'))
      }
      if (decision.grandSlam) {
        // 全屏演出替代既有 toast(票 #43):画布内横幅 + 粒子,约 2s;
        // 演出中重复触发由演出层幂等(start 不重入),一辈子一次由下行的
        // 持久化标记保证(重开/刷新后不再触发)
        grandSlam.start()
        // 音效(票 #44):大满贯 jingle 与演出同帧起播(#43 预留的接缝,
        // #44 落表行即通,演出层零改动)
        sfx.play(sfxForEvent('grand-slam'))
        collection.acknowledgeCompletion()
      }
      // 成长:按捕获分值登记经验(非幂等,每次都加);竿档变化 → 注入新参数
      const progress = progression.recordCatch(core.fish.score)
      if (progress.rodUnlocked) core.setRodParams(progress.rodUnlocked.params)
      // 成长反馈:升级增量喂文案纯函数(未升级 → null 不弹),顶栏即时刷新。
      // 提示走轻提示层顶部居中,不占蓄力条/绿条/进度条/底部提示的位置
      if (progress.levelsGained > 0) {
        const toastText = progressionToastText({
          levelsGained: progress.levelsGained,
          rodName: progress.rodUnlocked?.name ?? null,
          level: progression.level(),
        })
        if (toastText) toasts.showText(toastText)
        // 与升级提示同点触发
        sfx.play(sfxForEvent('level-up'))
        hud.setProgression(progression.level(), progression.rod().name)
      }
      // 经济(票 #39 有意规格变更):捕获 → 渔获入背包,不再即时入账金币
      // (「捕获即得金币」退役;金币唯一来源 = 摊位卖鱼 + 宝箱,spec §4.1——
      // 经济总量不变、时点后移)。品质由核心在结算沿 roll(独立派生种子),
      // 组合根只读转接入包;得分/XP/图鉴三路照旧,均不受品质影响。
      backpack.addFish(fishId, core.caughtQuality)
      // 钓上宝箱(票 #56):同步率达门槛 → 宝箱随渔获一并入包,掉落复用既有
      // 宝箱内容表(入账与开箱同走 grantLoot);不足则宝箱逃走,渔获照常
      // (上面已入包)。结算单点 = 追踪器捕获沿(captureOutcome 恰好判一次)
      const chestLoot = fishingChest.capturedLoot
      if (chestLoot) {
        grantLoot(chestLoot, wallet, backpack)
        toasts.showText(fishingChestToastText(chestLoot))
      }
    }
    // —— 音效:相位边沿触发(映射纯函数查表;静音时播放器空操作)——
    // 抛竿入水 = 进入 waiting 边沿;咬钩 = 进入 bite 边沿;捕获/脱钩 = 结算相位边沿。
    // idle/charging/minigame 三相位无音效,不查表
    if (core.phase !== prevPhase) {
      switch (core.phase) {
        case 'waiting':
          sfx.play(sfxForEvent('cast-splash'))
          break
        case 'bite':
          sfx.play(sfxForEvent('bite'))
          break
        case 'caught':
          sfx.play(sfxForEvent('catch'))
          break
        case 'escaped':
          sfx.play(sfxForEvent('escape'))
          break
      }
    }
    prevPhase = core.phase
    // —— 限时局结算反馈(票 #24):归零强制结算完成触发恰好一次。局毕边沿判定
    // 单源在 roundJustEnded(roundEdgePolicy,与模式面板两处消费同一份):
    // 上一帧局进行中、本帧已结束且模式仍限时。切回无限同样会置否 roundActive,
    // 但 mode 已变且 setMode 已把定格分清零——那是玩家主动放弃,不算「一局结束」,不弹。
    // 本局得分读归零定格分(roundActive 已置否,roundScore 返回定格值,不再漂移);
    // 破纪录判定源 = recordIfHigher 返回值,在定格分上恰好调用一次(严格更高才 true,
    // 持平/更低不更新),「破纪录!」只随真实破纪录追加
    if (roundJustEnded(prevRoundActive, core)) {
      const score = core.roundScore
      const recordBroken = timedBest.recordIfHigher(score)
      toasts.showText(roundSettlementText(score, recordBroken))
    }
    prevRoundActive = core.roundActive
    // 大满贯演出推进(票 #43):时长内推进横幅时间线与粒子,结束自动收场
    grandSlam.update(dt)
    // 顶栏 HUD(票 #74):客人会话中 = 本地环境 + 镜像竿相 + frame 会话得分
    // (spec §2.2 guestScore;结算文本/蓄力/咬钩提示随镜像相位走,双端同图);
    // 单人/房主 = 核心本体(结构化匹配,HudInput 与 CoreLoop 同形零适配)
    hud.update(
      netGuestActive && netGuestRodMirror !== null
        ? guestHudInput(core.env, netGuestRodMirror.rodState, netGuestRodMirror.score)
        : core,
    )
    // 经济常驻展示(票 #17 故事 2/10,review 修复):金币余额与装备饵余量上顶栏,
    // 内容变化才重写 DOM(hud 既有守卫);垂钓进行中商店不可开,饵余量由此常驻可见,
    // 耗尽(文案 null)自动隐藏。文案派生:baitBadgeText ← equippedBaitView ← 钱包
    hud.setCoins(wallet.coins())
    hud.setBaitBadge(baitBadgeText(equippedBaitView(wallet)))
    // 顶栏倒计时(票 #24):限时逐秒「1:23」,无限 null 即隐藏(切回无残留);
    // 文案变化才重写 DOM(hud 既有守卫),不逐帧刷新
    hud.setCountdown(countdownBadgeText(core.mode, core.timeRemaining))
    // 图鉴面板:入口可用性、自动收起、进度刷新(打开时核心循环照常推进)
    collectionPanel.update(core)
    // 商店面板(票 #20 → #36 摊位交互):离开待机自动收起、余额/库存/竿状态刷新(打开时游戏照常推进)
    shopPanel.update(core)
    // 模式面板(票 #24):入口可用性(仅待机)、自动收起、局毕自动回面板、当前模式与纪录刷新
    modePanel.update(core)
    // 背包面板(票 #40):入口可用性(待机/蓄力/等待)、自动收起、堆叠刷新(打开时游戏照常推进)
    backpackPanel.update(core)
    // 储物箱面板(票 #40):离开待机自动收起、两栏内容刷新(打开时游戏照常推进)
    storagePanel.update(core)
    // 公告板面板(票 #55):离开待机自动收起、当前订单与持有进度刷新
    // (打开时游戏照常推进——垂钓中可积累,交付不限时)
    orderPanel.update(core)
    // 联机面板(票 #71):入口可用性(仅 idle)、离开待机自动收起;
    // 已连接会话不受面板开合影响(收起 ≠ 断开)
    netPanel.update(core)
  })
}

main().catch(err => {
  document.body.textContent = `启动失败:${err instanceof Error ? err.message : String(err)}`
})
