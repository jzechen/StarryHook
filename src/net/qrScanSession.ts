/**
 * 扫码会话(票 #76,spec §3.4 移动端扫码;双向 QR 主流程的相机侧缝):
 * 一路「开相机 → 节流解码 → 扫中回调并闩锁」的生命周期,相机与解码器都是
 * 注入缝(node 测试无 getUserMedia;组合根给真实现,web 与壳同一份代码)。
 *
 * 语义钉死:
 * - 懒开:首次 tick 才请求相机(权限弹窗由浏览器/壳在此时机触发);
 * - 防重:open 未决期重复 tick 不重复 open;open 成功前的 close 让位(竞态);
 * - 节流:解码按 QR_SCAN_INTERVAL_MS 间隔(约 8Hz),远低于满帧,移动端 CPU 可负;
 * - 闩锁:扫中文本交给 onText,返回 true(采纳)才自动关相机并停扫;
 *   返回 false(内容校验不通过,如非本角色的码)继续扫——内容判定归调用方,
 *   会话只管「采纳即收场」;
 * - close 幂等;从未开过也调 camera.close(防轨道泄漏);close 后 tick 无操作。
 */

/** 相机缝(组合根实现 = WebQrCamera:getUserMedia + srcObject + play) */
export interface QrCamera {
  open(video: HTMLVideoElement): Promise<void>
  close(video: HTMLVideoElement): void
}

/** 帧解码缝(组合根实现 = WebQrFrameDecoder:视频帧 → jsQR);无码/未就绪返回 null */
export interface QrFrameDecoder {
  decode(video: HTMLVideoElement): string | null
}

/** 解码节流间隔(ms):~8Hz,扫码响应与移动端 CPU 占用的折中 */
export const QR_SCAN_INTERVAL_MS = 120

export class QrScanSession {
  private opened = false
  private opening = false
  private cameraClosed = false
  private lastDecodeAt = Number.NEGATIVE_INFINITY

  constructor(
    private readonly deps: {
      camera: QrCamera
      decoder: QrFrameDecoder
      video: HTMLVideoElement
      /** 采纳判定:返回 true = 采纳(自动收相机停扫);false = 忽略,继续扫 */
      onText: (text: string) => boolean
      onError: (err: unknown) => void
      now?: () => number
    },
  ) {}

  get closed(): boolean {
    return this.cameraClosed
  }

  /** 每帧(或定时)调用:首次开相机,就绪后按节流解码;采纳即闩锁收场 */
  tick(): void {
    if (this.cameraClosed) return
    if (!this.opened) {
      if (this.opening) return
      this.opening = true
      void this.deps.camera.open(this.deps.video).then(
        () => {
          if (this.cameraClosed) return
          this.opened = true
        },
        err => {
          if (this.cameraClosed) return
          this.close()
          this.deps.onError(err)
        },
      )
      return
    }
    const now = (this.deps.now ?? (() => performance.now()))()
    if (now - this.lastDecodeAt < QR_SCAN_INTERVAL_MS) return
    this.lastDecodeAt = now
    const text = this.deps.decoder.decode(this.deps.video)
    if (text === null) return
    if (this.deps.onText(text)) this.close()
  }

  /** 收相机(幂等;扫中/面板收起/状态切换/超时共用) */
  close(): void {
    if (this.cameraClosed) return
    this.cameraClosed = true
    this.deps.camera.close(this.deps.video)
  }
}
