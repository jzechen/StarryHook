/**
 * Android 冒烟 harness(票 #93):复用 boot 信号缝原语(createSignalServer),
 * 拉起方式不同——APK 由 workflow 预装(reactivecircus/android-emulator-runner
 * 内先 adb reverse + install),本脚本负责 am start 拉起并断言 ok=1。
 *
 * 隧道前提:emulator 内 127.0.0.1 是模拟器自身回环,须先
 * `adb reverse tcp:9911 tcp:9911`(workflow script 已做;android.sh hot 同款)。
 * cleartext:壳 manifest 走 networkSecurityConfig 仅放行 127.0.0.1/localhost。
 *
 * 用法(emulator-runner script 内):
 *   node scripts/smoke-android.mjs
 *   SMOKE_PORT=9911 SMOKE_TIMEOUT_MS=120000 node scripts/smoke-android.mjs
 */
import { execFileSync } from 'node:child_process'
import { createSignalServer } from './smoke-desktop.mjs'

const pkg = process.env.ANDROID_PKG || 'com.starryhook.game'
const port = Number(process.env.SMOKE_PORT) || 9911
const timeoutMs = Number(process.env.SMOKE_TIMEOUT_MS) || 120000

function adb(...args) {
  return execFileSync('adb', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
}

const server = createSignalServer({ log: r => console.log(`[smoke-android] 收到上报 ${JSON.stringify(r)}`) })
try {
  await server.listen(port)
  console.log(`[smoke-android] 监听 http://127.0.0.1:${port};am start ${pkg}/.MainActivity;超时 ${timeoutMs}ms`)
  // 拉起前确认 reverse 仍在(emulator-runner 的 script 与本脚本同一会话,隧道已建)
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
      adb('shell', 'am', 'start', '-n', `${pkg}/.MainActivity`)
    } catch (err) {
      settle({ status: 'fail', proto: null, fail: `am start 失败:${err instanceof Error ? err.message : String(err)}` })
      return
    }
    check()
  })
  console.log(`[smoke-android] 结果 ${outcome.status};proto=${outcome.proto ?? '-'};fail=${outcome.fail ?? '-'}`)
  process.exitCode = outcome.status === 'ok' ? 0 : 1
} catch (err) {
  console.error(`[smoke-android] harness 自身失败:${err instanceof Error ? err.message : String(err)}`)
  process.exitCode = 1
} finally {
  await server.close()
  try {
    adb('shell', 'am', 'force-stop', pkg)
    adb('reverse', '--remove', `tcp:${port}`)
  } catch {
    // 收尾尽力而为
  }
}
