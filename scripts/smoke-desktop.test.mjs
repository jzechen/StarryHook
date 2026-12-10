/**
 * 桌面冒烟 harness 契约(接缝:resolveAppPath / parseBootReport /
 * createSignalServer / runSmoke,票 #87)。
 *
 * scripts/smoke-desktop.mjs 是三平台统一冒烟脚本(纯 node,零依赖):
 * 起本地监听器 → 按平台定位已构建产物并拉起 → 超时内断言 ok=1。
 * 契约要点:平台路径解析按票面钉死、上报查询串解析(proto/ok/fail)、
 * 监听器真实收 HTTP、runSmoke 三条出口(ok / fail 上报 / 超时)均杀掉子进程。
 *
 * runSmoke 全程用假 spawn(不发真进程、不起真窗口),真产物验证属本机实跑,
 * 不进单测(产物级证据,见票 #87 验收清单)。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { createSignalServer, parseBootReport, resolveAppPath, runSmoke } from './smoke-desktop.mjs'

describe('平台产物路径(resolveAppPath,接缝:票面三平台定位)', () => {
  it('darwin = .app 包内可执行文件', () => {
    expect(resolveAppPath('darwin', '/r')).toBe('/r/src-tauri/target/release/bundle/macos/StarryHook.app/Contents/MacOS/app')
  })

  it('linux = target/release/app', () => {
    expect(resolveAppPath('linux', '/r')).toBe('/r/src-tauri/target/release/app')
  })

  it('win32 = target/release/app.exe', () => {
    expect(resolveAppPath('win32', '/r')).toBe('/r/src-tauri/target/release/app.exe')
  })

  it('未知平台拒绝(宁失败不静默猜路径)', () => {
    expect(() => resolveAppPath('sunos', '/r')).toThrow()
  })
})

describe('上报解析(parseBootReport,接缝:query → 判定)', () => {
  it('ok=1 时返回 proto 与 ok', () => {
    expect(parseBootReport('/boot?proto=tauri:&ok=1')).toEqual({ proto: 'tauri:', ok: true, fail: null })
  })

  it('fail 摘要经 URL 编码后可还原', () => {
    const fail = encodeURIComponent('启动失败:素材加载失败')
    expect(parseBootReport(`/boot?proto=http:&fail=${fail}`)).toEqual({ proto: 'http:', ok: false, fail: '启动失败:素材加载失败' })
  })

  it('非 boot 路径与空查询返回 null(不误判)', () => {
    expect(parseBootReport('/favicon.ico')).toBeNull()
    expect(parseBootReport('/')).toBeNull()
  })

  it('ok 非 1 不算成功', () => {
    expect(parseBootReport('/boot?proto=tauri:&ok=0')?.ok).toBe(false)
  })
})

describe('信号监听器(createSignalServer,接缝:HTTP 收上报)', () => {
  const servers = []
  afterEach(() => {
    for (const s of servers.splice(0)) s.close()
  })

  it('对本机回环真实 fetch 一次,能按序收集到解析后的上报', async () => {
    const server = createSignalServer()
    servers.push(server)
    await server.listen(0) // 端口 0 = 内核分配,测试零冲突
    const res = await fetch(`${server.url('tauri:')}&ok=1`)
    expect(res.status).toBe(200)
    await server.received(1)
    expect(server.reports).toEqual([{ proto: 'tauri:', ok: true, fail: null }])
  })

  it('多笔上报按到达序全收(成功 + 失败混合)', async () => {
    const server = createSignalServer()
    servers.push(server)
    await server.listen(0)
    await Promise.all([
      fetch(`${server.url('http:')}&fail=${encodeURIComponent('x')}`),
      fetch(`${server.url('tauri:')}&ok=1`),
    ])
    await server.received(2)
    // 两条并发 loopback 连接的到达序不保证(code-review 修复:按到达序断言是竞态),
    // 断言对象 = 无序多重集
    expect([...server.reports].map(r => r.ok).sort()).toEqual([false, true])
  })
})

describe('冒烟编排(runSmoke,接缝:三平台统一断言)', () => {
  /** 假子进程:只暴露 harness 实际消费面(pid / kill / 退出事件) */
  function fakeChild() {
    const child = {
      pid: 4242,
      killed: false,
      exitCallbacks: [],
      kill() {
        this.killed = true
        for (const cb of this.exitCallbacks.splice(0)) cb()
      },
      on(event, cb) {
        if (event === 'exit') this.exitCallbacks.push(cb)
      },
      spawned: true,
    }
    return child
  }

  /** 假 spawn:可选注入一笔延迟上报(真 fetch 到监听器),超时不注入 */
  function fakeSpawn(server, report) {
    return async () => {
      const child = fakeChild()
      if (report) setTimeout(() => void fetch(report).catch(() => {}), 10)
      return child
    }
  }

  it('超时内收到 ok=1 → status ok、记录 proto、子进程被杀', async () => {
    const server = createSignalServer()
    await server.listen(0)
    const child = fakeChild()
    let spawnedPath = null
    setTimeout(() => void fetch(`${server.url('tauri:')}&ok=1`).catch(() => {}), 10)
    const result = await runSmoke({
      platform: 'darwin',
      root: '/r',
      signalServer: server,
      timeoutMs: 2000,
      spawnApp: async path => {
        spawnedPath = path
        return child
      },
    })
    expect(result.status).toBe('ok')
    expect(result.proto).toBe('tauri:')
    expect(spawnedPath).toBe(resolveAppPath('darwin', '/r'))
    expect(child.killed).toBe(true)
    await server.close()
  })

  it('收到 fail 上报 → 立即 status fail 且携带错误摘要,不干等超时', async () => {
    const server = createSignalServer()
    await server.listen(0)
    const fail = encodeURIComponent('启动失败:boom')
    setTimeout(() => void fetch(`${server.url('tauri:')}&fail=${fail}`).catch(() => {}), 10)
    const result = await runSmoke({
      platform: 'linux',
      root: '/r',
      signalServer: server,
      timeoutMs: 30000,
      spawnApp: fakeSpawn(server, null),
    })
    expect(result.status).toBe('fail')
    expect(result.fail).toBe('启动失败:boom')
    await server.close()
  })

  it('超时无上报 → status timeout,子进程被杀(harness 退出码非零的来源)', async () => {
    const server = createSignalServer()
    await server.listen(0)
    const child = fakeChild()
    const result = await runSmoke({
      platform: 'win32',
      root: '/r',
      signalServer: server,
      timeoutMs: 50,
      spawnApp: async () => child,
    })
    expect(result.status).toBe('timeout')
    expect(child.killed).toBe(true)
    await server.close()
  })
})
