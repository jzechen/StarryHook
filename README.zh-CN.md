# StarryHook

[English](README.md) | 中文

类星露谷的独立钓鱼小游戏(浏览器,TypeScript + PixiJS),支持**双人本地联机**(P2P,无互联网服务器)与**安卓壳**运行。

## 开发

```bash
pnpm install
pnpm dev      # http://localhost:5173
pnpm test     # 核心逻辑单测(vitest)
pnpm build    # 类型检查 + 生产构建
```

- 调参:手感参数集中在 `src/config.ts`,Vite 热更即时生效
- 复现:`http://localhost:5173/?seed=123` 可复现一整局随机序列
- 术语:见 `GLOSSARY.md`;技术决策:见 `docs/adr/`;跨票接缝:见 `docs/notes/integration-seams.md`

## 双人联机(本地 P2P)

顶栏「联机」→ 一端**创建房间**(房主)、另一端**加入房间**(客人),同一 Wi-Fi 下经 WebRTC DataChannel 直连,零账号零服务器:

- **配对**:双向扫码(默认)或配对码复制粘贴(回退);配对超时/版本不符/房间已满均有明确提示
- **权威**:房主权威模拟(经济/图鉴/订单/世界),客人本地模拟自己的移动;客人是临时角色——零存档,等级/竿档镜像房主,**离场未寄存的渔获即散**(寄存储物箱才可保留)
- **归属**:金币/鱼饵/订单/储物箱/图鉴共享,背包与得分分属;售鱼/交付/开箱经房主侧意图执行器,行内反馈带一个局域网 RTT
- **断线**:任一侧 3s 静默判死,不自动重连;客人的竿停喂输入自然脱钩
- 前提:两端须以 `https` 或 `localhost` 打开(浏览器安全上下文要求);AP 隔离/访客 Wi-Fi 下无法直连
- 范围:双人 v1 仅无限休闲模式

## 安卓壳(Capacitor)

同一份 web 构建(`webDir: dist`)装入安卓壳,横屏锁定:

```bash
pnpm build && npx cap sync android
cd android && ./gradlew assembleDebug   # 需 JDK 21(Android Studio 自带 JBR)
# 产物:android/app/build/outputs/apk/debug/app-debug.apk
```

- 开发回路:`npx cap run android -l`(live reload)
- 相机与本地网络权限仅服务扫码配对,DataChannel 本身免媒体权限
- 一键脚本:`pnpm android:build / android:hot / android:install`(`scripts/android.sh`)

## iOS 壳(Capacitor)

同一份构建装入 iOS 壳(WKWebView),横屏锁定,原生依赖走 SPM:

```bash
pnpm ios:build      # 构建 → cap sync ios → xcodebuild(模拟器 .app)
# 产物:ios/App/build/Build/Products/Debug-iphonesimulator/App.app
pnpm ios:install    # 装进已启动模拟器并拉起(未启动自动起 iPhone 17 Pro)
```

