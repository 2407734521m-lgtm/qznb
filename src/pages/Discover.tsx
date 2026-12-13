import { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import Feed from './Feed';
import Album from './Album';
import PullToRefresh from '../components/PullToRefresh';
import { invalidateFeedFirstPageCache } from '../components/PostList';
import ScrollVelocity from '../components/fx/ScrollVelocity';
import IconCloud from '../components/fx/IconCloud';
import RippleGrid from '../components/fx/RippleGrid';
import AnimatedShinyText from '../components/fx3/AnimatedShinyText';
import BentoGridPro from '../components/fx3/BentoGridPro';
import type { BentoEntry } from '../components/fx3/BentoGridPro';
import FocusCards from '../components/fx3/FocusCards';
import type { FocusCardMember } from '../components/fx3/FocusCards';
import BlurFade from '../components/fx3/BlurFade';
import TransitionPanel from '../components/fx4/TransitionPanel';
import HarmonicWaveField from '../components/dg/HarmonicWaveField';
import BackgroundBeamsWithCollision from '../components/fx4/BackgroundBeamsWithCollision';
import VanishSearchInput from '../components/fx4/VanishSearchInput';
import ClassMap from '../components/fx3/ClassMap';
import type { MapMemberInput } from '../components/fx3/fx3MapHelpers';
import { MEMBER_DIRECTORY_LIMIT, memberCountLabel } from '../components/fx3/fx3DiscoverHelpers';
import { splitCountLabel } from '../components/fx4/fx4NumberHelpers';
import type { BentoAction } from '../components/fx3/fx3DiscoverHelpers';
import { supabase } from '../lib/supabase';
import { useThumbSignedUrls } from '../lib/media';
import './Discover.css';

// member_directory 同一次响应还带 personality / signature（服务端已按隐私开关裁剪，
// 隐藏时为 null），资料预览气泡卡只读展示这两段，不新增请求。
type DirectoryMember = {
  id: string; display_name: string | null; username: string; avatar_path: string | null;
  personality: string | null; signature: string | null;
};

function FeedIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M7 9h10M7 13h6" />
    </svg>
  );
}

function AlbumIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <circle cx="9" cy="10" r="1.8" />
      <path d="m5 19 5-5 3 3 3-3 3 3" />
    </svg>
  );
}

function MembersIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M3.5 19c.8-2.8 2.9-4.2 5.5-4.2s4.7 1.4 5.5 4.2" />
      <circle cx="17" cy="9.5" r="2.4" />
      <path d="M16.4 14.9c2 .2 3.4 1.5 4 3.6" />
    </svg>
  );
}

/** 成员聚焦墙：复用既有 member_directory RPC（与首页同口径），不新增接口。 */
function MemberWall({ members }: { members: FocusCardMember[] }) {
  if (members.length === 0) return null;
  return (
    <div className="disc-member-wall" id="disc-member-wall">
      {/* fx3 批次1：126 AnimatedShinyText 流光徽章（Home/PostList 已有 ShinyText 41，本页用循环流光不冲突） */}
      <AnimatedShinyText text="班级成员" className="disc-member-wall-label" base="#7a8894" shine="#e8eef4" />
      {/* fx3 批次3：150 FocusCards 成员聚焦墙（点按先聚焦、再点开 167 资料预览） */}
      <FocusCards members={members} />
    </div>
  );
}

