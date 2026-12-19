// 原样搬自 nazmul-nhb/telegram-ui-ux-nazmul（无 LICENSE 文件，见 THIRD_PARTY_NOTICES）
// src/components/ToggleTheme.jsx，只做 TS 化：主题切换钮，500ms 图标淡入淡出。
import { useContext, useEffect, useState, type ReactNode } from 'react';
import { NazmulThemeContext } from './NazmulThemeProvider';
import { FaToggleOff, FaToggleOn } from 'react-icons/fa';

export default function NazmulToggleTheme() {
  const { theme, toggleTheme } = useContext(NazmulThemeContext);
  const [isAnimating, setIsAnimating] = useState(false);
  const [currentIcon, setCurrentIcon] = useState<ReactNode>(
    theme === 'light'
      ? <FaToggleOff className="text-[#c4c9cc]" />
      : <FaToggleOn className="text-[#8774e1]" />,
  );

  useEffect(() => {
    setIsAnimating(true);
    const timer = window.setTimeout(() => {
      setCurrentIcon(
        theme === 'light'
          ? <FaToggleOff className="text-[#c4c9cc]" />
          : <FaToggleOn className="text-[#8774e1]" />,
      );
      setIsAnimating(false);
    }, 500);

    return () => window.clearTimeout(timer);
  }, [theme]);

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className="theme-toggler text-2xl md:text-3xl"
      aria-label={theme === 'light' ? '切换到深色模式' : '切换到浅色模式'}
    >
      <span className={`inset-0 flex items-center justify-center ${isAnimating ? 'animate-fadeOut' : 'animate-fadeIn'}`}>
        {currentIcon}
      </span>
    </button>
  );
}
