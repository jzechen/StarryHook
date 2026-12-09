import { defineConfig } from 'vitest/config'

// 主检出的嵌套检出(如 .claude/worktrees/ 下的研究副本)不是本包源码,禁止被
// 默认通配收编进测试运行(2026-12-08 retro:曾致主检出测试数双套虚高)。
// 显式 exclude 必须保留 vitest 默认项(node_modules/dist 等)再叠加。
export default defineConfig({
  test: {
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/cypress/**',
      '**/.{idea,git,cache,output,temp}/**',
      '**/.claude/**',
      '**/worktrees/**',
      '**/{karma,rollup,webpack,vite,vitest,jest,ava,babel,nyc,cypress,tsup,build,eslint,prettier}.config.*',
    ],
  },
})
