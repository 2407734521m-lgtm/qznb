import { defineConfig } from 'vitest/config';

// 单元测试只跑 src 下的 *.test.ts(x)：e2e/ 是 Playwright 用例（*.spec.ts），
// 由 npm run test:e2e 单独跑，不进 vitest。
export default defineConfig({
  test: {
    include: ['src/**/*.{test,spec}.ts', 'src/**/*.{test,spec}.tsx'],
    environment: 'node',
    // 全局 setup：补 jsdom 缺失的浏览器 API（matchMedia 等），见 vitest.setup.ts。
    setupFiles: ['./vitest.setup.ts'],
    // material-color-utilities 包内有无扩展名 ESM import，外部化给 Node
    // 解析会报 ERR_MODULE_NOT_FOUND；inline 走 Vite 解析（与 build 一致）。
    server: { deps: { inline: ['@material/material-color-utilities'] } },
  },
});
