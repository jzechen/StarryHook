import { describe, expect, it, vi } from 'vitest'
import { QR_SCAN_INTERVAL_MS, QrScanSession, type QrCamera, type QrFrameDecoder } from './qrScanSession'

/**
 * 扫码会话(票 #76,spec §3.4):相机生命周期 + 节流解码 + 扫中闩锁。
 * 相机/解码器是注入缝(node 测试无 getUserMedia);行为断言全走公开缝
 * (tick/close/onText/onError),不触内部字段。
 */

class StubCamera implements QrCamera {
  openCalls = 0
  closeCalls = 0
  private resolve: (() => void) | null = null
  constructor(private fail = false, private hangOpen = false) {}
  open(): Promise<void> {
    this.openCalls++
    if (this.hangOpen) return new Promise(resolve => (this.resolve = resolve))
    if (this.fail) return Promise.reject(new Error('NotAllowedError'))
    return Promise.resolve()
  }
  close(): void {
    this.closeCalls++
  }
  flushOpen(): void {
    this.resolve?.()
    this.resolve = null
  }
}

class StubDecoder implements QrFrameDecoder {
  calls = 0
  constructor(private results: (string | null)[] = []) {}
  decode(): string | null {
    this.calls++
    return this.results.length > 0 ? (this.results.shift() ?? null) : null
  }
}

function makeSession(
  camera: StubCamera,
  decoder: StubDecoder,
  opts: { onText?: (t: string) => boolean; onError?: (e: unknown) => void; now?: () => number } = {},
): QrScanSession {
  return new QrScanSession({
    camera,
    decoder,
    video: {} as HTMLVideoElement,
    onText: opts.onText ?? (() => true),
    onError: opts.onError ?? (() => {}),
    now: opts.now ?? (() => 0),
  })
}

describe('相机生命周期(懒开 + 竞态防重)', () => {
  it('首次 tick 才开相机;open 未决期重复 tick 不重复 open', async () => {
    const camera = new StubCamera(false, true)
    const session = makeSession(camera, new StubDecoder())
    session.tick()
    session.tick()
    session.tick()
    expect(camera.openCalls).toBe(1)
    camera.flushOpen()
    await Promise.resolve()
  })

  it('open 失败:onError 恰好一次,会话关闭(不再解码、相机已关)', async () => {
    const camera = new StubCamera(true)
    const decoder = new StubDecoder()
    const onError = vi.fn()
    const session = makeSession(camera, decoder, { onError })
    session.tick()
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1))
    expect(session.closed).toBe(true)
    expect(camera.closeCalls).toBe(1)
    session.tick()
    expect(decoder.calls).toBe(0)
    expect(onError).toHaveBeenCalledTimes(1)
  })

  it('open 成功前的 close:打开回调让位,不进入就绪态', async () => {
    const camera = new StubCamera(false, true)
    const decoder = new StubDecoder()
    const session = makeSession(camera, decoder)
    session.tick()
    session.close()
    camera.flushOpen()
    await Promise.resolve()
    session.tick()
    expect(decoder.calls).toBe(0)
  })
})

describe('节流解码与扫中闩锁', () => {
  it('就绪后 tick 解码:同一时刻窗内只 decode 一次(QR_SCAN_INTERVAL_MS 节流)', async () => {
    let now = 100
    const decoder = new StubDecoder()
    const session = makeSession(new StubCamera(), decoder, { now: () => now })
    session.tick() // 开相机
    await Promise.resolve() // open 的微任务回调(就绪)
    session.tick() // 首次解码
    expect(decoder.calls).toBe(1)
    now += QR_SCAN_INTERVAL_MS - 1
    session.tick()
    expect(decoder.calls).toBe(1)
    now += 1
    session.tick()
    expect(decoder.calls).toBe(2)
  })

  it('decode 命中文本:onText 恰好一次 + 自动收相机(扫中即闩锁)', async () => {
    const camera = new StubCamera()
    const onText = vi.fn(() => true)
    const decoder = new StubDecoder(['FOUND'])
    const session = makeSession(camera, decoder, { onText })
    session.tick()
    await Promise.resolve()
    session.tick()
    await vi.waitFor(() => expect(onText).toHaveBeenCalledWith('FOUND'))
    expect(onText).toHaveBeenCalledTimes(1)
    expect(session.closed).toBe(true)
    expect(camera.closeCalls).toBe(1)
    session.tick()
    expect(decoder.calls).toBe(1) // 闩锁后不再解码
  })

  it('decode 未命中(null):继续扫,不出回调不关闭', () => {
    const camera = new StubCamera()
    const onText = vi.fn(() => true)
    const decoder = new StubDecoder([null, null])
    const session = makeSession(camera, decoder, { onText })
    session.tick()
    session.tick()
    session.tick()
    expect(onText).not.toHaveBeenCalled()
    expect(session.closed).toBe(false)
    expect(camera.closeCalls).toBe(0)
  })

  it('onText 返回 false(内容校验不通过):不收相机,继续扫', async () => {
    const camera = new StubCamera()
    const onText = vi.fn(() => false)
    const decoder = new StubDecoder(['GARBAGE'])
    const session = makeSession(camera, decoder, { onText })
    session.tick()
    await Promise.resolve()
    session.tick()
    await vi.waitFor(() => expect(onText).toHaveBeenCalledWith('GARBAGE'))
    expect(session.closed).toBe(false)
    expect(camera.closeCalls).toBe(0)
  })
})

describe('close(收起/超时/扫中共用,幂等 + 防泄漏)', () => {
  it('close 幂等:camera.close 恰好一次;close 后 tick 无操作', () => {
    const camera = new StubCamera()
    const decoder = new StubDecoder(['FOUND'])
    const session = makeSession(camera, decoder)
    session.tick()
    session.close()
    session.close()
    expect(camera.closeCalls).toBe(1)
    const calls = decoder.calls
    session.tick()
    expect(decoder.calls).toBe(calls)
  })

  it('从未开过相机也 close:camera.close 仍被调用(防轨道泄漏)', () => {
    const camera = new StubCamera()
    const session = makeSession(camera, new StubDecoder())
    session.close()
    expect(camera.closeCalls).toBe(1)
    expect(session.closed).toBe(true)
  })
})
