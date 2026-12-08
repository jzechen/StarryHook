import qrcode from 'qrcode-generator'

/**
 * QR 编码与渲染(票 #76,spec #69 §3.1 + §3.3;GLOSSARY「配对码」的二维码形态):
 * 把配对码文本编成二维码模块矩阵并渲染。选型 = `qrcode-generator`(MIT,零依赖,
 * 纯 JS ~13KB gzip 前约 52K 源码,web 与 Capacitor WebView 同一份代码):
 * - typeNumber 0 = 自动版本(按体量升版,spec §3.1「单码必装,无需分块」——
 *   offer ~870B → V21/101 模块,多网卡桌面 ~2KB → V33,均远小于 V40);
 * - 纠错级别 L:spec §3.1 容量推算按 V40-L(2 953B)口径,取 L 与 spec 一致,
 *   屏对扫近距离大模块下 L 的冗余足够(报告已记录选型理由)。
 * 消费端 = 多人面板(show-offer/show-answer 两态的大码画布)与解码器(jsQR)。
 */

/** quiet zone 白边(模块数):QR 规范标准值 4,屏扫可读性的硬前提 */
export const QR_QUIET_MODULES = 4
/** 显示边长上限(px):桌面大屏不放大到离谱 */
const QR_MAX_SIDE_PX = 640
/**
 * 画布底部预留(px):状态行(8 边距 + 18 行高)+ 动作行(~38)+ 面板底边厚
 * 与内边距(16 + 12)的实测口径 + 4 取整余量。顶沿(面板头 + 标题等上方
 * chrome)不做静态预留——由调用方实测画布 getBoundingClientRect().top 传入,
 * 固定预留口径在壳内实测会把顶沿低估 ~70px,大码被视口底沿裁掉(收尾实测回归)。
 */
const QR_FOOTER_RESERVE_PX = 96

/** 二维码模块矩阵(编码产物;渲染与解码测试共用) */
export interface QrMatrix {
  readonly moduleCount: number
  isDark(row: number, col: number): boolean
}

/** 像素缓冲(RGBA,canvas 无关):测试真值与画布绘制共用同一套几何 */
export interface QrPixels {
  data: Uint8ClampedArray
  width: number
  height: number
}

/**
 * 配对码文本 → 模块矩阵;空文本/超容量返回 null(不抛错)——
 * 调用方(null)落回配对码文本路径,配对面板永不因编码失败崩。
 */
export function qrMatrix(text: string): QrMatrix | null {
  if (text === '') return null
  try {
    const qr = qrcode(0, 'L')
    qr.addData(text)
    qr.make()
    return { moduleCount: qr.getModuleCount(), isDark: (row, col) => qr.isDark(row, col) }
  } catch {
    return null
  }
}

/** 模块像素尺寸:cell 取整保证模块边缘清晰,极小边长仍保 2px 下限 */
export function qrCellSize(moduleCount: number, sidePx: number): number {
  return Math.max(2, Math.floor(sidePx / (moduleCount + 2 * QR_QUIET_MODULES)))
}

/**
 * 配对码文本 → RGBA 缓冲(白底黑模块,quiet zone 4 模块)。
 * 无 DOM 依赖:单测的 round-trip(jsQR 实解)与画布绘制共用同一套几何。
 */
export function qrPixels(text: string, cell: number): QrPixels | null {
  const matrix = qrMatrix(text)
  if (!matrix) return null
  const count = matrix.moduleCount + 2 * QR_QUIET_MODULES
  const side = count * cell
  const data = new Uint8ClampedArray(side * side * 4).fill(255)
  for (let row = 0; row < matrix.moduleCount; row++) {
    for (let col = 0; col < matrix.moduleCount; col++) {
      if (!matrix.isDark(row, col)) continue
      for (let dy = 0; dy < cell; dy++) {
        const line = ((row + QR_QUIET_MODULES) * cell + dy) * side + (col + QR_QUIET_MODULES) * cell
        for (let dx = 0; dx < cell; dx++) {
          const px = (line + dx) * 4
          data[px] = 0
          data[px + 1] = 0
          data[px + 2] = 0
          data[px + 3] = 255
        }
      }
    }
  }
  return { data, width: side, height: side }
}

/**
 * 二维码显示边长策略(≥屏宽 70%,quiet zone 由渲染层叠加):
 * - 竖屏(web):70% 屏宽可整块放下,取宽度口径;
 * - 横屏壳(Android 锁定 landscape):70% 屏宽的方块物理放不下(> 屏高),
 *   绑定约束转为可用高度(视口高 − 画布顶沿实测 − 底部预留),吃满为止——
 *   验收锚 = 可扫,规格注记见票面报告;
 * - 贴合优先于裁切:可用高不足时不保下限(撑爆视口的码整码不可扫,裁切比
 *   缩小更不可扫);上限只钳桌面大屏。
 */
export function qrDisplaySizePx(viewportW: number, viewportH: number, canvasTopPx: number): number {
  const byWidth = viewportW * 0.7
  const byHeight = viewportH - canvasTopPx - QR_FOOTER_RESERVE_PX
  return Math.round(Math.min(QR_MAX_SIDE_PX, byWidth, byHeight))
}

/** 画布渲染(浏览器侧):失败(超容量等)返回 false,画布保持空白,调用方落回文本路径 */
export function drawQrCanvas(canvas: HTMLCanvasElement, text: string, sidePx: number): boolean {
  const matrix = qrMatrix(text)
  if (!matrix) return false
  const cell = qrCellSize(matrix.moduleCount, sidePx)
  const side = (matrix.moduleCount + 2 * QR_QUIET_MODULES) * cell
  canvas.width = side
  canvas.height = side
  // 显示尺寸 = 策略边长(≥屏宽 70%),绘制分辨率 = cell 整数倍;像素风放大由
  // CSS image-rendering: pixelated 保边缘锐利(双线性会把模块糊花,相机不可读)
  canvas.style.width = `${sidePx}px`
  canvas.style.height = `${sidePx}px`
  const ctx = canvas.getContext('2d')
  if (!ctx) return false
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, side, side)
  ctx.fillStyle = '#000'
  for (let row = 0; row < matrix.moduleCount; row++) {
    for (let col = 0; col < matrix.moduleCount; col++) {
      if (!matrix.isDark(row, col)) continue
      ctx.fillRect((col + QR_QUIET_MODULES) * cell, (row + QR_QUIET_MODULES) * cell, cell, cell)
    }
  }
  return true
}

