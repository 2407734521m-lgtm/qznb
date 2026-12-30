// 原样搬自 nazmul-nhb/telegram-ui-ux-nazmul（无 LICENSE 文件，见 THIRD_PARTY_NOTICES）
// src/components/Chats.jsx（列表 section + 行结构）与 src/components/SampleChat.jsx
// （行里的最后一条消息预览位）：行排版、类名、头像圆盘、名字/时间行、预览行、
// 选中行高亮（bg-chatMenuBG 白字）、hover 底色、滚动条（scrollbar-custom）一字不动，
// 只改数据接线（上游接的是 beyondchats 演示 API，本站接 Supabase 会话）：
//  - Chats.jsx 的 useQuery + axios 拉聊天列表不要：行由调用方以 rows 传入，
//    本站会话一次全量加载、无分页（SampleChat 每行再调一次 get_chat_messages
//    取最后一条也不要：预览就是本站已加载的最后一条/草稿，直接传进来）；
//  - moment 取时间不要：时间由调用方按本站格式传进来；
//  - getColorForFirstCharacter（color-generator-fl，本站没装这个依赖）不要：
//    头像按首字母取纯色的思路不变，颜色用本站已有的 tgAvatarColor
//    （按 id 稳定取 7 色，见下方 nazmulAvatarColor，与旧版同一套色板）；
//  - 上游行是 NavLink（/chat/:id?chat_with=…，React Router 6）；本站行是
//    按钮，点按走已有的 openConversation（带 name/isGroup 的 state 进会话页，
//    与原来一致），键盘 Enter/Space 同样能进；
//  - 上游没有的功能，用它的行样式承载（与 Roshan 那轮同法）：未读徽标、
//    置顶/免打扰小标记、草稿红色“草稿”前缀、群聊行；头像有照片只显示照片，
//    没照片才显示首字母圆盘（上游只有圆盘，本站头像是真照片）；
//  - 头像包成 NazmulAvatar 子组件：每行要调 useThumbSignedUrl 取头像小图，
//    hooks 只能在组件里调，不能直接写在 map 回调里（与 RoshanAvatar 同法）。
import { useEffect, useState, type ReactNode } from 'react';
import { useThumbSignedUrl } from '../../lib/media';
/* 去 AI 味第 1 批：置顶 / 免打扰标记改单色线性图标（原 📌 / 🔕 真彩 emoji）。 */
import SettingIcon from '../SettingIcon';

// 本站已有的按人取纯色逻辑（原 Friends.tsx 的 tgAvatarColor，原样挪过来）：
// 7 色板与旧版一致，颜色按 id 稳定取，换了组件位置、色板与取法不动。
const NAZMUL_AVATAR_COLORS = ['#2f80ed', '#27ae60', '#f2994a', '#e05d44', '#8e6cc8', '#2bb3c0', '#e26d9d'];
export function nazmulAvatarColor(key: string): string {
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return NAZMUL_AVATAR_COLORS[hash % NAZMUL_AVATAR_COLORS.length];
}

export function NazmulAvatar({ avatarPath, fallback, colorKey, sizeClass = 'w-16 h-16 text-2xl' }: {
  avatarPath: string | null;
  fallback: string;
  colorKey: string;
  sizeClass?: string;
}) {
  const { thumbUrl, fullUrl } = useThumbSignedUrl('avatars', avatarPath, '128');
  const [src, setSrc] = useState<string | null>(() => thumbUrl ?? fullUrl);
  const [failed, setFailed] = useState(false);
  useEffect(() => { setSrc(thumbUrl ?? fullUrl); setFailed(false); }, [thumbUrl, fullUrl]);
  const color = nazmulAvatarColor(colorKey);
  const initials = (fallback || '同').trim().slice(0, 2);
  if (src && !failed) {
    return (
      <div className={`rounded-full aspect-square ${sizeClass} flex-none overflow-hidden`}>
        <img
          src={src}
          alt=""
          className="w-full h-full object-cover"
          onError={() => {
            if (fullUrl && src !== fullUrl) setSrc(fullUrl);
            else setFailed(true);
          }}
        />
      </div>
    );
  }
  return (
    <div
      className={`rounded-full aspect-square ${sizeClass} flex flex-none items-center justify-center font-bold text-white`}
      style={{
        backgroundColor: color,
        boxShadow: `0 4px 4px -4px ${color}`,
      }}
    >
      {initials}
    </div>
  );
}

