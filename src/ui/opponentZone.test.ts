import { beforeEach, describe, expect, it, vi } from 'vitest'
import { opponentStatusText, OpponentZone, type OpponentZoneState } from './opponentZone'

/**
 * 顶栏对方区(票 #73,spec #69 §4.1):色相圆点 + 对方显示名 + 会话得分 +
 * 三态状态短签;单人整元素隐藏;跨图照显。
 *
 * 测试环境为 node(无 DOM),沿 multiplayerPanel.test.ts 的最小桩替身哲学——
 * 面板只消费 getElementById 的极小子集(hidden/textContent/style 写回),
 * 行为断言全部走公开缝 update(供给变化 → DOM 写回次数),不触私有字段。
 */

describe('opponentStatusText(三态状态短签,spec §4.1 竿相映射)', () => {
  it('idle → 「空闲」', () => {
    expect(opponentStatusText('idle')).toBe('空闲')
  })

  it('charging / waiting → 「垂钓中」', () => {
    expect(opponentStatusText('charging')).toBe('垂钓中')
    expect(opponentStatusText('waiting')).toBe('垂钓中')
  })

  it('bite / minigame → 「上钩!」', () => {
    expect(opponentStatusText('bite')).toBe('上钩!')
    expect(opponentStatusText('minigame')).toBe('上钩!')
  })

  it('结算瞬态(caught/escaped)不引入第四签:归「垂钓中」桶(竿仍未收)', () => {
    expect(opponentStatusText('caught')).toBe('垂钓中')
    expect(opponentStatusText('escaped')).toBe('垂钓中')
  })
})

/** 对方区用到的最小元素子集:hidden/textContent/style/classList 写回均计数(哨兵断言) */
class StubElement {
  private _hidden = false
  hiddenWrites = 0
  get hidden(): boolean {
    return this._hidden
  }
  set hidden(v: boolean) {
    this._hidden = v
    this.hiddenWrites++
  }

  private _textContent = ''
  textWrites = 0
  get textContent(): string {
    return this._textContent
  }
  set textContent(v: string) {
    this._textContent = v
    this.textWrites++
  }

  readonly style: Record<string, string> = {}
  /** classList.toggle(name, force) 调用记录(force 序列;同态重复 toggle 也计数) */
  readonly classToggles: { name: string; force: boolean }[] = []
  readonly classList = {
    toggle: (name: string, force: boolean): void => {
      this.classToggles.push({ name, force })
    },
  }
}

let byId: Map<string, StubElement>

beforeEach(() => {
  byId = new Map()
  vi.stubGlobal('document', {
    getElementById: (id: string): StubElement => {
      let el = byId.get(id)
      if (!el) {
        el = new StubElement()
        byId.set(id, el)
      }
      return el
    },
  })
})

function el(id: string): StubElement {
  return document.getElementById(id) as unknown as StubElement
}

/** 供给构造(色相/名/分/签) */
function zoneState(over: Partial<OpponentZoneState> = {}): OpponentZoneState {
  return { hue: 160, name: '客人', score: 0, status: '空闲', ...over }
}

describe('OpponentZone:顶栏对方区(票 #73,spec §4.1)', () => {
  it('单人(null):整元素隐藏;持续 null 不重写 DOM(哨兵)', () => {
    const zone = new OpponentZone()
    zone.update(null)
    expect(el('opponent-zone').hidden).toBe(true)
    const hiddenWrites = el('opponent-zone').hiddenWrites
    zone.update(null)
    zone.update(null)
    expect(el('opponent-zone').hiddenWrites).toBe(hiddenWrites)
  })

  it('联机中:整元素显示,名/分/签上屏;持续同值不重写(变化才写 DOM)', () => {
    const zone = new OpponentZone()
    zone.update(zoneState({ name: '客人', score: 0, status: '垂钓中' }))
    expect(el('opponent-zone').hidden).toBe(false)
    expect(el('opponent-name').textContent).toBe('客人')
    expect(el('opponent-score').textContent).toBe('0')
    expect(el('opponent-status').textContent).toBe('垂钓中')
    const nameWrites = el('opponent-name').textWrites
    const scoreWrites = el('opponent-score').textWrites
    const statusWrites = el('opponent-status').textWrites
    zone.update(zoneState({ name: '客人', score: 0, status: '垂钓中' }))
    expect(el('opponent-name').textWrites).toBe(nameWrites)
    expect(el('opponent-score').textWrites).toBe(scoreWrites)
    expect(el('opponent-status').textWrites).toBe(statusWrites)
  })

  it('分值/签变化才重写对应字段:得分变化不重写名', () => {
    const zone = new OpponentZone()
    zone.update(zoneState())
    const nameWrites = el('opponent-name').textWrites
    const scoreWrites = el('opponent-score').textWrites
    zone.update(zoneState({ score: 120 }))
    expect(el('opponent-score').textContent).toBe('120')
    expect(el('opponent-score').textWrites).toBe(scoreWrites + 1)
    expect(el('opponent-name').textWrites).toBe(nameWrites)
  })

  it('色相圆点:hue 上屏为外观色(CSS hsl);hue null(房主无外观)= 画布面中性令牌', () => {
    const zone = new OpponentZone()
    zone.update(zoneState({ hue: 220 }))
    expect(el('opponent-dot').style.background).toBe('hsl(220 65% 55%)')
    zone.update(zoneState({ hue: null }))
    expect(el('opponent-dot').style.background).toBe('var(--ui-canvas-text)')
  })

  it('「上钩!」挂 urgent 类(hint 同款脉冲);urgent 态变化才 toggle,同态零写', () => {
    const zone = new OpponentZone()
    // 首帧必写一次(哨兵 undefined → false;false 是合法值不能当哨兵)
    zone.update(zoneState({ status: '垂钓中' }))
    expect(el('opponent-status').classToggles).toEqual([{ name: 'urgent', force: false }])
    // 同为非 urgent 的他签:类面零写(签变化不连坐类面)
    zone.update(zoneState({ status: '空闲' }))
    expect(el('opponent-status').classToggles).toHaveLength(1)
    // 翻「上钩!」:挂类
    zone.update(zoneState({ status: '上钩!' }))
    expect(el('opponent-status').classToggles).toEqual([
      { name: 'urgent', force: false },
      { name: 'urgent', force: true },
    ])
    // 同签持续:类不重挂(写回哨兵覆盖类面)
    zone.update(zoneState({ status: '上钩!' }))
    expect(el('opponent-status').classToggles).toHaveLength(2)
    // 翻回他签:类摘除
    zone.update(zoneState({ status: '垂钓中' }))
    expect(el('opponent-status').classToggles).toEqual([
      { name: 'urgent', force: false },
      { name: 'urgent', force: true },
      { name: 'urgent', force: false },
    ])
  })

  it('隐藏 → 显示往返:先恢复显隐再写内容(跨会话残留清零)', () => {
    const zone = new OpponentZone()
    zone.update(zoneState({ name: '客人', score: 40 }))
    zone.update(null)
    zone.update(zoneState({ name: '房主', score: 0, hue: null }))
    expect(el('opponent-zone').hidden).toBe(false)
    expect(el('opponent-name').textContent).toBe('房主')
    expect(el('opponent-score').textContent).toBe('0')
    expect(el('opponent-dot').style.background).toBe('var(--ui-canvas-text)')
  })
})
