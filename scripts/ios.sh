#!/bin/sh
# iOS 构建/热启动/快装 三合一(票 #82 回写;对齐 android.sh 三拍口径)
# 用法: sh scripts/ios.sh <build|hot|install>
# 依赖: Xcode 27+(本机 27.2/27B52)+ iOS 26.2 模拟器(iPhone 17 Pro);SPM 管理
# 原生依赖(cap add ios --packagemanager SPM,免 CocoaPods 仓库抖动)
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
SIM_NAME="iPhone 17 Pro"
APP_PATH="$DIR/ios/App/build/Build/Products/Debug-iphonesimulator/App.app"

case "$1" in
  build)
    # 三拍:构建 web → cap sync 进壳 → xcodebuild 出模拟器 .app
    # (坑:必须先 cap sync——SPM 壳资源拷贝在 sync 期落位,直接 xcodebuild 报
    #  "public/capacitor.config.json couldn't be opened" 且 Ld 挂,#82 实测)
    pnpm build && pnpm exec cap sync ios &&
      xcodebuild -project "$DIR/ios/App/App.xcodeproj" -scheme App \
        -configuration Debug -sdk iphonesimulator \
        -derivedDataPath "$DIR/ios/App/build" -quiet build
    ls -d "$APP_PATH"
    ;;
  hot)
    # live-reload 开发回路(模拟器需已启动;改源码即时 HMR,Ctrl+C 全部收摊)
    # 坑位留痕(与 android.sh 四坑同源,另有 iOS 两坑):
    # ① `cap run -l` **不起任何 HTTP 服务器**——只把 server.url 注入壳配置;dev
    #    服务必须自己起,无人监听 → ERR_CONNECTION_REFUSED;
    # ② iOS 模拟器与本机共享网络栈,localhost 直达宿主,**无需 adb reverse 隧道**
    #    (安卓的 ⑤ 在 iOS 不存在);vite host 仍钉 127.0.0.1 显式化;
    # ③ --target-name 钉默认模拟器,非交互 shell 不钉会卡死在交互选择;
    # ④ 壳内容走自定义 scheme capacitor://,发布态不经网络;live-reload 注入的
    #    http://localhost 靠 Info.plist NSAllowsLocalNetworking 放行(仅本地回环,
    #    收窄于 NSAllowsArbitraryLoads)。
    pnpm exec vite --host 127.0.0.1 --port 4175 --strictPort &
    VITE_PID=$!
    cleanup() {
      kill "$VITE_PID" 2>/dev/null
    }
    trap cleanup EXIT INT TERM
    pnpm exec cap run ios -l --host localhost --port 4175 --target-name "$SIM_NAME"
    ;;
  install)
    # 快装启动:已构建的 .app 装进模拟器并拉起(需先跑过 build;模拟器未启动则自动起)
    xcrun simctl boot "$SIM_NAME" 2>/dev/null || true
    xcrun simctl bootstatus "$SIM_NAME" -b >/dev/null
    xcrun simctl install booted "$APP_PATH"
    xcrun simctl launch booted com.starryhook.game
    ;;
  *)
    echo "usage: sh scripts/ios.sh <build|hot|install>" >&2
    exit 1
    ;;
esac
