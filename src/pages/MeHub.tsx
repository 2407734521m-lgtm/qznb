import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth';
import { useSignedUrl, useThumbSignedUrls } from '../lib/media';
import './MeHub.css';
import './MeHub.polish.css';
import LargeTitleBar from '../components/LargeTitleBar';
import SettingIcon, { SETTING_ICON_TONES } from '../components/SettingIcon';
import { ME_QUICK_ENTRIES } from '../lib/meQuickEntries';
import NumberTicker from '../components/fx/NumberTicker';
import MyFeedCard from '../components/MyFeedCard';
import { fetchMyFeed, feedItemTarget, type FeedItem, type FeedPostItem } from '../lib/myFeed';
import AppealButton from '../components/AppealButton';
import GameBadge from '../components/GameBadge';
import BubbleMenu, { type BubbleMenuItem } from '../components/fx4/BubbleMenu';
import PointsBadgesSection from '../components/PointsBadgesSection';
import CreditSection from '../components/CreditSection';
import MoltenMetal from '../components/fx4/MoltenMetal';
import { BellRingIcon } from '../components/fx6/icons/FreeFxIcons';
import { slideConfirmDialog } from '../lib/dialog';

type GameProfile = { game_name: string; rank: string | null; status: string };
type ModerationRestriction = {
  action_type: 'community_mute' | 'chat_mute' | 'interaction_suspend';
  reason: string;
  created_at: string;
  expires_at: string | null;
};
type AccountStatus = {
  joined: boolean | null;
  banned_until: string | null;
  restrictions: ModerationRestriction[];
};

function formatStatusExpiry(value: string | null) {
  if (!value) return '期限：长期，直到管理员解除';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return `期限：${date.toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  })}`;
}

