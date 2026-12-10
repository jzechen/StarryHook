# Subagent workflow(实现者 → merger)

本仓库的多代理实现流程:每张实现票由一个**实现者**子代理在自己的 worktree 完成,
由一个 **merger** 子代理串行并入整合分支。主检出是 merger 的专属操作域。

## 主检出纪律

主检出(`/Users/jzechen/work/ts/StarryHook` 的工作目录)归 merger。实现者:

1. 在自己的 worktree 工作(harness 分配的,或自建 `StarryHook-worktree-<票号>`);
2. 开工第一步 = 自检两命令:`pwd` 确认在自己的 worktree、
   `git rev-parse --abbrev-ref HEAD` 确认在自己的票分支;
3. 在自己的 worktree 里完成全部编码、提交与收尾合并
   (`git merge <整合分支> --no-edit`);
4. 进入主检出之前先停:那是 merger 的操作域——把发现写进报告,由主代理处置。

merger:

1. 串行执行:同一时刻主检出只进一个 merger;
2. 进场先 `git checkout <整合分支> && git status --short` 确认干净;
   发现外来未跟踪/未提交文件 → 原样保留并在报告里指出,不吞不删;
3. 合并后按「验证口径」复跑(变更域定向 vitest + 全量 typecheck/build)再报告;
4. 报告合并结果前先 `git branch --merged <整合分支>` 核实各票分支状态,
   不凭记忆断言「某分支未并入」;
5. 全部实现票合并后开 **draft PR**(base = 主线)让 CI 跑一轮
   typecheck+test+build,再交人决定推/合——本地整合分支 CI 从未见过,
   不把 CI 盲区交给人合并。

## 验证口径(2026-12-08 用户定)

- **定向单测 + 全量 typecheck/build**:验证只跑变更域定向 vitest
  (如 `pnpm test src/net src/ui`,以实际改动域为准),不跑全量 `pnpm test`;
  `pnpm typecheck` 与 `pnpm build` 照常全量。全绿看定向域 passed,
  不以总测试数论绿。
- 全量 `pnpm test` 仅两类时刻跑:验证 vitest 配置本身,或 CI(draft PR)。

## 实现者简报模板

每张实现票的简报必含以下七项,缺一即按本文件补齐:

0. **开工先认领**:`gh issue edit <n> --add-assignee @me`,先于一切写操作——
   会话中途死掉会留下认领痕迹;未认领的半成品是下一会话的法证负担(2026-12-08
   教训:#73/#76 双双带着未提交/中断合并的现场且零认领,靠 worktree 法证找回);
1. 工单号与 `gh issue view <n> --json title,body` 读取指令;
2. 上下文指针(整合缝笔记路径 + 本票相关回写节);
3. worktree 自检两命令(见上);
4. `pnpm install --frozen-lockfile`;
5. 调用 TDD skill;
6. 收尾 `git merge <整合分支> --no-edit`;
7. 纪律:commit 署名 `Co-Authored-By: Claude Code <noreply@anthropic.com>`、
   不 push、不动其它票内容、冲突最小侵入。

## 整合分支与共享笔记

- 整合分支按 effort 命名(如 `world-v2`、`ui-polish-2`),基于当时主线开出;
  全部票合并并 review 修复后,由人决定推 origin / 合回主线。
- 跨票事实写共享笔记 `docs/notes/integration-seams.md`(2026-12-09 起随仓库版本
  控制,原仓库外路径已废弃);实现完成后回写「实施结果回写」节——下一张简报只
  给指针,不抄内容。票级细节单源 = 票面关票决议,笔记只留跨票接缝。

## 子代理止损(哨兵)

实现者子代理派发即挂活动哨兵:watch 对象 = worktree 文件 mtime / 该票 PR /
该票 CI run,任一有活动即视为存活,**15 分钟全静默即杀**。教训(2026-12-10,
票 #87/#88 各一):两任子代理在初始化后的只读阶段静默冻结,各损失约 40 分钟
——「还在慢跑」与「已经死了」从外面不可分辨,哨兵把死变成可判定事件。

接管协议:停子代理 → `git status` 盘点 worktree 现场 → 未提交工作核验(读
diff + 跑定向测试)→ 主代理续作。核验通过的现场工作直接续用,不推倒重来。
