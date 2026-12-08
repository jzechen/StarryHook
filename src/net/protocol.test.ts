import { describe, expect, expectTypeOf, it } from 'vitest'
import packageJson from '../../package.json'
import type { Facing, LoopPhase } from '../core/types'
import {
  GAME_VERSION,
  NET_PROTOCOL_VERSION,
  decodeNetMessage,
  netMessage,
  type FrameMessage,
  type FramePayload,
  type HelloMessage,
  type InputMessage,
  type IntentMessage,
  type EventMessage,
  type PosMessage,
  type RejectMessage,
  type RenderPos,
  type RodRenderState,
  type WelcomeMessage,
  type WorldMessage,
} from './protocol'

/**
 * 协议编解码(票 #71,spec #69 §2.2):消息 = `{v, type, seq, payload}` JSON
 * 判别联合,消息目录全型 round-trip;decode 是网络入口的唯一信任边界——
 * 非法输入一律 null 丢弃,不抛错(局域网内也只信结构化校验过的消息)。
 */

/** 合法竿渲染态样本(帧载荷的垂钓演出面;decode 坏样本由 spread 局部破坏) */
function rod(phase: LoopPhase): RodRenderState {
  return {
    phase,
    power: 0.5,
    bobberDist: 0.5,
    castX: 408,
    castY: 248,
    fishId: null,
    mg: null,
    rodParams: { height: 0.28, vUp: 1.4, vDown: 1.15, response: 15, tapBoost: 0.55, bounce: 0.3 },
    caughtQuality: 'normal',
  }
}

/** 每个消息型一个合法样本(消息目录全型,spec §2.2 上行四 + 下行五) */
const SAMPLES: { name: string; msg: ReturnType<typeof netMessage> }[] = [
  {
    name: 'hello(上行:加入握手)',
    msg: netMessage('hello', { v: '0.1.0', appearance: { hue: 160 } }),
  },
  {
    name: 'pos(上行:30Hz 位置流)',
    msg: netMessage('pos', { mapId: 'village', x: 120.5, y: 208, facing: 'down' }),
  },
  {
    name: 'input(上行:动作键电平)',
    msg: netMessage('input', { holding: true }),
  },
  {
    name: 'intent(上行:世界意图,带参数)',
    msg: netMessage('intent', { kind: 'sell-fish', data: { fishId: 'xiaobaitiao', quality: 'silver', count: 2 } }),
  },
  {
    name: 'frame(下行:20Hz 渲染帧)',
    msg: netMessage('frame', {
      host: { mapId: 'river', x: 500, y: 232, facing: 'left' },
      hostRod: {
        phase: 'waiting',
        power: 0.5,
        bobberDist: 0.5,
        castX: 500,
        castY: 232,
        fishId: null,
        mg: null,
        rodParams: { height: 0.28, vUp: 1.4, vDown: 1.15, response: 15, tapBoost: 0.55, bounce: 0.3 },
        caughtQuality: 'normal',
      },
      guest: {
        x: 480,
        y: 232,
        facing: 'right',
        rod: {
          phase: 'minigame',
          power: 0.8,
          bobberDist: 0.8,
          castX: 408,
          castY: 248,
          fishId: 'xiaobaitiao',
          mg: { barY: 0.4, fishY: 0.55, progress: 0.6 },
          rodParams: { height: 0.3, vUp: 1.5, vDown: 1.22, response: 16, tapBoost: 0.58, bounce: 0.28 },
          caughtQuality: 'silver',
        },
      },
      guestScore: 120,
    }),
  },
  {
    name: 'frame(客人未进场:guest 可为 null)',
    msg: netMessage('frame', {
      host: { mapId: 'village', x: 88, y: 208, facing: 'down' },
      hostRod: {
        phase: 'charging',
        power: 0.25,
        bobberDist: 0,
        castX: 88,
        castY: 208,
        fishId: null,
        mg: null,
        rodParams: { height: 0.28, vUp: 1.4, vDown: 1.15, response: 15, tapBoost: 0.55, bounce: 0.3 },
        caughtQuality: 'normal',
      },
      guest: null,
      guestScore: 0,
    }),
  },
  {
    name: 'world(下行:变更即发 + hello 全量)',
    msg: netMessage('world', {
      coins: 30,
      collection: ['xiaobaitiao'],
      orders: [{ fishId: 'xiaobaitiao', minQuality: 'normal', count: 3 }],
      backpack: [{ id: 'xiaobaitiao', quality: 'silver', count: 2 }],
      guestBackpack: [{ id: 'qiqiuHetun', quality: 'gold', count: 1 }],
      storage: [],
      guestOpenedChests: ['village-hedge'],
      baitCounts: { xianger: 5 },
      baitEquipped: 'xianger',
      hostLevel: 3,
      hostRod: '碳竿',
      hostRodUnlocked: ['zhugan', 'tangan'],
      weather: 'rain',
    }),
  },
  {
    name: 'event(下行:一次性演出,audience self|both)',
    msg: netMessage('event', { audience: 'both', kind: 'toast', data: { text: '客人已加入' } }),
  },
  {
    name: 'welcome(下行:内嵌首个 world)',
    msg: netMessage('welcome', {
      world: {
        coins: 0,
        collection: [],
        orders: [{ fishId: 'xiaobaitiao', minQuality: 'normal', count: 3 }],
        backpack: [],
        guestBackpack: [],
        storage: [],
        guestOpenedChests: [],
        baitCounts: {},
        baitEquipped: null,
        hostLevel: 1,
        hostRod: '竹竿',
        hostRodUnlocked: ['zhugan'],
        weather: 'sunny',
      },
    }),
  },
  {
    name: 'reject(下行:版本不符/已有客人)',
    msg: netMessage('reject', { reason: 'version' }),
  },
  {
    name: 'reject(已有客人)',
    msg: netMessage('reject', { reason: 'room-full' }),
  },
]