// 动态 + 相册合并为一页，内部切换
export default function Discover() {
  const location = useLocation();
  const routeState = location.state as { openTab?: string; searchQuery?: string; focusPostId?: number } | null;
  const [searchParams] = useSearchParams();
  const routeQuery = typeof routeState?.searchQuery === 'string' ? routeState.searchQuery : '';
  // fx4 358：动态搜索面在本层——路由带入的搜索词（全局搜索/话题跳转）与
  // 本页消散搜索框提交的词统一落到 feedQuery，再交给 Feed/PostList 原逻辑。
  const [feedQuery, setFeedQuery] = useState(routeQuery);
  const postParam = Number(searchParams.get('post'));
  const focusPostId = Number.isInteger(postParam) && postParam > 0
    ? postParam
    : typeof routeState?.focusPostId === 'number' && Number.isInteger(routeState.focusPostId)
      ? routeState.focusPostId : null;
  const openComposer = searchParams.get('compose') === '1';
  const [tab, setTab] = useState<'feed' | 'albums'>(() => routeState?.openTab === 'albums' && !routeQuery ? 'albums' : 'feed');
  // 下拉刷新：PostList / Album 的拉取只在挂载时跑，文件范围不改它们，
  // 这里用 key 换掉当前子页强制重挂载重拉。PostList 内部没有共享的
  // loading 状态可等，指示条至少停留 700ms 再回弹。
  const [refreshKey, setRefreshKey] = useState(0);
  // 成员数据只拉一次：成员墙与入口便当格的成员计数共用同一次 member_directory 响应。
  const [members, setMembers] = useState<DirectoryMember[]>([]);
  const [membersLoaded, setMembersLoaded] = useState(false);
  const avatarUrls = useThumbSignedUrls('avatars', members.map(member => member.avatar_path), '128');
  const handleRefresh = async () => {
    // 下拉刷新要拉最新：先清掉第一页缓存，再重挂载重拉。
    invalidateFeedFirstPageCache('feed');
    setRefreshKey(value => value + 1);
    await new Promise(resolve => setTimeout(resolve, 700));
  };
  useEffect(() => {
    let live = true;
    void supabase.rpc('member_directory', { q: '', lim: 30, skip: 0 }).then(({ data, error }) => {
      if (!live) return;
      if (!error && data) setMembers(data as DirectoryMember[]);
      setMembersLoaded(true);
    });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    // 路由搜索词变化（含列表横幅「清除搜索」的 replace 跳转）同步到本层搜索面。
    setFeedQuery(routeQuery);
    if (routeQuery) setTab('feed');
    else if (routeState?.openTab === 'albums') setTab('albums');
  }, [location.state]);

  // fx4 358：搜索框提交（消散动画结束后回调）只更新本层关键词并切到动态页签，
  // PostList 的查询与防抖口径零改动。
  function handleFeedSearch(nextQuery: string) {
    setFeedQuery(nextQuery);
    if (nextQuery) setTab('feed');
  }

  const focusMembers: FocusCardMember[] = members.map(member => ({
    id: member.id,
    name: member.display_name || member.username,
    username: member.username,
    avatarPath: member.avatar_path,
    avatarUrl: member.avatar_path ? (avatarUrls[member.avatar_path]?.thumb ?? avatarUrls[member.avatar_path]?.full) : undefined,
    personality: member.personality,
    signature: member.signature,
  }));

  // fx3 批次4 班级地图：复用同一次 member_directory 响应，不新增请求。
  // 该 RPC 无城市字段，地图走学校点簇模式（成员落在平昌主标记旁，见 fx3MapHelpers）。
  const mapMembers: MapMemberInput[] = members.map(member => ({
    id: member.id,
    name: member.display_name || member.username,
    avatarUrl: member.avatar_path ? (avatarUrls[member.avatar_path]?.thumb ?? avatarUrls[member.avatar_path]?.full) : undefined,
  }));

  // fx3 批次3：170 BentoGridPro 入口便当格（动态/相册切换口径与原 seg 一致，成员计数取真实响应）
  // fx4 366：成员计数小签数字逐位滚动（拆分口径与 memberCountLabel 一致，文本仍作无障碍名）
  const memberMetaParts = splitCountLabel(members.length, MEMBER_DIRECTORY_LIMIT, membersLoaded);
  const bentoEntries: BentoEntry[] = [
    {
      id: 'feed',
      title: '动态',
      subtitle: '班级近况与分享',
      meta: tab === 'feed' ? '当前' : undefined,
      icon: <FeedIcon />,
      size: 'lg',
    },
    {
      id: 'albums',
      title: '相册',
      subtitle: '照片与共同回忆',
      meta: tab === 'albums' ? '当前' : undefined,
      icon: <AlbumIcon />,
      size: 'md',
    },
    {
      id: 'members',
      title: '班级成员',
      subtitle: '点开看看大家',
      meta: memberCountLabel(members.length, MEMBER_DIRECTORY_LIMIT, membersLoaded),
      metaValue: memberMetaParts?.value,
      metaSuffix: memberMetaParts?.suffix,
      icon: <MembersIcon />,
      size: 'sm',
    },
  ];

  function handleBentoAction(action: BentoAction) {
    if (action.type === 'tab') {
      setTab(action.tab);
      return;
    }
    if (action.type === 'scroll-members') {
      const wall = document.getElementById('disc-member-wall');
      if (!wall) return;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      wall.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    }
  }

  return (
    <PullToRefresh onRefresh={handleRefresh}>
    <div className="kb1 kb1-discover">
      {/* fx4 批次5（352）：成员列表页眉背景层——碰撞光束垫在成员墙之下，不遮挡操作 */}
      <div className="fx4-beams-host">
        <BackgroundBeamsWithCollision />
        {/* 效果第二轮批次4 P3：涟漪网格层（点按/移动时短暂活跃，与碰撞光束错峰不双跑） */}
        <RippleGrid />
        <div className="fx4-beams-content">
          {/* fx3 127 BlurFade：成员墙入场（动态卡片在 PostList 内逐条入场，相册入场由下方 369 过渡面板承担） */}
          <BlurFade>
            <MemberWall members={focusMembers} />
          </BlurFade>
        </div>
      </div>
      {/* Dinggao D5（12）：3D 谐振微点波场——发现页视觉中心一处（指针涟漪，离屏暂停）；
          首页首屏 Iridescence 不动，本页碰撞光束与涟漪网格不动，不叠加在同一层。 */}
      <HarmonicWaveField />
      {/* fx3 批次4：158 班级地图（点阵地图 + 平昌主标记 + 成员点簇，成员墙下方） */}
      {membersLoaded && mapMembers.length > 0 && (
        <ClassMap members={mapMembers} capped={members.length >= MEMBER_DIRECTORY_LIMIT} />
      )}
      {/* 效果第二轮批次1：滚动速度字分隔带（速度随滚动变化，离屏暂停） */}
      <ScrollVelocity className="disc-velocity" text="DISCOVER · 动态与相册" baseVelocity={36} />
      <BentoGridPro entries={bentoEntries} activeTab={tab} onAction={handleBentoAction} />
      {/* 效果第二轮批次3 P6：功能云（12 个功能入口，BentoGridPro 三格为页签/成员，互补不重复） */}
      <IconCloud />
      {/* fx4 批次4（358）：动态搜索消散输入——提示语轮换、输入/提交逐字消散，
          提交后切到动态页签并按原 PostList 口径检索；相册页签下提交同样切回动态 */}
      <VanishSearchInput query={feedQuery} onSearch={handleFeedSearch} />
      {/* fx4 批次2（369）：动态/相册内容切换走过渡面板——旧面板淡出位移、新面板淡入上浮、
          高度平滑插值；tab 状态与 BentoGridPro 切换逻辑零改动，refreshKey 只重挂内容不触发面板切换 */}
      <TransitionPanel activeKey={tab} order={['feed', 'albums']}>
        {tab === 'feed' ? <Feed key={`feed-${refreshKey}`} searchQuery={feedQuery} focusPostId={focusPostId} openComposer={openComposer} /> : (
          <Album key={`album-${refreshKey}`} />
        )}
      </TransitionPanel>
    </div>
    </PullToRefresh>
  );
}
