// 原样搬自 nazmul-nhb/telegram-ui-ux-nazmul（无 LICENSE 文件，见 THIRD_PARTY_NOTICES）
// src/components/Menubar.jsx：汉堡菜单 + 搜索条，结构、类名、动画（animate-slide-in/out）
// 与下拉行为（点外关闭）一字不动，只改数据接线：
//  - 搜索框接本站 query（受控输入，placeholder 由调用方传“搜索聊天”/“搜索消息标题或内容”）；
//  - 菜单项由调用方传入：上游菜单里的 Saved Messages / My Stories / Contacts /
//    Settings / Animations / Telegram Features / Report Bug / Switch to A version /
//    Install App 是 nazmul 演示应用的菜单，本站没有对应功能，不假装有；
//    菜单只放本站真功能（个人主页、找人、新建群聊、筛选、仅看未读、全部已读、
//    已隐藏的会话、设置），“深色模式”行沿用上游原文（RxMoon + ToggleTheme）。
//  - 个人主页行：上游菜单没有，Telegram 真菜单顶部有头像行；本站原来顶栏的
//    头像按钮（点进个人主页）挪到这里，功能保留、位置按 Telegram 的来。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FaSearch } from 'react-icons/fa';
import NazmulToggleTheme from './NazmulToggleTheme';
import { HiBars3 } from 'react-icons/hi2';
import { RxMoon } from 'react-icons/rx';

export type NazmulMenuItem = {
  key: string;
  icon: ReactNode;
  label: string;
  /** 行内开关（如“仅看未读”）；有它时整行不触发 onClick，由开关自己处理。 */
  toggle?: ReactNode;
  checked?: boolean;
  danger?: boolean;
  onClick?: () => void;
};

export default function NazmulMenubar({ query, onQueryChange, searchPlaceholder, menuItems, profile }: {
  query: string;
  onQueryChange: (next: string) => void;
  searchPlaceholder?: string;
  menuItems: NazmulMenuItem[];
  profile?: {
    avatarUrl: string | null;
    avatarFallback: string;
    name: string;
    onOpen: () => void;
  };
}) {
  const [showMenu, setShowMenu] = useState(false);
  const menubarRef = useRef<HTMLDivElement>(null);

  const toggleMenu = () => {
    setShowMenu(prevState => !prevState);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menubarRef.current && !menubarRef.current.contains(e.target as Node)) {
        setShowMenu(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [menubarRef]);

  return (
    <div className="py-2 pr-3 h-14 bg-sideBG">
      {/* Sandwich Menu Icon */}
      <div className="flex items-center gap-2">
        <div ref={menubarRef}>
          <HiBars3
            className="w-11 h-11 text-2xl cursor-pointer rounded-full p-2 hover:bg-[#2b2b2b75] transition-all duration-500 flex-1"
            onClick={toggleMenu}
          />
          {/* Dropdown Menu */}
          {showMenu && (
            <div
              className={`absolute top-12 left-2 w-80 mt-1 bg-sideBG shadow-sm shadow-gray-600 rounded-lg select-none transition-all duration-300 transform origin-top-left ${
                showMenu
                  ? 'animate-slide-in'
                  : 'animate-slide-out'
              }`}
            >
              <ul className="p-1 space-y-1">
                {profile && (
                  <li
                    className="py-1 px-4 hover:bg-[#e5e5e6b9] transition-all duration-700 cursor-pointer rounded-lg flex items-center gap-6"
                    onClick={() => { setShowMenu(false); profile.onOpen(); }}
                  >
                    <span className="w-10 h-10 rounded-full overflow-hidden flex-none grid place-items-center bg-[#3390ec] text-white font-bold">
                      {profile.avatarUrl ? <img src={profile.avatarUrl} alt="" className="w-full h-full object-cover" /> : profile.avatarFallback}
                    </span>
                    <span className="font-semibold">{profile.name}</span>
                  </li>
                )}
                {menuItems.map(item => (
                  <li
                    key={item.key}
                    className={`py-1 px-4 hover:bg-[#e5e5e6b9] transition-all duration-700 cursor-pointer rounded-lg flex items-center gap-6 ${item.danger ? 'text-[#c0394a]' : ''}`}
                    onClick={() => {
                      if (item.toggle) return;
                      setShowMenu(false);
                      item.onClick?.();
                    }}
                  >
                    <span className="flex items-center gap-6">
                      {item.icon}
                      {item.label}
                      {typeof item.checked === 'boolean' && item.checked && (
                        <span aria-hidden="true" className="text-[#3390ec]">✓</span>
                      )}
                    </span>
                    {item.toggle && <span className="ml-auto flex items-center">{item.toggle}</span>}
                  </li>
                ))}
                <li className="py-1 px-4 hover:bg-[#e5e5e6b9] transition-all duration-700 flex items-center justify-between gap-3 rounded-lg">
                  <span className="flex items-center gap-6">
                    <RxMoon />
                    深色模式
                  </span>
                  <NazmulToggleTheme />
                </li>
              </ul>
            </div>
          )}
        </div>

        {/* Search Bar */}
        <div className="relative w-full flex-1">
          <input
            type="text"
            placeholder={searchPlaceholder ?? 'Search'}
            value={query}
            onChange={event => onQueryChange(event.target.value)}
            aria-label={searchPlaceholder ?? 'Search'}
            className="bg-transparent w-full border border-gray-600 rounded-full py-2 px-5 pl-8 focus:outline-none focus:border-none focus:ring-1 focus:ring-telegramChange"
          />
          <span className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-500">
            <FaSearch />
          </span>
        </div>
      </div>
    </div>
  );
}
