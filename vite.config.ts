import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * P2-16（2026-12-26，第 2 批 D 线）：PR #1210 曾把全部 CSS 内联进
 * dist/index.html，实测 index.html 1,189,670 字节、其中单个 <style> 块
 * 1,187,935 字节、0 个 stylesheet 链接；游客首屏只用其中约 2.2%
 *（.guest- 规则约 26KB / 1.19MB），其余全是登录态/私聊/后台等页面的
 * 样式，且 index.html 缓存仅 max-age=600，每次过期都要重下 1.2MB。
 * 改回标准外链：入口 CSS 走带哈希文件名的 <link rel="stylesheet">
 *（浏览器可长期缓存，HTML 本身只剩几 KB），懒加载页面的 CSS 仍按需
 * 加载（cssCodeSplit 默认 true）。入口 stylesheet 另加一枚同 URL 的
 * <link rel="preload" as="style">，保证首屏样式尽早发现；该 preload
 * 与 stylesheet 同 URL，浏览器只会下载一次。
 * 回滚：恢复 PR #1210 的 inlineCss() 插件 + cssCodeSplit: false 即可。
 */
function preloadEntryCss() {
  let outDir = 'dist';
  return {
    name: 'preload-entry-css',
    configResolved(config: { build: { outDir: string } }) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      const htmlPath = resolve(outDir, 'index.html');
      let html = readFileSync(htmlPath, 'utf8');
      const linkRe = /<link[^>]*rel=["']stylesheet["'][^>]*>/i;
      const tag = html.match(linkRe)?.[0];
      if (!tag) return;
      const href = tag.match(/href=["']([^"']+)["']/)?.[1];
      if (!href) return;
      if (html.includes(`rel="preload" as="style" href="${href}"`)) return;
      html = html.replace(
        tag,
        `<link rel="preload" as="style" href="${href}" />\n    ${tag}`,
      );
      writeFileSync(htmlPath, html);
      // eslint-disable-next-line no-console
      console.log(`[preload-entry-css] preloaded ${href}`);
    },
  };
}

// base './' + HashRouter: works on any GitHub Pages repo path, refresh never 404s.
export default defineConfig({
  plugins: [react(), preloadEntryCss()],
  base: './',
  build: {
    // 首屏只下发应用代码；体积大又很少变的第三方库单独成包，
    // 文件名带 hash，部署新版后老用户只重新下载变了的包。
    // （Vite 8 / Rolldown 只接受函数形式的 manualChunks。）
    rollupOptions: {
      output: {
        manualChunks: (id: string) => {
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules\/(react-router|react-router-dom)\//.test(id)) return 'react-vendor';
          if (/node_modules\/(react-dom|react)\//.test(id)) return 'react-vendor';
          if (/node_modules\/@supabase\//.test(id)) return 'supabase';
          // 工单 #72：SurveyJS 很重（约 2.4MB 进问卷详情页分块），单独成包：
          // 只在打开问卷详情页时加载，文件名带 hash，改版后老用户只重下这个包。
          if (/node_modules\/(survey-core|survey-react-ui)\//.test(id)) return 'surveyjs';
          if (/node_modules\/(framer-motion|motion-dom|motion-utils)\//.test(id)) return 'motion';
          if (/node_modules\/(liquid-glass-react|simple-liquid-glass)\//.test(id)) return 'glass';
          return undefined;
        },
      },
    },
  },
});
