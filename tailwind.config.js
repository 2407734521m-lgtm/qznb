/** Tailwind 只服务 nazmul 列表组件（src/components/nazmul/）与私聊页（src/pages/Friends.tsx）。
 * 隔离措施：preflight（@tailwind base 全局重置）关闭，只生成 utilities，
 * 且 content 只扫这两个位置，不扫全站，避免工具类污染其他页面。
 * 颜色、动画与滚动条工具类沿用 nazmul-nhb/telegram-ui-ux-nazmul 上游
 * tailwind.config.js 原文：telegram #2ba3df、telegramChange var(--telegram-change)、
 * sideBG / chatMenuBG 两个 var 背景、fadeIn / fadeOut、scrollbar 工具类。
 * Roshan 那套（dark_theme #333333、primary #8C8C8C、content 只扫 telegram 目录）
 * 已随 Roshan 组件删除（2026-12-19 私聊外层重做，见 THIRD_PARTY_NOTICES）。 */
/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./src/components/nazmul/**/*.{ts,tsx}', './src/pages/Friends.tsx'],
  theme: {
    extend: {
      keyframes: {
        fadeIn: {
          '0%': { opacity: 0 },
          '100%': { opacity: 1 },
        },
        fadeOut: {
          '0%': { opacity: 1 },
          '100%': { opacity: 0 },
        },
      },
      animation: {
        fadeIn: 'fadeIn 0.5s ease-in-out',
        fadeOut: 'fadeOut 0.5s ease-in-out',
      },
      fontFamily: {
        roboto: '"Roboto", sans-serif;',
      },
      colors: {
        telegram: '#2ba3df',
        telegramChange: 'var(--telegram-change)',
      },
      backgroundColor: {
        sideBG: 'var(--side-bg)',
        chatMenuBG: 'var(--chat-menu-bg)',
      },
    },
  },
  corePlugins: {
    preflight: false,
  },
  plugins: [
    function ({ addUtilities }) {
      const newUtilities = {
        '.scrollbar-hide': {
          'scrollbar-width': 'none', /* For Firefox */
          '-ms-overflow-style': 'none', /* For Internet Explorer and Edge */
        },
        '.scrollbar-hide::-webkit-scrollbar': {
          'display': 'none', /* For Chrome, Safari, and Opera */
        },
        '.scrollbar-thin': {
          'scrollbar-width': 'thin', /* For Firefox */
        },
        '.scrollbar-custom': {
          'scrollbar-width': 'thin',
          'scrollbar-color': '#a0aec0 transparent',
        },
        '.scrollbar-custom::-webkit-scrollbar': {
          'width': '8px',
        },
        '.scrollbar-custom::-webkit-scrollbar-track': {
          'background': 'transparent',
        },
        '.scrollbar-custom::-webkit-scrollbar-thumb': {
          'background-color': '#a0aec0',
          'border-radius': '10px',
          'border': '3px solid transparent',
          'background-clip': 'padding-box',
        },
        '.scrollbar-custom::-webkit-scrollbar-button': {
          'display': 'none',
        },
      };

      addUtilities(newUtilities, ['responsive', 'hover']);
    },
  ],
};
