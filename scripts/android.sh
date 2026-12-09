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
    # live-reload 开发回路(模拟器需已启动;源码改动即时热更,Ctrl+C 停)
    pnpm exec cap run android -l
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
