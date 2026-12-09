import { describe, expect, it } from 'vitest'
import jsQR from 'jsqr'
import { encodePairingCode } from './pairingCode'
import { QR_QUIET_MODULES, qrCellSize, qrDisplaySizePx, qrMatrix, qrPixels } from './qrRender'

/**
 * QR 编码与渲染(票 #76,spec §3.1「单码必装」+ §3.3 大码要求):
 * 独立真值 = jsQR 对产物缓冲的实解(round-trip)——编码器/渲染器的约定
 * (黑底白块方向、quiet zone、cell 取整)只要有一条不成立,解码即失败。
 */

/** 真实体量的配对码样本:spec §3.1 实测 offer SDP ~587B → 码体量 ~870 字符 */
const REALISTIC_OFFER = encodePairingCode('offer', `v=0\r\no=- ${'x'.repeat(560)}\r\n`)

function decodeBuffer(pixels: { data: Uint8ClampedArray; width: number; height: number }): string | null {
  return jsQR(pixels.data, pixels.width, pixels.height)?.data ?? null
}

describe('QR 编码(qrcode-generator,EC L 按 spec §3.1 容量口径)', () => {
  it('正常文本 → 方形模块矩阵,两次调用逐位一致(确定性)', () => {
    const a = qrMatrix(REALISTIC_OFFER)
    const b = qrMatrix(REALISTIC_OFFER)
    expect(a).not.toBeNull()
    expect(b).not.toBeNull()
    expect(a!.moduleCount).toBe(b!.moduleCount)
    expect(a!.moduleCount).toBeGreaterThanOrEqual(21)
    expect(a!.moduleCount).toBeLessThanOrEqual(177)
    for (let row = 0; row < a!.moduleCount; row++) {
      for (let col = 0; col < a!.moduleCount; col++) {
        expect(a!.isDark(row, col)).toBe(b!.isDark(row, col))
      }
    }
  })

  it('超出容量的文本 → null(不抛错,调用方落回配对码文本路径)', () => {
    expect(qrMatrix('x'.repeat(4000))).toBeNull()
  })

  it('空文本 → null', () => {
    expect(qrMatrix('')).toBeNull()
  })
})

describe('渲染缓冲(quiet zone 白边 + 模块取整,round-trip 独立真值)', () => {
  it('真实体量配对码:缓冲可被 jsQR 解回原文(单码必装)', () => {
    const pixels = qrPixels(REALISTIC_OFFER, 3)
    expect(pixels).not.toBeNull()
    expect(decodeBuffer(pixels!)).toBe(REALISTIC_OFFER)
  })

  it('quiet zone = 4 模块(标准):缓冲边长 = cell × (模块数 + 2×quiet)', () => {
    const matrix = qrMatrix(REALISTIC_OFFER)!
    const pixels = qrPixels(REALISTIC_OFFER, 3)!
    expect(pixels.width).toBe(3 * (matrix.moduleCount + 2 * QR_QUIET_MODULES))
    expect(pixels.height).toBe(pixels.width)
    // 四角为 quiet zone 白
    expect(pixels.data[0]).toBe(255)
    expect(pixels.data[pixels.data.length - 1]).toBe(255)
  })

  it('大体量(多网卡桌面 ~2KB 码)同样单码可解', () => {
    const big = encodePairingCode('answer', `v=0\r\n${'y'.repeat(2000)}`)
    const pixels = qrPixels(big, 3)
    expect(pixels).not.toBeNull()
    expect(decodeBuffer(pixels!)).toBe(big)
  })

  it('超容量文本的缓冲 → null', () => {
    expect(qrPixels('x'.repeat(4000), 3)).toBeNull()
  })
})

describe('cell 取整(模块清晰度:cell ≥ 2,边长按 cell 整数倍)', () => {
  it('cell = max(2, floor(sidePx / (模块数 + 2×quiet)))', () => {
    expect(qrCellSize(101, 300)).toBe(2) // floor(300/109) = 2
    expect(qrCellSize(101, 1200)).toBe(11) // floor(1200/109) = 11
    expect(qrCellSize(101, 5)).toBe(2) // 下限 2,极小边长仍可渲染
  })
})

describe('显示边长策略(≥屏宽 70%;画布顶沿实测 + 底部预留,贴合优先于裁切)', () => {
  // 竖屏 web:70% 屏宽锚(spec §3.3)不受顶沿影响(高度富余)
  it('竖屏 360×800(顶沿 64):70% 屏宽 = 252', () => {
    expect(qrDisplaySizePx(360, 800, 64)).toBe(252)
  })

  // 横屏壳(Android 锁定 landscape,视口 914×363 实测):海报壳压顶沿后仍受高度约束
  it('横屏壳 914×363(海报壳顶沿 64):吃满可用高 203,画布底 + 状态行不越视口', () => {
    expect(qrDisplaySizePx(914, 363, 64)).toBe(203)
  })

  // 收尾实测回归:固定预留 128 的旧口径在壳内把画布顶沿算到 198,码被视口裁掉 70px
  // (模拟器实测)——顶沿必须实测传入,矮视口下宁可小也不裁
  it('顶沿 198 的矮视口:可用高只剩 69,贴合输出 69(不再保 160 下限越界)', () => {
    expect(qrDisplaySizePx(914, 363, 198)).toBe(69)
  })

  it('桌面 1920×1080(顶沿 64):钳制上限 640,不放大到离谱', () => {
    expect(qrDisplaySizePx(1920, 1080, 64)).toBe(640)
  })

  it('桌面矮窗 1280×600(顶沿 64):受高度约束 440,不再越界裁切', () => {
    expect(qrDisplaySizePx(1280, 600, 64)).toBe(440)
  })

  it('极小视口:可用高尽也如实输出(贴合优先于裁切)', () => {
    expect(qrDisplaySizePx(200, 200, 64)).toBe(40)
  })
})
