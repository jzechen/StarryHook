#!/bin/sh
# 安卓构建/热启动/快装 三合一(票 #65/#79 回写;gradle 必须用 Android Studio 自带 JBR 21,本机默认 JDK 11 会挂)
# 用法: sh scripts/android.sh <build|hot|install>
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"

case "$1" in
  build)
    # 三拍:构建 web → 同步进壳 → 出 debug APK
    pnpm build && pnpm exec cap sync android && "$DIR/android/gradlew" -p android assembleDebug
    ls -lh "$DIR"/android/app/build/outputs/apk/debug/app-debug.apk
    ;;
  hot)
    # live-reload 开发回路(模拟器需已启动;改源码即时 HMR,Ctrl+C 全部收摊)
    # 四坑留痕(票 #65/#79 实测,读 cap CLI 源码 run.js 定谳):
    # ① `cap run -l` **不起任何 HTTP 服务器**——只把 server.url 注入壳配置并打印
    #    提示行;dev 服务必须自己起(--host/--port 只是注入 URL 的原料);②默认
    #    URL = 局域网 IP:3000,谁在监听谁应答(实例:壳内加载出 api-platform 页面);
    # ③无人监听 → ERR_CONNECTION_REFUSED,localhost + adb reverse 也救不了
    #    (宿主侧同样没人听);④正解 = 自己起 vite(默认绑 localhost,安全上下文
    #    保留,热更模式里双人联机也能测)+ adb reverse 隧道进壳。⑤vite 默认 host
    #    'localhost' 在 macOS 会被 node 解析成 ::1(仅 IPv6),而 adb reverse 拨
    #    127.0.0.1 → 隧道到宿主侧扑空;必须显式 --host 127.0.0.1。
    # --target-name 钉默认 AVD:跳过交互式设备选择(非交互 shell 会卡死在这)
    ADB="$HOME/Library/Android/sdk/platform-tools/adb"
    pnpm exec vite --host 127.0.0.1 --port 4175 --strictPort &
    VITE_PID=$!
    cleanup() {
      kill "$VITE_PID" 2>/dev/null
      "$ADB" reverse --remove tcp:4175 2>/dev/null || true
    }
    trap cleanup EXIT INT TERM
    "$ADB" reverse tcp:4175 tcp:4175
    pnpm exec cap run android -l --host localhost --port 4175 --forwardPorts 4175:4175 --target-name "Medium Phone API 36.1"
    ;;
  install)
    # 快装启动:已构建的 APK 装进模拟器并拉起(需先跑过 build)
    ADB="$HOME/Library/Android/sdk/platform-tools/adb"
    "$ADB" install -r "$DIR/android/app/build/outputs/apk/debug/app-debug.apk" &&
      "$ADB" shell am start -n com.starryhook.game/.MainActivity
    ;;
  *)
    echo "usage: sh scripts/android.sh <build|hot|install>" >&2
    exit 1
    ;;
esac
