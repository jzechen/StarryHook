import type { QrCamera } from './qrScanSession'

/**
 * 真实相机缝(票 #76,组合根注入;spec §3.4 移动端扫码前置验收):
 * getUserMedia 环境摄像头(后置优先;桌面回落默认相机,facingMode 是
 * 理想值非精确约束,不会因无后置而失败)+ video 挂流播放。
 * - Capacitor Android WebView:原生 onPermissionRequest 权限桥(Capacitor
 *   BridgeWebChromeClient 把 VIDEO_CAPTURE 映射为 CAMERA 运行时请求)在
 *   getUserMedia 调用时触发——manifest 须声明 android.permission.CAMERA;
 * - playsinline:iOS Safari 防视频接管全屏(iOS 细化票的既有预留)。
 * 权限拒绝/无设备 → open reject → 面板落 §3.5「相机不可用」文案。
 */
export class WebQrCamera implements QrCamera {
  async open(video: HTMLVideoElement): Promise<void> {
    const media = navigator.mediaDevices
    if (!media) throw new Error('mediaDevices unavailable')
    const stream = await media.getUserMedia({
      audio: false,
      video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
    })
    video.srcObject = stream
    video.setAttribute('playsinline', 'true')
    await video.play()
  }

  close(video: HTMLVideoElement): void {
    const stream = video.srcObject as MediaStream | null
    for (const track of stream?.getTracks() ?? []) track.stop()
    video.srcObject = null
  }
}