describe('协议编解码 round-trip(票 #71:消息目录全型)', () => {
  for (const sample of SAMPLES) {
    it(`${sample.name}:encode → decode 深相等`, () => {
      const json = JSON.parse(JSON.stringify(sample.msg))
      expect(json.v).toBe(NET_PROTOCOL_VERSION)
      const decoded = decodeNetMessage(JSON.stringify(sample.msg))
      expect(decoded).not.toBeNull()
      expect(decoded).toStrictEqual(sample.msg)
    })
  }

  it('连续 send 的 seq 由发送侧递增,编解码保序不串号', () => {
    // 模拟传输层 stamping(NetTransport 语义,见 netTransport.test):
    // 编码前覆盖 seq,解码后读回
    const first = { ...SAMPLES[0]!.msg, seq: 7 }
    const decoded = decodeNetMessage(JSON.stringify(first))
    expect(decoded?.seq).toBe(7)
  })
})

describe('协议 decode 信任边界(非法输入一律 null,不抛错)', () => {
  it('非 JSON / 非 / 缺字段 / 错版本 / 未知 type / 非法 seq 全部 null', () => {
    expect(decodeNetMessage('not json at all')).toBeNull()
    expect(decodeNetMessage('')).toBeNull()
    expect(decodeNetMessage('null')).toBeNull()
    expect(decodeNetMessage('42')).toBeNull()
    expect(decodeNetMessage('"hello"')).toBeNull()
    expect(decodeNetMessage('[]')).toBeNull()
    // 缺 payload / seq / type / v
    expect(decodeNetMessage(JSON.stringify({ v: 1, type: 'hello', payload: {} }))).toBeNull()
    expect(decodeNetMessage(JSON.stringify({ v: 1, type: 'hello', seq: 0 }))).toBeNull()
    expect(decodeNetMessage(JSON.stringify({ v: 1, seq: 0, payload: {} }))).toBeNull()
    expect(decodeNetMessage(JSON.stringify({ type: 'hello', seq: 0, payload: {} }))).toBeNull()
    // 目录外 type
    expect(decodeNetMessage(JSON.stringify({ v: 1, type: 'cheat', seq: 0, payload: {} }))).toBeNull()
    // 协议版本不符(升级后旧消息直接丢弃;游戏版本不符是 reject 语义,归 #72)
    const wrongVersion = JSON.parse(JSON.stringify(SAMPLES[0]!.msg))
    wrongVersion.v = NET_PROTOCOL_VERSION + 1
    expect(decodeNetMessage(JSON.stringify(wrongVersion))).toBeNull()
    // seq 非法:负数 / 非整数
    const badSeq = JSON.parse(JSON.stringify(SAMPLES[0]!.msg))
    badSeq.seq = -1
    expect(decodeNetMessage(JSON.stringify(badSeq))).toBeNull()
    const fracSeq = JSON.parse(JSON.stringify(SAMPLES[0]!.msg))
    fracSeq.seq = 1.5
    expect(decodeNetMessage(JSON.stringify(fracSeq))).toBeNull()
  })

  it('payload 形状按型校验(逐型各一条坏样本)', () => {
    const bad = (payload: unknown): string => JSON.stringify({ v: 1, type: 'x', seq: 0, payload })
    const wrap = (type: string, payload: unknown): string =>
      bad(payload).replace('"type":"x"', `"type":"${type}"`)

    // hello:缺外观 / hue 非数
    expect(decodeNetMessage(wrap('hello', { v: '0.1.0' }))).toBeNull()
    expect(decodeNetMessage(wrap('hello', { v: '0.1.0', appearance: { hue: 'red' } }))).toBeNull()
    // pos:缺朝向 / 坐标非数
    expect(decodeNetMessage(wrap('pos', { mapId: 'village', x: 1, y: 2 }))).toBeNull()
    expect(decodeNetMessage(wrap('pos', { mapId: 'village', x: 'a', y: 2, facing: 'down' }))).toBeNull()
    // input:holding 非布尔
    expect(decodeNetMessage(wrap('input', { holding: 1 }))).toBeNull()
    // intent:kind 空 / data 缺
    expect(decodeNetMessage(wrap('intent', { kind: '', data: {} }))).toBeNull()
    expect(decodeNetMessage(wrap('intent', { kind: 'sell-fish' }))).toBeNull()
    // frame:host 缺 / hostRod 缺 / hostRod.rodParams 畸形 / guest.rod 畸形 /
    // mg 非法 / 品质目录外 / guest 既非 null 也非对象
    expect(decodeNetMessage(wrap('frame', { guest: null, guestScore: 0 }))).toBeNull()
    expect(
      decodeNetMessage(
        wrap('frame', {
          host: { mapId: 'village', x: 1, y: 2, facing: 'down' },
          guest: null,
          guestScore: 0,
        }),
      ),
    ).toBeNull()
    expect(
      decodeNetMessage(
        wrap('frame', {
          host: { mapId: 'village', x: 1, y: 2, facing: 'down' },
          hostRod: rod('charging'),
          guest: 3,
          guestScore: 0,
        }),
      ),
    ).toBeNull()
    expect(
      decodeNetMessage(
        wrap('frame', {
          host: { mapId: 'village', x: 1, y: 2, facing: 'down' },
          hostRod: { ...rod('idle'), phase: 'fishing' },
          guest: null,
          guestScore: 0,
        }),
      ),
    ).toBeNull()
    expect(
      decodeNetMessage(
        wrap('frame', {
          host: { mapId: 'village', x: 1, y: 2, facing: 'down' },
          hostRod: { ...rod('idle'), rodParams: { ...rod('idle').rodParams, height: 'tall' } },
          guest: null,
          guestScore: 0,
        }),
      ),
    ).toBeNull()
    expect(
      decodeNetMessage(
        wrap('frame', {
          host: { mapId: 'village', x: 1, y: 2, facing: 'down' },
          hostRod: { ...rod('idle'), caughtQuality: 'diamond' },
          guest: null,
          guestScore: 0,
        }),
      ),
    ).toBeNull()
    expect(
      decodeNetMessage(
        wrap('frame', {
          host: { mapId: 'village', x: 1, y: 2, facing: 'down' },
          hostRod: rod('idle'),
          guest: { x: 1, y: 2, facing: 'down', rod: { ...rod('idle'), mg: { barY: 'low', fishY: 0.5, progress: 0.5 } } },
          guestScore: 0,
        }),
      ),
    ).toBeNull()
    // world:缺金币段
    expect(decodeNetMessage(wrap('world', {}))).toBeNull()
    // world(#75 字段级定稿):订单元素形状不对 / 天气目录外 / 缺竿可用性全集
    const goodWorld = {
      coins: 0,
      collection: [],
      orders: [{ fishId: 'xiaobaitiao', minQuality: 'normal', count: 3 }],
      backpack: [],
      guestBackpack: [],
      storage: [],
      guestOpenedChests: [],
      baitCounts: {},
      baitEquipped: null,
      hostLevel: 1,
      hostRod: '竹竿',
      hostRodUnlocked: ['zhugan'],
      weather: 'sunny',
    }
    expect(decodeNetMessage(wrap('world', { ...goodWorld, orders: [{ id: 'x' }] }))).toBeNull()
    expect(decodeNetMessage(wrap('world', { ...goodWorld, weather: 'storm' }))).toBeNull()
    expect(decodeNetMessage(wrap('world', { ...goodWorld, hostRodUnlocked: 'zhugan' }))).toBeNull()
    // welcome:缺 world
    expect(decodeNetMessage(wrap('welcome', {}))).toBeNull()
    // event:audience 目录外
    expect(decodeNetMessage(wrap('event', { audience: 'all', kind: 'toast' }))).toBeNull()
    // reject:reason 目录外
    expect(decodeNetMessage(wrap('reject', { reason: 'whatever' }))).toBeNull()
  })
})

