import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import Feed from './Feed';
import Album from './Album';
import PullToRefresh from '../components/PullToRefresh';
import { invalidateFeedFirstPageCache } from '../components/PostList';
import Marquee from '../components/fx/Marquee';
import ScrollVelocity from '../components/fx/ScrollVelocity';
import AnimatedShinyText from '../components/fx3/AnimatedShinyText';
import Popover from '../components/fx3/Popover';
import BlurFade from '../components/fx3/BlurFade';
import { supabase } from '../lib/supabase';
import { useSignedUrls } from '../lib/media';
import './Discover.css';

// member_directory 同一次响应还带 personality / signature（服务端已按隐私开关裁剪，
// 隐藏时为 null），资料预览气泡卡只读展示这两段，不新增请求。
type MarqueeMember = {
  id: string; display_name: string | null; username: string; avatar_path: string | null;
  personality: string | null; signature: string | null;
};

/** 成员头像跑马灯：复用既有 member_directory RPC（与首页同口径），不新增接口。 */
function MemberMarquee() {
  const [members, setMembers] = useState<MarqueeMember[]>([]);
  const avatarUrls = useSignedUrls('avatars', members.map(member => member.avatar_path));
  useEffect(() => {
    let live = true;
    void supabase.rpc('member_directory', { q: '', lim: 30, skip: 0 }).then(({ data, error }) => {
      if (live && !error && data) setMembers(data as MarqueeMember[]);
    });
    return () => { live = false; };
  }, []);
  if (members.length < 4) return null;
  return (
    <div className="disc-member-marquee">
      {/* fx3 批次1：126 AnimatedShinyText 流光徽章（Home/PostList 已有 ShinyText 41，本页用循环流光不冲突） */}
      <AnimatedShinyText text="班级成员" className="disc-member-marquee-label" base="#7a8894" shine="#e8eef4" />
      <Marquee duration={38} repeat={3}>
        {members.map(member => {
          const name = member.display_name || member.username;
          const avatarUrl = member.avatar_path ? avatarUrls[member.avatar_path] : null;
          return (
            <Popover
              key={member.id}
              triggerClassName="disc-member-chip"
              triggerLabel={`查看${name}的资料预览`}
              label={`${name}的资料预览`}
              trigger={(
                <>
                  {avatarUrl
                    ? <img className="disc-member-avatar" src={avatarUrl} alt="" loading="lazy" />
                    : <span className="disc-member-avatar disc-member-avatar-fallback">{(name || '成').slice(0, 1)}</span>}
                  {name}
                </>
              )}
            >
              <div className="fx3-member-preview-head">
                {avatarUrl
                  ? <img className="fx3-member-preview-avatar" src={avatarUrl} alt="" loading="lazy" />
                  : <span className="fx3-member-preview-avatar fx3-member-preview-avatar-fallback">{(name || '成').slice(0, 1)}</span>}
                <div className="fx3-member-preview-names">
                  <span className="fx3-member-preview-name">{name}</span>
                  <span className="fx3-member-preview-username">@{member.username}</span>
                </div>
              </div>
              {member.personality && <span className="fx3-member-preview-personality">{member.personality}</span>}
              {member.signature && <p className="fx3-member-preview-signature">{member.signature}</p>}
              <Link className="fx3-member-preview-link" to={`/members/${member.id}`} aria-label={`查看${name}的主页`}>查看主页</Link>
            </Popover>
          );
        })}
      </Marquee>
    </div>
  );
}

// 动态 + 相册合并为一页，内部切换
export default function Discover() {
  const location = useLocation();
  const routeState = location.state as { openTab?: string; searchQuery?: string; focusPostId?: number } | null;
  const [searchParams] = useSearchParams();
  const searchQuery = typeof routeState?.searchQuery === 'string' ? routeState.searchQuery : '';
  const postParam = Number(searchParams.get('post'));
  const focusPostId = Number.isInteger(postParam) && postParam > 0
    ? postParam
    : typeof routeState?.focusPostId === 'number' && Number.isInteger(routeState.focusPostId)
      ? routeState.focusPostId : null;
  const openComposer = searchParams.get('compose') === '1';
  const [tab, setTab] = useState<'feed' | 'albums'>(() => routeState?.openTab === 'albums' && !searchQuery ? 'albums' : 'feed');
  // 下拉刷新：PostList / Album 的拉取只在挂载时跑，文件范围不改它们，
  // 这里用 key 换掉当前子页强制重挂载重拉。PostList 内部没有共享的
  // loading 状态可等，指示条至少停留 700ms 再回弹。
  const [refreshKey, setRefreshKey] = useState(0);
  const handleRefresh = async () => {
    // 下拉刷新要拉最新：先清掉第一页缓存，再重挂载重拉。
    invalidateFeedFirstPageCache('feed');
    setRefreshKey(value => value + 1);
    await new Promise(resolve => setTimeout(resolve, 700));
  };
  useEffect(() => {
    if (searchQuery) setTab('feed');
    else if (routeState?.openTab === 'albums') setTab('albums');
  }, [location.state]);
  return (
    <PullToRefresh onRefresh={handleRefresh}>
    <div>
      {/* fx3 127 BlurFade：成员条与相册卡片列表入场（动态卡片在 PostList 内逐条入场） */}
      <BlurFade>
        <MemberMarquee />
      </BlurFade>
      {/* 效果第二轮批次1：滚动速度字分隔带（速度随滚动变化，离屏暂停） */}
      <ScrollVelocity className="disc-velocity" text="DISCOVER · 动态与相册" baseVelocity={36} />
      <div className="seg" style={{ margin: '2px 0 2px' }}>
        <button type="button" className={tab === 'feed' ? 'on' : ''} onClick={() => setTab('feed')}>动态</button>
        <button type="button" className={tab === 'albums' ? 'on' : ''} onClick={() => setTab('albums')}>相册</button>
      </div>
      {tab === 'feed' ? <Feed key={`feed-${refreshKey}`} searchQuery={searchQuery} focusPostId={focusPostId} openComposer={openComposer} /> : (
        <BlurFade key={`album-fade-${refreshKey}`}>
          <Album key={`album-${refreshKey}`} />
        </BlurFade>
      )}
    </div>
    </PullToRefresh>
  );
}
