# Android 签名 keystore(入库说明)

`starryhook.keystore` 是**随库提交**的发布签名密钥,口令同样入库(`android/app/build.gradle` 的
`signingConfigs.starryhook`)。这是**有意的取舍**,不是泄漏事故:

- 本作是免费分发、无应用商店上架、无内购的独立小游戏;keystore 不保护任何秘密,
  唯一职责是**跨版本签名恒定**——Android 覆盖安装要求新旧包同签名,签名变一次,
  用户就得卸载重装,WebView localStorage 里的存档(背包/金币/等级/图鉴/已开宝箱)
  随应用数据目录一起清零。
- 2026-12-11 实机缺陷的根因:release 管线在临时 GitHub runner 上 `assembleDebug`,
  每次构建现生成一把一次性 debug keystore → 相邻两个版本(v0.1.0 → v0.2.0)签名
  必不相同 → 覆盖安装失败,用户卸载重装后旧档全失。
- 取舍:签名入库 = 任何拿到源码的人都能签出「官方同签名」的构建。对无商店、
  无支付、内容全开放的项目,这是可接受代价(同类做法常见于开源/F-Droid 生态)。
  若未来上架商店或接入签名绑定能力,再轮换为 Secret 托管的私钥即可(届时
  versionCode 需抬升并走一次卸载重装,成本提前公告)。

## 运维约定

- **永不删除/重签** `android/starryhook.keystore`;丢失 = 所有已分发版本无法覆盖升级。
- 密钥参数:RSA 2048,有效期 30 年(10950 天),alias `starryhook`,
  口令 `starryhook-sign`(与 gradle 内一致,改口令须同步 `build.gradle`)。
- 本地与 CI 的 debug/release 四种构建共用同一签名,`adb install -r` 升级路径全覆盖。
- 一次性过渡成本:本修复之前的已装版本(v0.1.0 / v0.2.0,临时签名)与新版签名
  不同,最后一次需要卸载重装;此后永久覆盖升级。
