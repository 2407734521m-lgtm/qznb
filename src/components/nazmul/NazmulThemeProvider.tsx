// 原样搬自 nazmul-nhb/telegram-ui-ux-nazmul（无 LICENSE 文件，见 THIRD_PARTY_NOTICES）
// src/providers/ThemeProvider.jsx，只做 TS 化 + 作用域适配：
//  - 上游把主题写在 documentElement 上（整个应用）；本站只在私聊页挂载，
//    卸载时清理写过的 CSS 变量与 text-[#fff]/text-[#000] 类，避免漏到别的页面。
//  - 浅色默认（localStorage 'telegram-theme' 无值时 'light'）：侧栏底 #fff、
//    Telegram 蓝 #3390ec、选中行底 #3390ecfc；深色是上游自带功能，菜单里可切。
import { createContext, useEffect, useState, type ReactNode } from 'react';

export const NazmulThemeContext = createContext<{ theme: 'light' | 'dark'; toggleTheme: () => void }>({
  theme: 'light',
  toggleTheme: () => {},
});

const THEME_VARS: Array<[string, string, string]> = [
  ['--chat-bg', '#abc48afc', '#160918'],
  ['--telegram-change', '#3390ec', '#8774e1'],
  ['--time-bg', '#0e38326c', '#955cdb6c'],
  ['--side-bg', '#fff', '#212121'],
  ['--msg-bg', '#fff', '#212121'],
  ['--msg-right', '#e3fee0', '#8774e1'],
  ['--chat-menu-bg', '#3390ecfc', '#8774e1'],
];

export default function NazmulThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    typeof localStorage !== 'undefined' && localStorage.getItem('telegram-theme') === 'dark' ? 'dark' : 'light',
  );

  useEffect(() => {
    localStorage.setItem('telegram-theme', theme);
    for (const [name, light, dark] of THEME_VARS) {
      document.documentElement.style.setProperty(name, theme === 'light' ? light : dark);
    }
    if (theme === 'dark') {
      document.documentElement.classList.add('text-[#fff]');
      document.documentElement.classList.remove('text-[#000]');
    } else {
      document.documentElement.classList.remove('text-[#fff]');
      document.documentElement.classList.add('text-[#000]');
    }
    return () => {
      for (const [name] of THEME_VARS) document.documentElement.style.removeProperty(name);
      document.documentElement.classList.remove('text-[#fff]');
      document.documentElement.classList.remove('text-[#000]');
    };
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prevTheme => (prevTheme === 'light' ? 'dark' : 'light'));
  };

  return (
    <NazmulThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </NazmulThemeContext.Provider>
  );
}