- 开发回路:`pnpm ios:hot`(live reload;模拟器与本机共享网络栈,无需隧道)
- 依赖 Xcode 与 iOS 模拟器运行时(`scripts/ios.sh` 以 `--target-name` 钉 iPhone 17 Pro)
- 相机/本地网络用途声明 + ATS 仅本地网络放行,只服务扫码配对与 live reload
- 真机构建需 Apple 签名(人类环节,见票 #82);桌面壳见[Tauri 桌面](#桌面壳tauri)

## 桌面壳(Tauri)

macOS 先行桌面壳(Tauri v2;mac 端 WebView 即 WKWebView,与 iOS 壳同引擎):

```bash
pnpm desktop:build   # 构建 → tauri build(.app / .dmg)
pnpm desktop:install # 打开已构建 .app
```

- 开发回路:`pnpm desktop:hot`(`tauri dev` + vite HMR;webview 与宿主同机,无需隧道)
- 首次 Rust 编译较慢;Windows/Linux 打包留待 CI 环节(本机未验证)

### 下载发布包(桌面与移动端)

打 tag 的版本会发布到 [GitHub Releases](https://github.com/jzechen/StarryHook/releases):macOS `.dmg`(Apple Silicon)、Windows `.exe`(NSIS 安装器)/ `.msi`、Linux `.AppImage` / `.deb` / `.rpm`、Android debug `.apk`、iOS 未签名 `.ipa`。产物**未签名**——首启会有一次系统提示:macOS Gatekeeper → 右键 App → 打开(或「系统设置 → 隐私与安全性 → 仍要打开」);Windows SmartScreen →「更多信息」→「仍要运行」;Android → 允许文件管理器「安装未知应用」。

- **Android `.apk`** 是 debug 包:允许未知来源后即可安装,无需 Play 服务。
- **iOS `.ipa` 未签名**:点按无法直接安装,只能侧载——用你自己的 Apple ID 经 [AltStore](https://altstore.io/) 或 [Sideloadly](https://sideloadly.io/) 重签(免费账号 7 天一轮);正式签名分发等 Apple Developer 账号。

## 素材与字体署名

全部第三方素材/字体的统一登记处是 **[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)**
(名称/作者/来源链接/许可逐项列出);许可全文随包存放于 `public/licenses/`(构建时拷入 dist)。
分许可约定:只收录 CC0 / OFL / MIT 等可再分发素材,禁再分发的不进仓库。

| 类别 | 内容 | 来源 | 许可 |
| --- | --- | --- | --- |
| 字体 | Fusion Pixel 12px Proportional SC(npm 自托管,全部 DOM 文本,字号取 12 的整数倍) | TakWolf,<https://github.com/TakWolf/fusion-pixel-font> | OFL-1.1(`public/licenses/Fusion-Pixel-12px-OFL.txt`) |
| 音效 | 10 个事件音效与环境声:`public/sfx/`(咬钩/抛竿入水/捕获/脱钩/升级/新收录/大满贯/倒计时/脚步/近水水声) | Kenney「Interface Sounds」「Music Jingles」「RPG Audio」;OGA「Fisheefects」(You're Perfect Studio)「30 CC0 SFX loops」(rubberduck) | CC0 1.0 |
| BGM | 3 轨场景配乐(村舍/河谷/湖畔,循环):`public/sfx/bgm-*.ogg` | OGA:Zane Little Music「Apple Cider」「Flowerbed Fields」;Tsorthan Grove「Harmony in the Mists」 | CC0 1.0 |
| 场景 | 流水/岸线波纹/草地/行走角色/摊位农夫:`public/sprites/`(16x16 基线) | OGA:InThePixel / Zabin / Syrsly / Flixberry Entertainment;Kenney:Tiny Town / Tiny Dungeon / Tiny Farm(逐项链接见 NOTICES) | CC0 1.0 |
| UI | 面板/按钮九宫格(DOM 主题,票 #47 选型):`public/ui/kenney-rpg/` | Kenney「UI Pack: RPG Expansion」 | CC0 1.0 |
| 代码依赖 | 联机配对二维码:编码 `qrcode-generator` + 解码 `jsqr`(票 #76;体积与选型理由见 NOTICES 代码依赖表) | kazuhikoarase / cozmo(逐项链接见 NOTICES) | MIT / Apache-2.0 |

- 派生规则与素材管线:`public/sprites/README.md`(场景)、`public/sfx/README.md`(音效甄别留痕)、`public/ui/kenney-rpg/README.md`(九宫格切片契约与令牌草案)
- 场景切片唯一入口:`src/render/textures.ts`;音效映射:`src/ui/sfxMapping.ts`
- Fisheefects 为多许可素材(CC-BY 4.0 / OGA-BY 3.0 / CC0),本项目按 CC0 使用,无署名义务,
  仍按项目惯例在 NOTICES 中署名;鱼精灵等 AI 生成素材不含第三方版权
