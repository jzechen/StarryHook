import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * 面板滚动与视口安全区契约(2026-12-11 实机缺陷五连修的回归钉):
 *
 *  - 商店/联机面板在矮视口(横屏手机 ≈ 363–412px 高)内容超高被公共壳
 *    overflow:hidden 静默裁掉,底部行不可达也无滚动——与背包/储物箱/图鉴
 *    同款 max-height + overflow-y 滚动壳,契约在此钉死;
 *  - 联机扫码视图的相机预览(.net-qr-video)宽度曾由视频固有尺寸(1280×720)
 *    反推面板宽度到 ~806px,横屏下 4:3 预览高 605px 远超视口,动作行被裁;
 *    预览须按视口高度反推宽度上限,且 object-fit:contain 保全画面可扫;
 *  - 壳层(Capacitor SystemBars)只在 meta viewport 带 viewport-fit=cover 时
 *    才以透传模式放行全屏(insets 否则以 padding 内缩 WebView,露出
 *    windowBackground 深绿边);全屏游戏必须 cover,并消费注入的
 *    --safe-area-inset-* 让顶栏/面板避开状态栏与挖孔。
 *
 * 视觉本身不入单测(观感以无头截图自查为准);此处只钉几何契约字面量,
 * 沿 themeTokens.test.ts「读 index.html 钉 CSS 契约」先例。
 */
const INDEX_URL = new URL('../../index.html', import.meta.url)
const html = readFileSync(INDEX_URL, 'utf8')

/** 取某选择器规则块(自选择器起至下一个顶层 `}`);未命中返回空串 */
function ruleBlock(selector: string): string {
  const start = html.indexOf(selector + ' {')
  if (start === -1) return ''
  const end = html.indexOf('\n      }', start)
  return html.slice(start, end === -1 ? undefined : end)
}

describe('面板滚动契约(矮视口不裁内容)', () => {
  it('商店面板带 max-height 滚动壳(与背包/储物箱/图鉴同款)', () => {
    const block = ruleBlock('#shop-panel')
    expect(block).toContain('max-height')
    expect(block).toContain('overflow-y: auto')
  })

  it('联机面板带 max-height 滚动壳(配对码三步/扫码态内容超高可滚)', () => {
    const block = ruleBlock('#net-panel')
    expect(block).toContain('max-height')
    expect(block).toContain('overflow-y: auto')
  })

  it('相机预览按视口高度反推宽度上限,保全画面(object-fit: contain)', () => {
    const block = ruleBlock('.net-qr-video')
    expect(block).toContain('max-width')
    expect(block).toContain('100vh')
    expect(block).toContain('object-fit: contain')
  })
})

describe('视口与安全区契约(壳层全屏放行)', () => {
  it('meta viewport 带 viewport-fit=cover 且禁捏合(全屏游戏;Capacitor SystemBars 以此判定透传)', () => {
    const meta = html.match(/<meta name="viewport" content="([^"]+)"/)
    expect(meta).not.toBeNull()
    expect(meta![1]).toContain('viewport-fit=cover')
    expect(meta![1]).toContain('user-scalable=no')
  })

  it('安全区令牌一处定义(--safe-*:Capacitor 注入变量 → env() 兜底 → 0)', () => {
    const rootBlock = html.slice(html.indexOf(':root'), html.indexOf('}', html.indexOf(':root')))
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(rootBlock).toContain(`--safe-${side}`)
    }
    // 消费点必须走令牌,不得各自内联 env()（一处定义纪律）
    expect(html.match(/env\(safe-area-inset/g)?.length).toBe(4)
  })

  it('顶栏/面板/toast 避开状态栏与挖孔(top = 原偏移 + --safe-top)', () => {
    expect(ruleBlock('#topbar')).toContain('var(--safe-top)')
    expect(
      ruleBlock('#mode-panel, #shop-panel, #backpack-panel, #storage-panel, #collection-panel, #order-panel, #net-panel, #settings-panel'),
    ).toContain('var(--safe-top)')
    expect(ruleBlock('#toast-layer')).toContain('var(--safe-top)')
    expect(ruleBlock('#hint')).toContain('var(--safe-bottom)')
  })
})
