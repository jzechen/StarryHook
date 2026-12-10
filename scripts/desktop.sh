#!/bin/sh
# 桌面构建/热启动/快装 三合一(票 #83 回写;对齐 android.sh/ios.sh 三拍口径)
# 用法: sh scripts/desktop.sh <build|hot|install>
# 技术栈:Tauri v2(2026-12-10 用户钉定,@capacitor-community/electron 停在 5.0.1
# 不兼容 Capacitor 8 已排除;本机 Rust 1.100)。mac 端 WebView = WKWebView,
# 与 iOS 壳同引擎(#82/#81 决策:WebKit 怪癖一次验证两端共享)。
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_PATH="$DIR/src-tauri/target/release/bundle/macos/StarryHook.app"

case "$1" in
  build)
    # 一拍出包:tauri build 自跑 beforeBuildCommand(= pnpm build)再编 Rust 打包,
    # 脚本不重复 build(与 android/ios「三拍」差异的缘由:Tauri 把 web 构建
    # 收编进了自己的管线,frontendDist ../dist 直接内嵌,无 sync 步)
    pnpm exec tauri build
    ls -d "$APP_PATH" "$DIR/src-tauri/target/release/bundle/dmg/"*.dmg 2>/dev/null || true
    ;;
  hot)
    # 开发回路:tauri dev 自跑 beforeDevCommand(= vite --host 127.0.0.1 --port
    # 4175 --strictPort)并等待 devUrl 就绪;子进程生命周期归 Tauri 管,退出即收摊,
    # 无需脚本 trap(与 android.sh/ios.sh 自管 vite 的差异,票面记录理由 = 上句)。
    # 桌面 webview 与宿主同机,直连 127.0.0.1,无需隧道(安卓 adb reverse / iOS
    # 模拟器 localhost 同理但更直接)。首次跑需编译 Rust,耗时属预期。
    pnpm exec tauri dev
    ;;
  install)
    # 快装启动:打开已构建 .app(需先跑过 build)
    open "$APP_PATH"
    ;;
  *)
    echo "usage: sh scripts/desktop.sh <build|hot|install>" >&2
    exit 1
    ;;
esac
