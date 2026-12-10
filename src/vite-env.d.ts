/// <reference types="vite/client" />

// boot 信号缝(票 #87)唯一消费的环境变量:仅 CI 构建期注入(经
// src-tauri/tauri.conf.json 的 beforeBuildCommand 透进 vite 环境),
// 正常构建未注入 = undefined,入口模块据此短路为零行为。
interface ImportMetaEnv {
  readonly VITE_BOOT_SIGNAL_URL?: string
}
