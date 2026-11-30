import jsQR from 'jsqr'
import type { QrFrameDecoder } from './qrScanSession'

/**
 * 真实帧解码缝(票 #76;选型 jsQR,Apache-2.0,零运行时依赖,纯 JS 无 WASM):
 * 视频帧 → 离屏画布(最近邻,宽度档位见下)→ ImageData → jsQR。
 * 视频未就绪/无画面返回 null,由扫码会话节流重试。
 *
 * 两个实测钉死的取舍(无头 Chrome + 画布流相机,763px 的 V21 实码与 node 侧
 * 同内容缩放矩阵双验证):
 * - **降采样必须关平滑(最近邻)**:默认双线性把锐利模块边缘糊成灰阶坡,
 *   jsQR 二值化全宽不可解;最近邻同帧可解;
 * - **宽度走双档位 [min(帧宽,1024), 360]**:jsQR 的可解性对 px/模块相位
 *   非单调——同一 V21 码 360 与原生 763 可解、480/640 不可解;V33 在 420–640
 *   全灭、360 与 ≥720 可解(node 缩放矩阵实测)。单档宽度必然踩死带,
 *   双档并试(第一档未中才试第二档)覆盖两头的甜区。
 * willReadFrequently:解码每帧读回像素,提示浏览器走 CPU 侧画布路径。
 */
const DECODE_MAX_WIDTH_PX = 1024
const DECODE_FALLBACK_WIDTH_PX = 360

export class WebQrFrameDecoder implements QrFrameDecoder {
  private readonly canvas = document.createElement('canvas')
  private readonly ctx = this.canvas.getContext('2d', { willReadFrequently: true })

  decode(video: HTMLVideoElement): string | null {
    if (!this.ctx) return null
    const vw = video.videoWidth
    const vh = video.videoHeight
    if (vw === 0 || vh === 0 || video.readyState < 2) return null
    const primary = Math.min(vw, DECODE_MAX_WIDTH_PX)
    const widths = primary === DECODE_FALLBACK_WIDTH_PX ? [primary] : [primary, DECODE_FALLBACK_WIDTH_PX]
    for (const width of widths) {
      const height = Math.max(1, Math.round((vh / vw) * width))
      if (this.canvas.width !== width || this.canvas.height !== height) {
        this.canvas.width = width
        this.canvas.height = height
      }
      this.ctx.imageSmoothingEnabled = false
      this.ctx.drawImage(video, 0, 0, width, height)
      const image = this.ctx.getImageData(0, 0, width, height)
      const text = jsQR(image.data, width, height)?.data ?? null
      if (text !== null) return text
    }
    return null
  }
}