describe('netMessage 工厂', () => {
  it('填 v 与缺省 seq,载荷原样', () => {
    const msg = netMessage('input', { holding: false }) as InputMessage
    expect(msg.v).toBe(NET_PROTOCOL_VERSION)
    expect(msg.seq).toBe(0)
    expect(msg.payload).toStrictEqual({ holding: false })
  })
})

// —— 类型层面守卫(编译期契约,运行期只断言可赋值) ——
describe('消息判别联合类型(目录逐型可区分)', () => {
  it('九个 type 各自独立可窄化', () => {
    const samples: [
      HelloMessage | PosMessage | InputMessage | IntentMessage | FrameMessage | WorldMessage | EventMessage | WelcomeMessage | RejectMessage,
      string,
    ][] = SAMPLES.map(s => [s.msg as never, s.msg.type])
    for (const [msg, type] of samples) {
      expect(msg.type).toBe(type)
    }
  })

  it('frame 载荷形状钉死(票 #74,spec §2.2):客人位置无回显字段', () => {
    // 验收「客人位置不出现在下行帧」的协议侧验证:载荷恰为 房主渲染态 +
    // 房主竿渲染态(垂钓演出面,票 #74 扩)+ 客人竿渲染态(房主侧竿锚点语义,
    // 非客人自身位置)+ 客人会话得分 四字段——没有供和解用的客人自身位置
    // 回显位。形状将来任何增删(含误加 guestPos 类回显字段)在此失去逐字
    // 匹配即编译失败,样本须同改。
    expectTypeOf<FramePayload>().toEqualTypeOf<{
      host: RenderPos
      hostRod: RodRenderState
      guest: { x: number; y: number; facing: Facing; rod: RodRenderState } | null
      guestScore: number
    }>()
  })
})

describe('游戏版本单源(票 #72:hello 载荷 v 的校验源,不再内联在组合根)', () => {
  it('GAME_VERSION 与 package.json version 一致(构建身份单一来源)', () => {
    expect(GAME_VERSION).toBe(packageJson.version)
  })
})
