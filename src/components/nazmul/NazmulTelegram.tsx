// 原样搬自 nazmul-nhb/telegram-ui-ux-nazmul（无 LICENSE 文件，见 THIRD_PARTY_NOTICES）
// src/pages/Telegram.jsx（手机版）：Menubar + Chats，props 由调用方透传
// （上游是内部拉演示 API，本站是调用方传 rows/menuItems 进来）。
import NazmulChats from './NazmulChats';
import NazmulMenubar from './NazmulMenubar';
import type { NazmulListProps } from './NazmulSidebar';

export default function NazmulTelegram(props: NazmulListProps) {
  const { rows, empty, listHeader, listFooter, wrapRow, middle, list, ...menubarProps } = props;
  return (
    <section className="w-full block md:hidden">
      <NazmulMenubar {...menubarProps} />
      {middle}
      {list ?? <NazmulChats rows={rows} empty={empty} listHeader={listHeader} listFooter={listFooter} wrapRow={wrapRow} />}
    </section>
  );
}
