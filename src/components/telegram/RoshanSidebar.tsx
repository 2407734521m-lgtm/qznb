// 原样搬自 Roshan089/telegram（MIT）src/component/Sidebar.js，
// 只改数据接线、不改样子：侧栏结构、汉堡菜单、搜索条（MUI InputBase）、
// 列表（RoshanMessagelist）、深色底（bg-dark_theme #333、搜索条
// bg-neutral-700、灰字白名）都沿用原文。
// ！！深色说明（用户 2026-12-19 亲口定“原样搬、不改样子”）：
// 搬完就是深色，与本站“私信冷调白底蓝按钮”规矩和仓库 AGENTS.md 的
// white-first 冲突，但按用户定原样搬、不擅自改浅色。
// 等效转换（不是改样子）：
//  - 原版 <style jsx>（styled-jsx，Vite 下不工作）换成 roshan.css 里
//    的普通 CSS，滚动条样式一致；根节点另加 roshan-sidebar 类供它挂接。
//  - 原版 h-full + overflow-y-auto 的内滚动去掉：本站私信页本身滚动，
//    再套一层内滚动会双层滚动；列表高度随内容走。
//  - 原版分页（Previous/Next + Typography）不要：它是接 Roshan 演示
//    API（axios 拉 beyondchats）用的，本站会话一次全量加载、无分页，
//    假分页按钮是假功能；Typography 因此未引入。
//  - 原版汉堡菜单里的 Saved Messages / Night Mode / Animations /
//    Telegram Features / Report Bug 是 Roshan 演示应用的菜单，本站
//    没有对应功能，不假装有；菜单项由调用方传入、只放本站真功能
//    （找人、新建群聊、仅看未读、全部已读、已隐藏的会话、设置），
//    菜单的视觉（深色行、hover 黑底、List 结构）沿用原版。
//  - 原版 useEffect 里 axios 拉聊天列表不要：数据由调用方以 rows 传入。
import { useState, type ReactNode } from 'react';
import { RxHamburgerMenu } from 'react-icons/rx';
import { TfiSearch } from 'react-icons/tfi';
import { InputBase, List } from '@mui/material';
import RoshanMessagelist, { type RoshanRowData } from './RoshanMessagelist';
import './roshan.css';

export type RoshanMenuItem = {
  key: string;
  icon: ReactNode;
  label: string;
  toggle?: ReactNode;
  onClick?: () => void;
};

export default function RoshanSidebar({ query, onQueryChange, searchPlaceholder, menuItems, rows, listHeader, listFooter, loading, empty, wrapRow }: {
  query: string;
  onQueryChange: (next: string) => void;
  searchPlaceholder?: string;
  menuItems: RoshanMenuItem[];
  rows: RoshanRowData[];
  listHeader?: ReactNode;
  listFooter?: ReactNode;
  loading?: boolean;
  empty?: ReactNode;
  wrapRow?: (row: RoshanRowData, rowElement: ReactNode) => ReactNode;
}) {
  const [toggle, setToggle] = useState(false);

  return (
    <div className="roshan-sidebar relative flex flex-col w-full md:w-[320px] p-3 bg-dark_theme border-collapse group">
      {/* Sidebar Header */}
      <div className="flex flex-row py-2 justify-between items-center text-gray-300">
        {/* Hamburger Button */}
        <div className="hover:bg-zinc-700 rounded-full p-2" onClick={() => setToggle(!toggle)}>
          <RxHamburgerMenu className="text-xl" />
        </div>
        {/* Search Input */}
        <div className="bg-neutral-700 rounded-full p-1 w-full flex flex-row justify-center items-center ml-4">
          <div className="pl-2">
            <TfiSearch className="text-md" />
          </div>
          <InputBase
            className="bg-transparent w-full pl-3 p-1 placeholder:text-gray-300 focus:ring-0 outline-none rounded-r-full"
            placeholder={searchPlaceholder ?? 'Search'}
            value={query}
            onChange={event => onQueryChange(event.target.value)}
            inputProps={{ 'aria-label': searchPlaceholder ?? 'Search' }}
          />
        </div>
      </div>

      {/* Conditional Menu */}
      <div className={`${!toggle ? 'hidden' : 'flex px-2 py-2 backdrop-blur-md bg-black/10 absolute top-10 left-0 mx-4 my-3 min-w-fit z-10 rounded-xl shadow-md'}`}>
        <List>
          {menuItems.map(n => (
            <li
              key={n.key}
              className="hover:bg-black/60 py-1 pl-1 pr-3 w-full rounded-md"
              onClick={() => {
                setToggle(false);
                n.onClick?.();
              }}
            >
              <div className="flex flex-row justify-between items-start">
                <div className="flex justify-start items-start">
                  <span className="pr-3 text-lg">{n.icon}</span>
                  <span>{n.label}</span>
                </div>
                <div className="pl-16">
                  {n.toggle}
                </div>
              </div>
            </li>
          ))}
        </List>
      </div>
      {/* Message List */}
      <div className="flex flex-col mt-4">
        {listHeader}
        {loading ? null : rows.length === 0 ? empty : (
          <RoshanMessagelist rows={rows} wrapRow={wrapRow} />
        )}
        {listFooter}
      </div>
    </div>
  );
}
