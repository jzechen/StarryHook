/**
 * 桌面冒烟 harness(票 #87,spec #86:boot 信号缝为唯一新增缝)。
 * 纯 node 零依赖,三平台同一脚本同一断言:起本地监听器 → 按平台定位
 * 已构建产物并拉起 → 超时内收到 ok=1 才算过(exit 0),否则杀掉子进程
 * exit 1(失败要与非零退出码可区分,超时路径即错误端口的实测出口)。
 *
 * 用法(前提:产物构建期已注入 VITE_BOOT_SIGNAL_URL,经
 * src-tauri/tauri.conf.json 的 beforeBuildCommand 通道进 vite 环境固进 dist):
 *   node scripts/smoke-desktop.mjs
 *   SMOKE_PORT=9911 SMOKE_TIMEOUT_MS=30000 node scripts/smoke-desktop.mjs
 *
 * 可测纯逻辑(路径解析 / 上报解析 / 监听器收集 / 编排)与 CLI 拉起分离,
 * 契约测试见 smoke-desktop.test.mjs;真产物验证属本机实跑,不进单测。
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { platform as nodePlatform } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** 票面钉死的三平台产物定位(darwin 直拉包内可执行文件,拿到 pid 可杀) */
export function resolveAppPath(platformName, root) {
  const release = join(root, 'src-tauri', 'target', 'release')
  switch (platformName) {
    case 'darwin':
      // 包内可执行名 = Cargo 包名(app),非 productName;#83 实测
      return join(release, 'bundle', 'macos', 'StarryHook.app', 'Contents', 'MacOS', 'app')
    case 'linux':
      return join(release, 'app')
    case 'win32':
      return join(release, 'app.exe')
    default:
      throw new Error(`smoke-desktop: 不支持的平台 ${platformName}(三平台:darwin/linux/win32)`)
  }
}

/**
 * boot 上报解析:GET query → { proto, ok, fail }。
 * 非 boot 请求(无任何已知键)返回 null,监听器不误判;
 * ok 仅认字面 '1',fail 为 URL 解码后的错误摘要。
 */
export function parseBootReport(urlPath) {
  const qIndex = urlPath.indexOf('?')
  if (qIndex === -1) return null
  const query = new URLSearchParams(urlPath.slice(qIndex + 1))
  if (query.get('proto') === null && query.get('ok') === null && query.get('fail') === null) return null
  return { proto: query.get('proto'), ok: query.get('ok') === '1', fail: query.get('fail') }
}

/**
 * 本地信号监听器:收上报、记录到 stdout(log 注入,测试可静默)。
 * listen(0) 由内核分配端口;url() 产出探针应请求的完整地址;
 * onReport 供编排层订阅(每笔新上报触发一次)。
 */
export function createSignalServer({ log = () => {} } = {}) {
  const reports = []
  let listeners = []
  const httpServer = createServer((req, res) => {
    const report = parseBootReport(req.url ?? '/')
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end('smoke-desktop boot 信号已收')
    if (!report) return
    reports.push(report)
    log(report)
    for (const fn of listeners) fn()
  })
  return {
    reports,
    onReport(fn) {
      listeners.push(fn)
    },
    offReport(fn) {
      listeners = listeners.filter(l => l !== fn)
    },
    listen(port) {
      return new Promise((ok, fail) => {
        httpServer.once('error', fail)
        httpServer.listen(port, '127.0.0.1', () => {
          httpServer.off('error', fail)
          ok()
        })
      })
    },
    url(proto) {
      const addr = httpServer.address()
      return `http://127.0.0.1:${addr.port}/boot?proto=${encodeURIComponent(proto)}`
    },
    received(count) {
      return new Promise(done => {
        const check = () => reports.length >= count && done()
        check()
        if (reports.length < count) this.onReport(check)
      })
    },
    close() {
      return new Promise(done => httpServer.close(() => done()))
    },
  }
}

/** 编排核心:拉起产物 → 超时内断言 ok=1。四条出口(ok / fail / spawn-error|提前退出 / timeout)都杀子进程;监听器生命周期归调用方 */
export async function runSmoke({ platform, root, timeoutMs = 30000, signalServer, spawnApp }) {
  const server = signalServer
  let child = null
  // 事件侧出口经此转发;settle 后置 noop,kill 收尾的 exit 事件不得二次结算
  let settleFromEvent = () => {}
  try {
    child = await spawnApp(resolveAppPath(platform, root))
    if (typeof child?.on === 'function') {
      // 拉起失败(ENOENT/缺 ELF loader)或进程早退:code-review 修复——不再静默
      // 等满超时零诊断,收到上报前即时 fail 并带原因
      child.on('error', err => {
        settleFromEvent({ status: 'fail', proto: null, fail: `spawn-error:${err instanceof Error ? err.message : String(err)}` })
      })
      child.on('exit', code => {
        settleFromEvent({ status: 'fail', proto: null, fail: `app 提前退出 code=${code},未收到上报` })
      })
    }
    const outcome = await new Promise(done => {
      const settle = value => {
        clearTimeout(timer)
        server.offReport(check)
        settleFromEvent = () => {}
        done(value)
      }
      const timer = setTimeout(() => settle({ status: 'timeout', proto: null, fail: null }), timeoutMs)
      const check = () => {
        const okReport = server.reports.find(r => r.ok)
        const failReport = server.reports.find(r => r.fail !== null && r.fail !== undefined)
        if (okReport) settle({ status: 'ok', proto: okReport.proto, fail: null })
        else if (failReport) settle({ status: 'fail', proto: failReport.proto, fail: failReport.fail })
      }
      settleFromEvent = settle
      server.onReport(check)
      check()
    })
    return { ...outcome, reports: server.reports }
  } finally {
    if (child && typeof child.kill === 'function') child.kill()
  }
}

/** CLI:对当前平台已构建产物实跑;产物缺失先 fail-fast 给可读提示 */
async function main() {
  const port = Number(process.env.SMOKE_PORT) || 9911
  const timeoutMs = Number(process.env.SMOKE_TIMEOUT_MS) || 30000
  const platformName = nodePlatform()
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const appPath = resolveAppPath(platformName, root)
  if (!existsSync(appPath)) {
    console.error(`[smoke-desktop] 产物不存在:${appPath}
[smoke-desktop] 先构建并注入信号地址:VITE_BOOT_SIGNAL_URL=http://127.0.0.1:${port} pnpm exec tauri build(票 #87)`)
    process.exitCode = 1
    return
  }
  const server = createSignalServer({ log: r => console.log(`[smoke-desktop] 收到上报 ${JSON.stringify(r)}`) })
  try {
    await server.listen(port)
    console.log(`[smoke-desktop] 平台 ${platformName};监听 http://127.0.0.1:${port};拉起 ${appPath};超时 ${timeoutMs}ms`)
    const result = await runSmoke({ platform: platformName, root, timeoutMs, signalServer: server, spawnApp: p => spawn(p, [], { stdio: 'ignore' }) })
    console.log(`[smoke-desktop] 结果 ${result.status};proto=${result.proto ?? '-'};fail=${result.fail ?? '-'};上报 ${result.reports.length} 笔`)
    process.exitCode = result.status === 'ok' ? 0 : 1
  } catch (err) {
    console.error(`[smoke-desktop] harness 自身失败:${err instanceof Error ? err.message : String(err)}`)
    process.exitCode = 1
  } finally {
    await server.close()
  }
}

// 仅直跑执行 CLI(被 import / vitest 加载时零副作用)
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main()
}