const restrictionCopy: Record<ModerationRestriction['action_type'], { title: string; detail: string }> = {
  community_mute: {
    title: '社区发布与互动已禁用',
    detail: '暂时无法发布动态、评论或点赞。',
  },
  chat_mute: {
    title: '私聊功能已禁用',
    detail: '暂时无法发送私聊消息。',
  },
  interaction_suspend: {
    title: '全站互动功能已受限',
    detail: '动态、评论、私聊等互动功能暂不可用。',
  },
};
export default function MeHub() {
  const nav = useNavigate();
  const me = useAuth().session!.user.id;
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [profileTitle, setProfileTitle] = useState<string | null>(null);
  const [titlePublic, setTitlePublic] = useState<boolean | null>(null);
  const [gamePublic, setGamePublic] = useState<boolean | null>(null);
  const [gameProfile, setGameProfile] = useState<GameProfile | null>(null);
  const [accountStatus, setAccountStatus] = useState<AccountStatus | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [stats, setStats] = useState({ posts: 0, comments: 0, photos: 0, likes: 0, loading: true });
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState('');
  const [pending, setPending] = useState<{ greetings: number; notices: number } | null>(null);
  // fx4 235 BubbleMenu：快捷气泡开关，子气泡与下方网格共用 ME_QUICK_ENTRIES 与同一导航。
  const [bubbleOpen, setBubbleOpen] = useState(false);
  // 退出登录：原 Dock 快捷面板里的入口已随面板删掉（2026-12-13 用户定），
  // 落点改到「我的」页底部；仍走滑动确认、只退当前设备，退出逻辑不动。
  async function handleLogout() {
    if (!(await slideConfirmDialog('确定退出登录吗？退出后需要重新登录才能进入。', { danger: true, confirmText: '退出登录' }))) return;
    await supabase.auth.signOut({ scope: 'local' });
  }
  const feedImageUrls = useThumbSignedUrls('media', feed.filter((item): item is FeedPostItem => item.kind === 'post').map(item => item.image_url), '480');
  const avUrl = useSignedUrl('avatars', avatar);
  const activeRestrictions = accountStatus?.restrictions ?? [];
  const accountCondition = accountStatus?.banned_until
    ? 'banned'
    : activeRestrictions.length > 0
      ? 'restricted'
      : accountStatus?.joined === false
        ? 'not-member'
        : 'normal';

  useEffect(() => {
    let alive = true;
    (async () => {
      const [profileResult, gameResult, accountResult, privacyResult] = await Promise.all([
        supabase.from('profiles')
          .select('display_name, username, avatar_path, profile_title, created_at')
          .eq('id', me).maybeSingle(),
        supabase.from('game_profiles')
          .select('game_name, rank, status')
          .eq('profile_id', me).maybeSingle(),
        (supabase as any).rpc('my_account_status'),
        supabase.from('profile_privacy')
          .select('show_title, show_game_profile')
          .eq('profile_id', me).maybeSingle(),
      ]);
      if (!alive) return;

      // If the profile-title migration has not reached this environment yet,
      // keep the core identity fields visible instead of failing the whole card.
      let profileData = profileResult.data as any;
      if (profileResult.error) {
        const fallback = await supabase.from('profiles')
          .select('display_name, username, avatar_path, created_at')
          .eq('id', me).maybeSingle();
        if (!alive) return;
        profileData = fallback.data as any;
      }
      if (profileData) {
        setName(profileData.display_name || profileData.username || '');
        setUsername(profileData.username || '');
        setAvatar(profileData.avatar_path ?? null);
        setProfileTitle(profileData.profile_title ?? null);
      }
      if (!gameResult.error && gameResult.data) {
        setGameProfile(gameResult.data as GameProfile);
      }
      if (!privacyResult.error && privacyResult.data) {
        setTitlePublic(!!(privacyResult.data as any).show_title);
        setGamePublic(!!(privacyResult.data as any).show_game_profile);
      }
      if (!accountResult.error && accountResult.data) {
        const status = accountResult.data as Partial<AccountStatus>;
        setAccountStatus({
          joined: typeof status.joined === 'boolean' ? status.joined : null,
          banned_until: typeof status.banned_until === 'string' ? status.banned_until : null,
          restrictions: Array.isArray(status.restrictions) ? status.restrictions as ModerationRestriction[] : [],
        });
      }
      const [postRows, commentCount, photoCount] = await Promise.all([
        supabase.from('posts').select('id').eq('author_id', me).is('deleted_at', null),
        supabase.from('comments').select('id', { count: 'exact', head: true }).eq('author_id', me).is('deleted_at', null),
        supabase.from('album_photos').select('id', { count: 'exact', head: true }).eq('uploaded_by', me).is('deleted_at', null),
      ]);
      const ownPostIds = (postRows.data ?? []).map((post: any) => post.id);
      let likes = 0;
      if (ownPostIds.length) {
        const { count: likeCount } = await supabase.from('post_likes').select('id', { count: 'exact', head: true }).in('post_id', ownPostIds);
        likes = likeCount ?? 0;
      }
      if (alive) {
        setStats({ posts: ownPostIds.length, comments: commentCount.count ?? 0, photos: photoCount.count ?? 0, likes, loading: false });
      }
    })().catch(() => {
      if (alive) setStats(current => ({ ...current, loading: false }));
    });
    return () => { alive = false; };
  }, [me]);

  // 待处理提示：未读留言（通知 type=greeting）+ 其他未读通知，口径与全站红点一致（notifications.is_read）。
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [greetingResult, totalResult] = await Promise.all([
          supabase.from('notifications').select('id', { count: 'exact', head: true })
            .eq('profile_id', me).eq('is_read', false).eq('type', 'greeting'),
          supabase.from('notifications').select('id', { count: 'exact', head: true })
            .eq('profile_id', me).eq('is_read', false),
        ]);
        if (!alive || greetingResult.error || totalResult.error) return;
        const greetings = greetingResult.count ?? 0;
        const total = totalResult.count ?? 0;
        setPending({ greetings, notices: Math.max(0, total - greetings) });
      } catch { /* 查询失败就不显示提示，不打扰 */ }
    })();
    return () => { alive = false; };
  }, [me]);

  useEffect(() => {
    let alive = true;
    (async () => {
      setFeedLoading(true);
      try {
        const items = await fetchMyFeed(me);
        if (!alive) return;
        setFeed(items);
      } catch {
        if (alive) setFeedError('我的发布暂时无法加载，请稍后再试。');
      } finally {
        if (alive) setFeedLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [me]);

  const feedCounts = {
    all: feed.length,
    post: feed.filter(item => item.kind === 'post').length,
    love: feed.filter(item => item.kind === 'love').length,
    answer: feed.filter(item => item.kind === 'answer').length,
  };
  // 个人中心只预览最近 2 条，完整列表在内容管理页「我的发布」页签。
  const shownFeed = feed.slice(0, 2);

  const statNum = (value: number, loading: boolean) => loading
    ? <span className="fx-skel-wrap" style={{ display: 'inline-block', width: 26, height: 20, verticalAlign: 'middle' }}><span className="fx-skel" style={{ display: 'block', width: '100%', height: '100%' }} /></span>
    : <NumberTicker value={value} />;

  function openFeedItem(item: FeedItem) {
    const target = feedItemTarget(item);
    nav(target.to, target.state ? { state: target.state } : undefined);
  }

  return (
    <main className="page me-hub">
      {/*
        大标题收起：LargeTitleBar 必须直接挂在页面滚动流里——.me-hub-hero 有
        overflow:hidden，吸顶条放卡片里会被裁在卡片范围内、滚走后留不住。
        所以标题移到 hero 卡片上方（与首页/发现页同一 pattern）；副标题不另写，
        身份信息都在下方头像旁的身份区里。
      */}
      <LargeTitleBar title="个人中心" headerClassName="me-hub-large-title"
        action={(
          <button type="button" className="me-hub-settings-gear" aria-label="设置"
            onClick={() => nav('/me/settings')}>
            <SettingIcon name="settings" size={21} />
          </button>
        )} />
      <section className="me-hub-hero">
        {/* fx4 批次5（293）：顶部熔融金属背景带，内容在其上正常排布 */}
        <MoltenMetal />
        <div className="me-hub-profile">
          <button className="me-hub-avatar" onClick={() => nav('/members/' + me)} aria-label="打开我的个人主页">
            {avUrl ? <img src={avUrl} alt="个人头像" /> : <span>{(name || '我').slice(0, 1)}</span>}
          </button>
          <div className="me-hub-identity">
            <div className="me-hub-identity-name-row">
              <strong>{name || '我的账号'}</strong>
              {accountStatus && accountCondition !== 'normal' && (
                <span className={`me-hub-account-pill is-${accountCondition}`}>
                  {accountCondition === 'banned'
                    ? '账号已封禁'
                    : accountCondition === 'not-member'
                      ? '尚未加入成员'
                      : '账号功能受限'}
                </span>
              )}
            </div>
            <span className="me-hub-identity-handle">{username ? '@' + username : '班级成员'}</span>
            <span className="me-hub-identity-desc">管理你的资料、内容与账号设置</span>
            <div className="me-hub-identity-badges">
              {profileTitle ? (
                <button type="button" className="me-hub-title-chip" onClick={() => nav('/me/growth')} aria-label="管理社区荣誉">
                  <span className="me-hub-title-star" aria-hidden="true">✦</span>{profileTitle}
                  {titlePublic === false && <em className="me-hub-chip-note">未公开</em>}
                </button>
              ) : (
                <button type="button" className="me-hub-title-chip is-guide" onClick={() => nav('/me/growth')}>
                  <span aria-hidden="true">✦</span>选择社区荣誉
                </button>
              )}
              {gameProfile?.status === 'approved' ? (
                <>
                  <GameBadge gameName={gameProfile.game_name} rank={gameProfile.rank} size="sm" effect="full"
                    onClick={() => nav('/me/edit?sec=game')} ariaLabel="编辑游戏称号" />
                  {gamePublic === false && <span className="me-hub-game-private-note">游戏称号 · 仅自己可见</span>}
                </>
              ) : gameProfile?.status === 'pending' ? (
                <button type="button" className="me-hub-game-chip is-pending" onClick={() => nav('/me/edit?sec=game')}>游戏称号 · 等待复核</button>
              ) : gameProfile?.status === 'rejected' ? (
                <button type="button" className="me-hub-game-chip is-rejected" onClick={() => nav('/me/edit?sec=game')}>游戏称号 · 需要修改</button>
              ) : (
                <button type="button" className="me-hub-game-chip is-guide" onClick={() => nav('/me/edit?sec=game')}>添加游戏称号</button>
              )}
            </div>
          </div>
          <button type="button" className="me-hub-home-link" onClick={() => nav('/members/' + me)} aria-label="查看我的个人主页">
            <span>个人主页</span><span aria-hidden="true">›</span>
          </button>
        </div>
        {accountStatus && (accountStatus.banned_until || accountStatus.joined === false || activeRestrictions.length > 0) && (
          <div className="me-hub-status-stack" role="status" aria-label="账号限制与处理状态">
            {accountStatus.banned_until && (
              <div className="me-hub-status-alert is-banned">
                <span className="me-hub-status-icon" aria-hidden="true">!</span>
                <div>
                  <strong>账号已被封禁</strong>
                  <p>当前账号的登录访问受到限制。{formatStatusExpiry(accountStatus.banned_until)}</p>
                </div>
              </div>
            )}
            {accountStatus.joined === false && !accountStatus.banned_until && (
              <div className="me-hub-status-alert is-not-member">
                <span className="me-hub-status-icon" aria-hidden="true">i</span>
                <div>
                  <strong>当前账号尚未加入成员</strong>
                  <p>这表示成员资格尚未启用，不代表账号被封禁。部分成员功能可能无法使用。</p>
                </div>
              </div>
            )}
            {activeRestrictions.map((restriction, restrictionIndex) => {
              const copy = restrictionCopy[restriction.action_type];
              if (!copy) return null;
              return (
                <div className="me-hub-status-alert is-restricted" key={restriction.action_type + restriction.created_at}>
                  <span className="me-hub-status-icon" aria-hidden="true">!</span>
                  <div>
                    <strong>{copy.title}</strong>
                    <p>{copy.detail}</p>
                    <p>处理原因：{restriction.reason}</p>
                    <small>{formatStatusExpiry(restriction.expires_at)}</small>
                    {restrictionIndex === 0 && (
                      <div style={{ marginTop: 8 }}>
                        <AppealButton targetType="discipline" targetId={me} />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {pending && (pending.greetings > 0 || pending.notices > 0) && (
        <div className="me-hub-pending" role="status" aria-label="待处理事项">
          <span className="me-hub-pending-dot" aria-hidden="true" />
          {pending.greetings > 0 && (
            <button type="button" className="me-hub-pending-link" onClick={() => nav('/greetings')}>
              你有 {pending.greetings} 条未读留言
            </button>
          )}
          {pending.greetings > 0 && pending.notices > 0 && <span className="me-hub-pending-sep" aria-hidden="true">·</span>}
          {pending.notices > 0 && (
            <>
              <BellRingIcon ring size={15} />
              <button type="button" className="me-hub-pending-link" onClick={() => nav('/me/notifications')}>
                {pending.greetings > 0 ? `还有 ${pending.notices} 条未读通知` : `你有 ${pending.notices} 条未读通知`}
              </button>
            </>
          )}
          <span className="me-hub-pending-arrow" aria-hidden="true">›</span>
        </div>
      )}

      <section className="me-hub-stats" aria-label="我的社区数据">
        <div className="me-hub-stat-grid">
          <button onClick={() => nav('/me/posts')}>
            <strong>{statNum(stats.posts, stats.loading)}</strong><span>我的动态</span>
          </button>
          <button onClick={() => nav('/me/content?tab=interactions&sub=comments')}>
            <strong>{statNum(stats.comments, stats.loading)}</strong><span>我的评论</span>
          </button>
          <button onClick={() => nav('/me/content?tab=interactions&sub=likes')}>
            <strong>{statNum(stats.likes, stats.loading)}</strong><span>收到点赞</span>
          </button>
          <button onClick={() => nav('/albums')}>
            <strong>{statNum(stats.photos, stats.loading)}</strong><span>照片</span>
          </button>
          <button onClick={() => nav('/love-wall?mine=1')}>
            <strong>{statNum(feedCounts.love, feedLoading)}</strong><span>表白投稿</span>
          </button>
          <button onClick={() => nav('/questions')}>
            <strong>{statNum(feedCounts.answer, feedLoading)}</strong><span>匿名回答</span>
          </button>
        </div>
      </section>

      {/* 工单 #55 第 11 批（509 + 505）：我的积分 / 徽章——当前等级、进度条、徽章墙、账本、积分榜入口。 */}
      <PointsBadgesSection postCount={stats.posts} likeCount={stats.likes} />

      {/* 工单 #55 第 12 批（516 + 518）：我的信用分——分数、等级、变动记录、受限时申诉入口。 */}
      <CreditSection />

      <section className="me-hub-quick" aria-label="快捷入口">
        <header className="me-hub-quick-head">
          <h2>快捷入口</h2>
          {/* fx4 235：气泡是快捷层，原网格列表保留；子气泡点按走与网格完全相同的导航。 */}
          <BubbleMenu
            open={bubbleOpen}
            panelId="me-hub-bubble-menu"
            onToggle={() => setBubbleOpen(value => !value)}
            items={ME_QUICK_ENTRIES.map((entry): BubbleMenuItem => ({
              id: entry.label,
              label: entry.label,
              icon: <SettingIcon name={entry.icon} size={22} />,
            }))}
            onSelect={item => {
              const entry = ME_QUICK_ENTRIES.find(candidate => candidate.label === item.id);
              setBubbleOpen(false);
              if (entry) nav(entry.href(me));
            }}
          />
        </header>
        <div className="me-hub-quick-grid">
          {ME_QUICK_ENTRIES.map((entry) => (
            <button key={entry.label} type="button" className="me-hub-quick-item" onClick={() => nav(entry.href(me))}>
              <span className="me-hub-quick-icon" style={{ background: SETTING_ICON_TONES[entry.icon] }}><SettingIcon name={entry.icon} size={22} /></span>
              <strong>{entry.label}</strong>
            </button>
          ))}
        </div>
      </section>

      <section className="me-hub-feed" aria-label="我的发布">
        <header className="me-hub-feed-head">
          <div><h2>我的发布</h2><p>最近发布</p></div>
          <div className="me-hub-feed-head-side">
            <span className="me-hub-feed-count">共 {feedCounts.all} 条</span>
            <button type="button" className="me-hub-feed-all" onClick={() => nav('/me/content?tab=posts')} aria-label="查看全部发布">
              查看全部<span aria-hidden="true"> ›</span>
            </button>
          </div>
        </header>
        {feedError && <p className="me-hub-feed-note" role="status">{feedError}</p>}
        {feedLoading ? (
          <div className="me-hub-feed-note">正在加载我的发布…</div>
        ) : shownFeed.length === 0 ? (
          <div className="me-hub-feed-empty">
            <strong>还没有发布内容</strong>
            <p>先去逛逛，看看同学们都在聊什么。</p>
            <button type="button" className="me-hub-feed-explore" onClick={() => nav('/explore')}>去逛逛</button>
          </div>
        ) : (
          <div className="me-hub-feed-list">
            {shownFeed.map(item => (
              <MyFeedCard key={`${item.kind}-${item.id}`} item={item}
                imageUrl={item.kind === 'post' && item.image_url ? (feedImageUrls[item.image_url]?.thumb ?? feedImageUrls[item.image_url]?.full) : undefined}
                imageFallbackUrl={item.kind === 'post' && item.image_url && feedImageUrls[item.image_url]?.thumb ? feedImageUrls[item.image_url]?.full : undefined}
                onOpen={openFeedItem} />
            ))}
          </div>
        )}
      </section>

      <button type="button" className="me-hub-logout" onClick={() => void handleLogout()}>
        退出登录
      </button>
    </main>
  );
}
