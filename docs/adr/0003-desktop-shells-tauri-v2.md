# 桌面壳用 Tauri v2,平台矩阵三平台 CI 出包 + boot 信号冒烟

2026-12-10,五平台出包 spec(spec #86)grilling 钉定:桌面壳技术栈采用 **Tauri v2**(mac 端 WebView = WKWebView,与 iOS 壳同引擎),Windows/Linux 由 GitHub Actions 矩阵(macos-latest 仅 arm64、windows-latest、ubuntu-latest)补齐,tag 推送 → 全平台产物 + Release,workflow_dispatch → artifacts 试跑;每平台产物在 CI 内经统一的 boot 信号冒烟(打包产物向构建期注入的 `VITE_BOOT_SIGNAL_URL` 上报启动成功/失败,超时内实收 `ok=1` 才放行)。这是五平台「打一个 tag = 一份可下载的完整发布」的技术底座,替代此前每次手工出包、无回归验证的流程(桌面壳落成见 #83,冒烟 harness 固化见 #87)。

原因:本作是纯前端、零 IPC 的 web 游戏,壳只需「系统 WebView + 内嵌产物」这一层;Tauri 复用系统 WKWebView 而非自带浏览器内核,包体小(实测 release .app 17.5MB),且与 iOS 壳同引擎——WebKit 怪癖(Pixi `path.isUrl` 自定义 scheme 等,#82 定谳)一次验证两端共享。CI 侧 Rust 无法从 macOS 交叉编译 Windows/Linux,矩阵三平台各编各的是唯一路径;Linux 冒烟在 xvfb 虚拟屏下真拉起窗口(WebKitGTK 的 GL 栈与 WKWebView/Chromium 均不同),WebKitGTK 系统依赖与合成器降级环境变量设在 workflow 步骤,不改 Tauri 配置。

## Considered Options

- **Electron(或 @capacitor-community/electron)**:自带 Chromium + Node 运行时,包体与内存对本作过重,且与 iOS 壳引擎分裂、WebKit 怪癖要验两遍;社区桥 `@capacitor-community/electron` 停在 5.0.1、不兼容项目在用的 Capacitor 8,直接排除。放弃。
- **继续手工出包**:不可重复、无「能玩」级回归验证(构建绿 ≠ 能玩);与「CI 绿灯 = 可玩」的目标冲突。放弃。
- **桌面 CI 只做编译验证、不做冒烟**:Rust 编译通过仍证明不了 webview 建窗、内嵌页加载、素材解码;boot 信号冒烟把断言对象钉在「启动到可玩态」这一外部事实上。放弃。

## Consequences

- **未签名交付(全平台,等账号资产,独立票)**:macOS 首启被 Gatekeeper 拦——右键打开,或「系统设置 → 隐私与安全性 → 仍要打开」;Windows SmartScreen 提示——「更多信息 → 仍要运行」;Linux 包格式无签名门槛。这些提示必须写进 README 下载节,玩家不该把「系统拦截」当成「文件坏了」。签名步骤在 workflow 里预留单一插入点,账号资产到位后一天内可接上。
- **boot 信号缝是壳层唯一新增测试缝**:入口模块成功/失败各上报一次,失败含错误摘要;`VITE_BOOT_SIGNAL_URL` 仅 CI 构建期注入(Tauri `beforeBuildCommand` 通道),正常构建该探针被压缩为零开销空函数——零网络行为(spec #86 故事 7 的产物级证据,实现见 src/main.ts)。webview、custom scheme、Pixi、纹理全部被这一个最高可观测点覆盖;不做截图/像素断言。
- **CI 盲区收口**:壳工程(src-tauri/**)或出包 workflow 变更的 PR 触发 ubuntu 侧 Tauri 编译验证;纯前端 PR 不背 Rust 编译,反馈保持秒级到分钟级。
- **移动端 CI 延伸(2026-12-10 票 #93,用户钉定)**:Android debug APK 进 Release(未签名阶段诚实形态,网络明文面仅对 127.0.0.1/localhost 定向放行);iOS 未签名 .ipa 进 Release(仅侧载可用,README 重提示)+ 模拟器冒烟;真机签名仍卡账号资产,签名插入点同前预留。
- 单 Tauri 配置文件维持(不新增平台差异化配置);CSP 维持 null(纯前端、零 IPC,#83 决议);macOS Intel 产物按需后续加。
