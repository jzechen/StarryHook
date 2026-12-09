# Coding Standards

review 代理按本文件执法;实现代理由 review 兜底,不必预读。

## 生成管线必须断言输出差异

任何资产生成/派生脚本(图集切片、精灵派生、贴图转换)在落盘前必须断言输出与
输入或相邻帧存在真实差异(如逐帧像素差 > 0),死帧/空输出拒写盘;并配一条契约
测试钉住该断言。

先例:`scripts/generate-character-sprite.mjs` + `scripts/character-sprite.test.mjs`。
教训:`character.png` 的帧 1–3 曾被历史派生复制成帧 0,行走换帧静默失效,
直到整个世界 spec 实现完成才被发现——有输出差异断言即可在生成当刻拦截。

## 装配缝必须有契约测试(第二实例/镜像消费面)

组合根装配的第二 CoreLoop 实例(如房主侧客人竿)与镜像消费面(RemoteMirror 族),
其对世界绑定的消费(碰撞来源、水域、交互来源)必须有契约测试钉住:绑定随 mapId
rebind、与 WorldDirector 同缝、未知 mapId 不抛不炸。教训:联机 review 的两条
important(客人竿被钳进默认世界、远端鱼线被本方 clear 抹掉)与三条 nit 同属此类
——实现者单测全绿、装配缝零覆盖,靠 review 的 scratch 测试才现形。

先例:`src/net/hostGuest.test.ts`(rebind 一次绑全 + guestSpotSource)、
`src/render/worldScene.test.ts`(远端笔画与本方段共存)。

## 文案单源模块的消费点禁止内联同义字面量

凡立了文案单源模块(如 `src/net/netCopy.ts` 的 NET_COPY),其消费点不得再写
同义中文字面量;新增文案先进单源模块再消费。教训:面板 onSessionOpened 内联
「客人已加入」,NET_COPY 无此键,文案双源漂移由 review 抓出(2026-12-08)。

先例:`src/net/netCopy.ts` + `src/ui/multiplayerPanel.ts`。
