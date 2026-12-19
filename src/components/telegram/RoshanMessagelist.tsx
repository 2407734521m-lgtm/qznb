// 原样搬自 Roshan089/telegram（MIT）src/component/Messagelist.js，
// 只改数据接线、不改样子（行排版、类名、头像圆框、未读徽标都沿用原文）。
// 原版的毛病在这里修掉（接线层、不是改样子）：
//  1. 原版把 chat.id 既当 img 的 src 又当预览文字——这里头像接本站头像 URL，
//     预览接本站最后一条消息预览，时间接本站时间，未读数接本站未读数。
//  2. 原版未读徽标无条件渲染（0 也显示）——这里只有未读 > 0 才渲染。
//  3. 原版行上有个 stray 的 `onc` 属性——已去掉。
//  4. 原版头像 img 和首字母圆盘同时渲染、圆盘盖住照片——这里有头像 URL
//     只显示照片，没头像才显示首字母圆盘（圆盘样式沿用原版的 bg-primary）。
// 本站原有、Roshan 没有的功能，用 Roshan 的视觉语言承载（另见 RoshanSidebar）：
//  草稿红色“草稿”前缀、置顶/免打扰小标记、群聊行、选中行高亮。
import { useEffect, useState, type ReactNode } from 'react';
import { useThumbSignedUrl } from '../../lib/media';

export type RoshanRowData = {
  key: string | number;
  avatarPath: string | null;
  avatarFallback: string;
  isGroup: boolean;
  name: string;
  preview: ReactNode;
  time: string;
  unreadCount: number;
  pinned: boolean;
  muted: boolean;
  active?: boolean;
  onOpen: () => void;
  /** 调用方注入的长按 / 左滑隐藏接线（行本身不渲染，只供 wrapRow 用）。 */
  onLongPress?: () => void;
  onHide?: () => void;
};

function RoshanAvatar({ avatarPath, fallback, isGroup }: {
  avatarPath: string | null;
  fallback: string;
  isGroup: boolean;
}) {
  const { thumbUrl, fullUrl } = useThumbSignedUrl('avatars', avatarPath, '128');
  // 初始值直接取 hook 当次返回值：服务端渲染不跑 effect 也能出图，
  // 客户端首帧少闪一次首字母兜底；后续仍由 effect 跟随 thumb/full 变化。
  const [src, setSrc] = useState<string | null>(() => thumbUrl ?? fullUrl);
  const [failed, setFailed] = useState(false);
  useEffect(() => { setSrc(thumbUrl ?? fullUrl); setFailed(false); }, [thumbUrl, fullUrl]);
  return (
    <div className="relative">
      <div className="w-12 h-12 rounded-full overflow-hidden">
        {src && !failed ? (
          <img
            src={src}
            className="object-cover w-full h-full"
            alt=""
            onError={() => {
              if (fullUrl && src !== fullUrl) setSrc(fullUrl);
              else setFailed(true);
            }}
          />
        ) : (
          // 原版首字母圆盘的类名与颜色（bg-primary #8C8C8C、白字）。
          <div className="flex justify-center items-center w-12 h-12 bg-primary text-white rounded-full">
            <span className="text-lg font-bold">{isGroup ? '群' : (fallback || '同')}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export default function RoshanMessagelist({ rows, wrapRow }: {
  rows: RoshanRowData[];
  wrapRow?: (row: RoshanRowData, rowElement: ReactNode) => ReactNode;
}) {
  return (
    <>
      {rows.map(row => {
        const rowElement = (
          <div
            key={row.key}
            role="button"
            tabIndex={0}
            aria-label={row.name}
            className={'flex flex-row p-3 hover:bg-gray-200 hover:bg-opacity-5 rounded-2xl' + (row.active ? ' bg-white bg-opacity-10' : '')}
            onClick={row.onOpen}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                row.onOpen();
              }
            }}
          >
            <RoshanAvatar avatarPath={row.avatarPath} fallback={row.avatarFallback} isGroup={row.isGroup} />
            <div className="flex flex-col flex-1 px-4">
              <div className="text-lg font-bold text-white">
                {row.name}
                {row.pinned && (
                  <span className="text-xs font-medium text-primary" aria-label="已置顶"> 📌</span>
                )}
                {row.muted && (
                  <span className="text-xs font-medium text-primary" aria-label="消息免打扰"> 🔕</span>
                )}
              </div>
              <div className="text-md font-medium text-primary">{row.preview}</div>
            </div>
            <div className="flex flex-col justify-between">
              <div className="text-xs text-primary">{row.time}</div>
              <div className="flex justify-end py-1">
                {row.unreadCount > 0 && (
                  <span className="bg-slate-600 rounded-xl px-2 text-white">
                    {row.unreadCount}
                  </span>
                )}
              </div>
            </div>
          </div>
        );
        return wrapRow ? <span key={row.key} style={{ display: 'block' }}>{wrapRow(row, rowElement)}</span> : rowElement;
      })}
    </>
  );
}
