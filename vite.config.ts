import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Inline all CSS into dist/index.html as <style> instead of <link rel="stylesheet">.
 * Runs in closeBundle, after Vite has written dist: every stylesheet link in
 * index.html is replaced in place by the file's contents, and the CSS file is
 * deleted from dist. JS stays external (module script + modulepreload links).
 * CSS contains no `</style>` sequence and only data:/fragment url()s, so the
 * inlined text is safe to embed verbatim.
 */
function inlineCss() {
  let outDir = 'dist';
  return {
    name: 'inline-css',
    configResolved(config: { build: { outDir: string } }) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      const htmlPath = resolve(outDir, 'index.html');
      let html = readFileSync(htmlPath, 'utf8');
      const linkRe = /<link[^>]*rel=["']stylesheet["'][^>]*>/gi;
      const links = html.match(linkRe) ?? [];
      for (const tag of links) {
        const href = tag.match(/href=["']([^"']+)["']/)?.[1];
        if (!href) continue;
        const cssPath = resolve(outDir, href.replace(/^\.\//, '').replace(/^\//, ''));
        const css = readFileSync(cssPath, 'utf8');
        if (css.includes('</style')) {
          throw new Error(`inline-css: ${href} contains </style>, refusing to inline`);
        }
        html = html.replace(tag, `<style>\n${css}\n</style>`);
        rmSync(cssPath, { force: true });
      }
      writeFileSync(htmlPath, html);
      // eslint-disable-next-line no-console
      console.log(`[inline-css] inlined ${links.length} stylesheet link(s) into index.html`);
    },
  };
}

// base './' + HashRouter: works on any GitHub Pages repo path, refresh never 404s.
export default defineConfig({
  plugins: [react(), inlineCss()],
  base: './',
  build: {
    // All CSS in one file so closeBundle can inline everything: with code
    // splitting on, lazy pages would still load their own CSS via <link>
    // at runtime. Content and order are unchanged, only the loading changes.
    cssCodeSplit: false,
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
          if (/node_modules\/(framer-motion|motion-dom|motion-utils)\//.test(id)) return 'motion';
          if (/node_modules\/(liquid-glass-react|simple-liquid-glass)\//.test(id)) return 'glass';
          return undefined;
        },
      },
    },
  },
});
