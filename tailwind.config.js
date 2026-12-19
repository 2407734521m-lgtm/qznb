/** Tailwind 只服务 Roshan 列表组件（src/components/telegram/）。
 * 隔离措施：preflight（@tailwind base 全局重置）关闭，只生成 utilities，
 * 且 content 只扫 telegram 组件目录，不扫全站，避免工具类污染其他页面。
 * 颜色沿用 Roshan 原配置：dark_theme #333333、primary #8C8C8C。 */
/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./src/components/telegram/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        dark_theme: '#333333',
        primary: '#8C8C8C',
      },
    },
  },
  corePlugins: {
    preflight: false,
  },
  plugins: [],
};