export type NazmulChatRow = {
  key: string | number;
  avatarPath: string | null;
  avatarFallback: string;
  avatarColorKey: string;
  isGroup: boolean;
  name: string;
  preview: ReactNode;
  time: string;
  unreadCount: number;
  pinned: boolean;
  muted: boolean;
  active?: boolean;
  onOpen: () => void;
  /** 本站加的：点头像进对方主页（用户定规）；群聊没有对方主页，不传。 */
  onAvatarClick?: () => void;
};

function NazmulChatRowView({ row }: { row: NazmulChatRow }) {
  const initials = row.name
    .split(' ')
    .map(part => part[0])
    .join('')
    .slice(0, 2) || row.avatarFallback;
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={row.name}
      className={row.active
        ? 'bg-chatMenuBG p-2 rounded-lg text-white'
        : 'p-2 rounded-lg hover:bg-[#e5e5e671] transition-all duration-500'}
      onClick={row.onOpen}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          row.onOpen();
        }
      }}
    >
      <div className="flex gap-2 items-center select-none">
        {/* username initials */}
        {row.onAvatarClick ? (
          <span
            role="button"
            tabIndex={0}
            aria-label={'查看' + row.name + '的主页'}
            title={'查看' + row.name + '的主页'}
            onClick={event => { event.stopPropagation(); row.onAvatarClick?.(); }}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.stopPropagation();
                row.onAvatarClick?.();
              }
            }}
          >
            <NazmulAvatar
              avatarPath={row.avatarPath}
              fallback={initials}
              colorKey={row.avatarColorKey}
            />
          </span>
        ) : (
          <NazmulAvatar
            avatarPath={row.avatarPath}
            fallback={initials}
            colorKey={row.avatarColorKey}
          />
        )}
        <div className="w-full min-w-0">
          {/* username & time */}
          <div className="flex gap-2 justify-between">
            <h3 className="text-lg font-semibold truncate">
              {row.name}
              {row.pinned && (
                <span className="inline-flex align-middle" aria-label="已置顶"><SettingIcon name="pin" size={13} /></span>
              )}
              {row.muted && (
                <span className="inline-flex align-middle" aria-label="消息免打扰"><SettingIcon name="bellOff" size={13} /></span>
              )}
            </h3>
            <span className="flex flex-col items-end gap-1 flex-none">
              <span className="text-sm whitespace-nowrap">{row.time}</span>
              {row.unreadCount > 0 && (
                <span className={`rounded-full px-2 text-xs font-bold ${row.active ? 'bg-white text-[#3390ec]' : 'bg-telegramChange text-white'}`}>
                  {row.unreadCount}
                </span>
              )}
            </span>
          </div>
          <div className="text-[#aeb0b3] truncate">
            {row.preview}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function NazmulChats({ rows, empty, listHeader, listFooter, wrapRow }: {
  rows: NazmulChatRow[];
  empty?: ReactNode;
  listHeader?: ReactNode;
  listFooter?: ReactNode;
  /** 调用方注入的长按 / 左滑隐藏接线（行本身不渲染，只供 wrapRow 用）。 */
  wrapRow?: (row: NazmulChatRow, rowElement: ReactNode) => ReactNode;
}) {
  return (
    <section className="flex flex-col bg-sideBG gap-2 p-2 h-[calc(100vh-56px)] pb-16 overflow-y-auto scrollbar-custom">
      {listHeader}
      {rows.length === 0 ? empty : rows.map(row => {
        const rowElement = <NazmulChatRowView key={row.key} row={row} />;
        return wrapRow ? <span key={row.key} style={{ display: 'block' }}>{wrapRow(row, rowElement)}</span> : rowElement;
      })}
      {listFooter}
    </section>
  );
}
