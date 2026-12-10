/**
 * iOS 模拟器冒烟 harness(票 #93):复用 boot 信号缝原语(createSignalServer)。
 * workflow 已 boot + bootstatus + install;本脚本 simctl launch 拉起并断言 ok=1。
 *
 * 网络前提:模拟器与宿主共享网络栈——模拟器内 fetch http://127.0.0.1:9911
 * 直达宿主监听器,无需隧道(#82 本机实跑验证);ATS 已由壳 Info.plist 的
 * NSAllowsLocalNetworking 放行。
 *
 * 用法:SMOKE_TIMEOUT_MS=120000 node scripts/smoke-ios.mjs
 *   (SMOKE_SIM_UDID 可覆盖目标模拟器,默认 booted)
 */
import { execFileSync } from 'node:child_process'
import { createSignalServer } from './smoke-desktop.mjs'

const pkg = process.env.IOS_PKG || 'com.starryhook.game'
const port = Number(process.env.SMOKE_PORT) || 9911
const timeoutMs = Number(process.env.SMOKE_TIMEOUT_MS) || 120000

function xcrun(...args) {
  return execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
}

const udid = process.env.SMOKE_SIM_UDID || 'booted'
const server = createSignalServer({ log: r => console.log(`[smoke-ios] 收到上报 ${JSON.stringify(r)}`) })
try {
  await server.listen(port)
  console.log(`[smoke-ios] 监听 http://127.0.0.1:${port};simctl launch ${udid} ${pkg};超时 ${timeoutMs}ms`)
  const outcome = await new Promise(done => {
    const settle = value => {
      clearTimeout(timer)
      server.offReport(check)
      done(value)
    }
    const timer = setTimeout(() => settle({ status: 'timeout', proto: null, fail: null }), timeoutMs)
    const check = () => {
      const okReport = server.reports.find(r => r.ok)
      const failReport = server.reports.find(r => r.fail !== null && r.fail !== undefined)
      if (okReport) settle({ status: 'ok', proto: okReport.proto, fail: null })
      else if (failReport) settle({ status: 'fail', proto: failReport.proto, fail: failReport.fail })
    }
    server.onReport(check)
    try {
      xcrun('launch', udid, pkg)
    } catch (err) {
      settle({ status: 'fail', proto: null, fail: `simctl launch 失败:${err instanceof Error ? err.message : String(err)}` })
      return
    }
    check()
  })
  console.log(`[smoke-ios] 结果 ${outcome.status};proto=${outcome.proto ?? '-'};fail=${outcome.fail ?? '-'}`)
  process.exitCode = outcome.status === 'ok' ? 0 : 1
} catch (err) {
  console.error(`[smoke-ios] harness 自身失败:${err instanceof Error ? err.message : String(err)}`)
  process.exitCode = 1
} finally {
  await server.close()
  try {
    xcrun('terminate', udid, pkg)
  } catch {
    // 收尾尽力而为(未启动/已退出均属正常)
  }
}
