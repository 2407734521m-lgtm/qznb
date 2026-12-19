// 原样搬自 nazmul-nhb/telegram-ui-ux-nazmul（无 LICENSE 文件，见 THIRD_PARTY_NOTICES）
// src/components/Sidebar.jsx，只改数据接线：Menubar + Chats 的 props 由调用方
// 透传（上游是内部拉演示 API，本站是调用方传 rows/menuItems 进来）。
import NazmulChats, { type NazmulChatRow } from './NazmulChats';
import NazmulMenubar, { type NazmulMenuItem } from './NazmulMenubar';
import type { ReactNode } from 'react';

export type NazmulListProps = {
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
  rows: NazmulChatRow[];
  empty?: ReactNode;
  listHeader?: ReactNode;
  listFooter?: ReactNode;
  wrapRow?: (row: NazmulChatRow, rowElement: ReactNode) => ReactNode;
  /** 本站加的插槽：上游 Sidebar 只有 Menubar + Chats；本站的页签条
      （私信/消息、找人/私信/好友/请求/黑名单）夹在两者之间。 */
  middle?: ReactNode;
  /** 本站加的插槽：私信 tab 用默认 Chats，其他 tab（找人/好友/请求/
      黑名单/消息）用自己的列表内容替换 Chats。 */
  list?: ReactNode;
};

export default function NazmulSidebar(props: NazmulListProps) {
  const { rows, empty, listHeader, listFooter, wrapRow, middle, list, ...menubarProps } = props;
  return (
    <section className="w-full hidden md:block md:w-[360px]">
      <NazmulMenubar {...menubarProps} />
      {middle}
      {list ?? <NazmulChats rows={rows} empty={empty} listHeader={listHeader} listFooter={listFooter} wrapRow={wrapRow} />}
    </section>
  );
}
