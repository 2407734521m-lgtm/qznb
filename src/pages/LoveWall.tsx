import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { fetchMembersByIds } from '../lib/memberDirectory';
import { useAuth } from '../auth';
import { confirmDialog, promptDialog, alertDialog } from '../lib/dialog';
import { toast } from 'sonner';
import { getSignedUrls, downscaleImage, makeThumbFile, thumbPathFor, uploadThumbBestEffort, uploadWithProgress } from '../lib/media';
import { timeAgo } from '../lib/time';
import BlurImg from '../components/fx/BlurImg';
import FallingText from '../components/fx3/FallingText';
import SmoothProgress from '../components/fx/SmoothProgress';
import { FeedSkeleton, useDelayedLoading } from '../components/fx/Skeleton';
import FreeFxLoader from '../components/fx6/loaders/FreeFxLoaders';
import { fetchReviewEstimates, estimateText, type ReviewEstimates } from '../lib/reviewEstimate';
import { moderationBlockMessage, hasPendingReport } from '../lib/moderation';
import { fetchRouteData, invalidateRouteDataCache, prefetchRouteData } from '../lib/routeDataCache';
import { invalidateHomeCache } from './Home';
import OptionSheet from '../components/OptionSheet';
import AppealButton from '../components/AppealButton';
import Daily from './Daily';
import { loveCategoryColor } from '../lib/loveCategories';
import Particles from '../components/fx/Particles';
import PulsatingButton from '../components/fx/PulsatingButton';
import TextRevealCard from '../components/fx4/TextRevealCard';
import StackCards, { type StackCardItem } from '../components/fx/StackCards';
import { openPhotoGallery } from '../components/photoGallery';
import { stripRichText } from '../lib/richText';
import { GlassTabs, GlassActionButton } from '../components/liquid-glass';
import { Checkbox } from '../components/liquid-glass/controls/Checkbox';

// 公开列表来自 love_wall_published()，不含 author_id；自己的投稿来自表查询，只含自己的 author_id。
type PublicPost = { id: string; recipient_name: string | null; category: string; content: string; is_anonymous: boolean; author_display_name: string | null; status: string; created_at: string };
type MyPost = { id: string; author_id: string; recipient_name: string | null; category: string; content: string; is_anonymous: boolean; status: string; created_at: string };
type MediaRow = { id: string; post_id: string; path: string; kind: string; sort: number };
type MediaItem = MediaRow & { url?: string; fullUrl?: string };
type CommentRow = { id: string; post_id: string; author_id: string; content: string; created_at: string; deleted_at: string | null };
type CommentItem = CommentRow & { name: string };
type RecipientOption = { id: string; username: string; display_name: string | null };

const MAX_IMAGES = 9;
const ALLOWED_MEDIA_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/avif',
  'video/mp4', 'video/webm', 'video/quicktime', 'video/ogg', 'video/x-m4v', 'video/3gpp',
]);
const MAX_VIDEOS = 3;

const categories = ['暗恋心事', '认真表白', '感谢与祝福', '毕业寄语'];

// 公开表白列表缓存：切页回来直接显示，不用等重拉；本地投稿/删除后清掉。
// 只缓存公开列表（love_wall_published），自己的投稿每次照常拉。
const LOVE_WALL_KEY = 'love-wall-published';

async function queryLoveWallPublished(): Promise<PublicPost[]> {
  const { data, error } = await supabase.rpc('love_wall_published');
  if (error) throw error;
  return (data || []) as PublicPost[];
}

/** 导航预取用：Dock/顶栏按下时先把公开列表拉进缓存，切页挂载直接命中。 */
export function prefetchLoveWallData(): void {
  prefetchRouteData(LOVE_WALL_KEY, queryLoveWallPublished);
}

/** 本地投稿/删除后清掉，下一拉取回最新。 */
export function invalidateLoveWallCache(): void {
  invalidateRouteDataCache(LOVE_WALL_KEY);
}
async function cleanupUnlinkedLoveMedia(paths: string[]): Promise<boolean> {
  if (!paths.length) return false;
  // 写入请求可能已在服务端成功但客户端超时；先保留已被附件记录引用的文件。
  const { data: linkedRows, error: lookupError } = await supabase.rpc('love_wall_media_paths_referenced' as any, {
    p_paths: paths,
  });
  if (lookupError) return true;
  const linked = new Set((linkedRows ?? []).map((row: { path: string }) => row.path));
  const unlinked = paths.filter(path => !linked.has(path));
  if (!unlinked.length) return false;
  const { error: removeError } = await supabase.storage.from('media').remove(unlinked);
  return Boolean(removeError);
}

export default function LoveWall() {
  const { session } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: 'confessions' | 'posts' = searchParams.get('tab') === 'posts' ? 'posts' : 'confessions';
  const switchTab = (tab: 'confessions' | 'posts') => {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      if (tab === 'posts') next.set('tab', 'posts');
      else next.delete('tab');
      return next;
    });
  };
  const [posts, setPosts] = useState<PublicPost[]>([]);
  const [loading, setLoading] = useState(true);
  const showSkeleton = useDelayedLoading(loading);
  const [myPosts, setMyPosts] = useState<MyPost[]>([]);
  const [content, setContent] = useState('');
  const [recipientId, setRecipientId] = useState('');
  const [recipientLabel, setRecipientLabel] = useState('');
  const [recipientSearch, setRecipientSearch] = useState('');
  const [recipientOptions, setRecipientOptions] = useState<RecipientOption[]>([]);
  const [category, setCategory] = useState(categories[0]);
  const [busy, setBusy] = useState(false);
  const [upPct, setUpPct] = useState<Record<number, number>>({});
  const [notice, setNotice] = useState('');
  const [formErr, setFormErr] = useState('');
  const [mine, setMine] = useState(searchParams.get('mine') === '1');
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [anon, setAnon] = useState(true);
  const [mediaByPost, setMediaByPost] = useState<Record<string, MediaItem[]>>({});
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'stack'>('list');
  const [commentsByPost, setCommentsByPost] = useState<Record<string, CommentItem[]>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [cBusy, setCBusy] = useState(false);
  const [editingComment, setEditingComment] = useState<{ id: string; text: string } | null>(null);
  const [savingComment, setSavingComment] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [estimates, setEstimates] = useState<ReviewEstimates | null>(null);
  const [pick, setPick] = useState<{ file: File; kind: 'image' | 'video'; url: string }[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  async function load() {
    let pubList: PublicPost[];
    try {
      // 公开列表走 5 分钟内存缓存：切页回来直接显示，不等重拉。
      pubList = await fetchRouteData(LOVE_WALL_KEY, queryLoveWallPublished);
    } catch {
      setNotice('暂时无法加载表白墙，请稍后再试。'); setLoading(false); return;
    }
    setPosts(pubList);
    let mineList: MyPost[] = [];
    if (session) {
      const { data: mineData } = await supabase.from('love_wall_posts')
        .select('id,author_id,recipient_name,category,content,is_anonymous,status,created_at')
        .eq('author_id', session.user.id)
        .order('created_at', { ascending: false }).limit(100);
      mineList = (mineData || []) as MyPost[];
      setMyPosts(mineList);
      if (mineList.some(x => x.status === 'pending')) setEstimates(await fetchReviewEstimates());
      else setEstimates(null);
    } else {
      setMyPosts([]);
      setEstimates(null);
    }
    const ids = [...pubList.map(x => x.id), ...mineList.map(x => x.id)];
    if (ids.length) {
      const { data: mrows } = await supabase.rpc('love_wall_media_for_posts' as any, { p_post_ids: ids });
      const rows = ((mrows || []) as MediaRow[]).filter(row => typeof row.path === 'string' && row.path.length > 0);
      if (rows.length) {
        // 列表签小图 + 原图两份：墙上网格用小图，点开画廊用原图；旧图无小图时回落原图。
        const thumbPaths = rows.map(r => thumbPathFor(r.path, '480')).filter((p): p is string => !!p);
        const signed = await getSignedUrls('media', [...rows.map(r => r.path), ...thumbPaths]).catch(() => ({} as Record<string, string>));
        const grouped: Record<string, MediaItem[]> = {};
        rows.forEach(r => {
          const tp = thumbPathFor(r.path, '480');
          (grouped[r.post_id] = grouped[r.post_id] || []).push({ ...r, url: (tp ? signed[tp] : undefined) ?? signed[r.path], fullUrl: signed[r.path] });
        });
        setMediaByPost(grouped);
      } else setMediaByPost({});
      const { data: crows } = await supabase.from('love_wall_comments')
        .select('post_id').in('post_id', ids).is('deleted_at', null);
      const cc: Record<string, number> = {};
      (crows || []).forEach(r => { cc[r.post_id] = (cc[r.post_id] || 0) + 1; });
      setCounts(cc);
    } else {
      setMediaByPost({});
      setCounts({});
    }
    setLoading(false);
  }
  useEffect(() => { void load(); }, [session?.user.id]);

  useEffect(() => {
    if (!composing || !session) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      const { data } = await supabase.rpc('member_directory', {
        q: recipientSearch.trim(), lim: 50, skip: 0,
      });
      if (!active) return;
      setRecipientOptions(((data || []) as RecipientOption[]).filter(p => p.id !== session.user.id));
    }, 220);
    return () => { active = false; window.clearTimeout(timer); };
  }, [composing, recipientSearch, session?.user.id]);

  useEffect(() => {
    if (!session) { setIsAdmin(false); return; }
    supabase.rpc('my_role').then(({ data }) => setIsAdmin(data === 'admin' || data === 'super_admin'));
  }, [session]);

  // 从首页「写表白」直达：?compose=1 时直接打开写表白弹窗。
  const composeOpenedRef = useRef(false);

  useEffect(() => {
    if (searchParams.get('compose') !== '1' || composeOpenedRef.current) return;
    composeOpenedRef.current = true;
    void openCompose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  async function openCompose() {
    setFormErr('');
    // 匿名开关的默认值取个人隐私设置（表白墙隐藏姓名）：读取失败或设置缺失时默认匿名。
    if (session) {
      const { data: privRow } = await supabase.from('profile_privacy').select('hide_love_wall_name').eq('profile_id', session.user.id).single();
      setAnon(privRow?.hide_love_wall_name !== false);
    }
    setRecipientId(''); setRecipientLabel(''); setRecipientSearch('');
    setComposing(true);
  }

  async function toggleComments(postId: string) {
    if (openId === postId) { setOpenId(null); return; }
    setOpenId(postId);
    if (commentsByPost[postId]) return;
    const { data } = await supabase.from('love_wall_comments')
      .select('id,post_id,author_id,content,created_at,deleted_at')
      .eq('post_id', postId).is('deleted_at', null).order('created_at');
    const rows = (data || []) as CommentRow[];
    const ids = [...new Set(rows.map(r => r.author_id))];
    const names: Record<string, string> = {};
    if (ids.length) {
      // R1：普通成员直读他人 profiles 行会被 RLS 静默过滤，评论者名会掉成“班级同学”，改走 member_directory RPC。
      const found = await fetchMembersByIds(ids);
      Object.values(found).forEach(pr => { names[pr.id] = pr.display_name || pr.username || '班级同学'; });
    }
    setCommentsByPost(prev => ({ ...prev, [postId]: rows.map(r => ({ ...r, name: names[r.author_id] || '班级同学' })) }));
  }

  // A5：表白墙此前没有举报入口（动态有、表白墙没有）。帖子与评论共用 reports 表，
  // target_type 用 'love_wall' / 'love_wall_comment'，后台审核中心按类型通用展示与搜索。
  async function reportLove(targetType: 'love_wall' | 'love_wall_comment', targetId: string, label: string) {
    if (!session) return;
    const reason = await promptDialog(`举报${label}，请输入原因：`);
    if (!reason || !reason.trim()) return;
    // F7：已有待处理举报时不再重复提交。
    if (await hasPendingReport(session.user.id, targetType, targetId)) {
      alertDialog('你已提交过针对该内容的待处理举报，请等待管理员审核。');
      return;
    }
    const { error } = await supabase.from('reports').insert({
      reporter_id: session.user.id, target_type: targetType, target_id: targetId, reason: reason.trim().slice(0, 200),
    });
    if (error) alertDialog('举报失败：' + error.message);
    else toast.success('已举报，管理员会处理');
  }

  async function sendComment(postId: string) {    if (!session || cBusy) return;
    const text = (drafts[postId] || '').trim();
    if (!text) return;
    setCBusy(true);
    const { data, error } = await supabase.from('love_wall_comments')
      .insert({ post_id: postId, author_id: session.user.id, content: text })
      .select('id,post_id,author_id,content,created_at,deleted_at').single();
    setCBusy(false);
    if (error || !data) { setNotice('评论发送失败，请稍后再试；若一直失败请反馈给管理员。'); return; }
    const row = data as CommentRow;
    setCommentsByPost(prev => ({ ...prev, [postId]: [...(prev[postId] || []), { ...row, name: '我' }] }));
    setCounts(prev => ({ ...prev, [postId]: (prev[postId] || 0) + 1 }));
    setDrafts(prev => ({ ...prev, [postId]: '' }));
  }

  function beginEditComment(c: CommentItem) {
    if (!session || c.author_id !== session.user.id) return;
    setEditingComment({ id: c.id, text: c.content });
    setNotice('');
  }

  async function saveEditComment(c: CommentItem) {
    if (!session || c.author_id !== session.user.id || savingComment) return;
    const content = editingComment !== null && editingComment.id === c.id ? editingComment.text.trim() : '';
    if (!content) { setNotice('评论内容不能为空。'); return; }
    if (content.length > 300) { setNotice('评论最多 300 个字。'); return; }

    setSavingComment(true);
    try {
      const { data, error } = await supabase.from('love_wall_comments')
        .update({ content })
        .eq('id', c.id)
        .eq('author_id', session.user.id)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('评论不存在或当前账号没有编辑权限。');
      setCommentsByPost(prev => ({
        ...prev,
        [c.post_id]: (prev[c.post_id] || []).map(item => item.id === c.id ? { ...item, content } : item),
      }));
      setEditingComment(null);
      setNotice('评论已更新。');
    } catch (error) {
      setNotice('保存评论失败：' + (error instanceof Error ? error.message : '请稍后重试。'));
    } finally {
      setSavingComment(false);
    }
  }

  async function deleteComment(c: CommentItem) {
    // H1：非管理员删评论时限定作者本人；管理员走原无条件路径（RLS 再作最终授权）。
    let query = supabase.from('love_wall_comments')
      .update({ deleted_at: new Date().toISOString() }).eq('id', c.id);
    if (!isAdmin && session) query = query.eq('author_id', session.user.id);
    const { error } = await query;
    if (error) { setNotice('删除失败，请稍后再试。'); return; }
    setCommentsByPost(prev => ({ ...prev, [c.post_id]: (prev[c.post_id] || []).filter(x => x.id !== c.id) }));
    setEditingComment(current => current?.id === c.id ? null : current);
    setCounts(prev => ({ ...prev, [c.post_id]: Math.max(0, (prev[c.post_id] || 1) - 1) }));
  }

  async function deletePost(p: MyPost) {
    if (!session || session.user.id !== p.author_id || deletingPostId) return;
    const ok = await confirmDialog('删除后，这条投稿及其评论将无法恢复。确认删除？', {
      danger: true,
      confirmText: '删除投稿',
    });
    if (!ok) return;

    setDeletingPostId(p.id);
    const mediaPaths = (mediaByPost[p.id] || []).map(item => item.path);
    try {
      // 双重校验作者身份：前端限制按钮，数据库 RLS 再作最终授权。
      const { data, error } = await supabase.from('love_wall_posts')
        .delete()
        .eq('id', p.id)
        .eq('author_id', session.user.id)
        .select('id')
        .maybeSingle();
      if (error || !data) {
        setNotice(error ? '删除失败：当前账号没有删除权限，或网络暂时不可用。' : '没有找到可删除的投稿，请刷新后重试。');
        return;
      }

      // 帖子删除成功后再清理本人上传的对象；附件行和评论由外键级联清理。
      let mediaCleanupFailed = false;
      if (mediaPaths.length) {
        try {
          const { error: mediaError } = await supabase.storage.from('media').remove(mediaPaths);
          mediaCleanupFailed = Boolean(mediaError);
        } catch {
          mediaCleanupFailed = true;
        }
      }

      setMyPosts(prev => prev.filter(item => item.id !== p.id));
      // 公开列表缓存里还有这条，删掉它，下次进表白墙不再出现。
      invalidateLoveWallCache();
      setMediaByPost(prev => {
        const next = { ...prev };
        delete next[p.id];
        return next;
      });
      setCounts(prev => {
        const next = { ...prev };
        delete next[p.id];
        return next;
      });
      setCommentsByPost(prev => {
        const next = { ...prev };
        delete next[p.id];
        return next;
      });
      // F2：删帖成功也清首页缓存，首页不再出现已删的投稿。
      invalidateHomeCache();
      setNotice(mediaCleanupFailed
        ? '投稿已删除，但部分附件文件暂未清理；帖子不会再显示。'
        : '投稿已删除。');
    } catch {
      setNotice('删除失败：网络暂时不可用，请稍后重试。');
    } finally {
      setDeletingPostId(null);
    }
  }

  function onPickFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const list = [...(e.target.files || [])];
    e.target.value = '';
    if (!list.length) return;
    const next = [...pick];
    for (const f of list) {
      const isImg = f.type.startsWith('image/');
      const isVid = f.type.startsWith('video/');
      if (!ALLOWED_MEDIA_TYPES.has(f.type)) { setFormErr('仅支持 JPG、PNG、WebP、GIF、HEIC、AVIF 图片及 MP4、WebM、MOV 等常见视频。'); continue; }
      if (!isImg && !isVid) { setFormErr('只能添加照片或视频文件。'); continue; }
      if (isImg && next.filter(x => x.kind === 'image').length >= MAX_IMAGES) { setFormErr('照片最多添加 9 张。'); continue; }
      if (isVid && next.filter(x => x.kind === 'video').length >= MAX_VIDEOS) { setFormErr('视频最多添加 3 个。'); continue; }
      if (isImg && f.size > 10 * 1024 * 1024) { setFormErr('单张照片不能超过 10MB。'); continue; }
      if (isVid && f.size > 50 * 1024 * 1024) { setFormErr('单个视频不能超过 50MB。'); continue; }
      next.push({ file: f, kind: isImg ? 'image' : 'video', url: URL.createObjectURL(f) });
    }
    setPick(next);
  }

  function removePick(i: number) {
    setPick(prev => { const n = [...prev]; URL.revokeObjectURL(n[i].url); n.splice(i, 1); return n; });
  }

  async function publish() {
    if (!session) return;
    const text = content.trim();
    // 液态玻璃第二批：校验失败改抛错（原来直接 return）。发布按钮已换成上游
    // GlassActionButton，它的约定是“抛错=失败”；直接 return 会被按钮当成成功、
    // 闪一下“已发布”。formErr 文案照常由这里写，按钮只多显示一个失败态。
    if (text.length < 2 || text.length > 500) { setFormErr('内容请填写 2–500 个字。'); throw new Error('内容请填写 2–500 个字。'); }
    const blockMsg = await moderationBlockMessage(`${recipientLabel || ''} ${text}`, 'love');
    if (blockMsg) { setFormErr(blockMsg); throw new Error(blockMsg); }
    setBusy(true); setFormErr('');
    const uploaded: { path: string; kind: 'image' | 'video' }[] = [];
    let attachmentsCommitted = false;
    try {
      // 先把附件传到 media 桶自己的 love/ 目录，再写帖子与附件记录。
      setUpPct({});
      for (let i = 0; i < pick.length; i++) {
        const it = pick[i];
        const f = it.kind === 'image' ? await downscaleImage(it.file) : it.file;
        const ext = (f.name.split('.').pop() || (it.kind === 'image' ? 'jpg' : 'mp4')).toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
        const path = `love/${crypto.randomUUID()}.${ext}`;
        const { error: registerError } = await supabase.rpc('register_love_wall_media_upload' as any, { p_path: path });
        if (registerError) throw new Error('无法登记匿名附件，请稍后重试。');
        try {
          await uploadWithProgress('media', path, f, pct => setUpPct(prev => ({ ...prev, [i]: pct })));
        } catch { throw new Error('附件上传失败，请检查网络后重试。'); }
        // 列表小图尽力上传：失败不阻塞发布，列表回落原图。
        if (it.kind === 'image') await uploadThumbBestEffort('media', path, await makeThumbFile(f, 480), '480');
        uploaded.push({ path, kind: it.kind });
      }
      // 匿名与否由发布表单里的开关决定（打开表单时按个人隐私设置初始化默认值）；历史帖子不受影响。
      // 先发后审：点发布即直接公开展示，巡查在发布后复核，违规会被下架。
      const { data: post, error } = await supabase.from('love_wall_posts').insert({
        author_id: session.user.id, recipient_id: recipientId || null,
        recipient_name: recipientLabel || null,
        category, content: text, is_anonymous: anon, status: 'published'
      }).select('id').single();
      if (error || !post) throw new Error(error ? '发布失败：' + error.message : '发布失败：请稍后重试。');
      let attachFailed = false;
      let cleanupFailed = false;
      if (uploaded.length) {
        const { error: mErr } = await supabase.from('love_wall_media').insert(
          uploaded.map((u, i) => ({ post_id: post.id, path: u.path, kind: u.kind, sort: i }))
        );
        if (mErr) {
          attachFailed = true;
          cleanupFailed = await cleanupUnlinkedLoveMedia(uploaded.map(item => item.path));
        } else {
          attachmentsCommitted = true;
          for (const item of uploaded) {
            const { error: linkError } = await supabase.rpc('link_love_wall_media_post' as any, { p_path: item.path, p_post_id: post.id });
            if (linkError) throw new Error('投稿已保存，但附件隐私关联失败，请联系管理员处理。');
          }
        }
      }
      pick.forEach(x => URL.revokeObjectURL(x.url));
      setPick([]);
      setContent(''); setRecipientId(''); setRecipientLabel(''); setRecipientSearch('');
      setComposing(false);
      setMine(true);
      // F2：表白墙发完也清首页缓存，回首页立刻看到最新。
      invalidateHomeCache();
      setNotice(attachFailed
        ? (cleanupFailed ? '投稿已提交，但附件关联失败且部分文件未清理，请联系管理员。' : '投稿已提交，附件没有关联成功，已清理未关联文件。')
        : recipientId ? '已发布，现在就能在表白墙看到，收件人会收到匿名通知。' : '已发布，现在就能在表白墙看到。');
      invalidateLoveWallCache();
      await load();
    } catch (err) {
      // 失败发生在附件记录提交之前时，清理已上传的文件，避免产生孤立对象。
      let cleanupFailed = false;
      if (uploaded.length && !attachmentsCommitted) {
        try { cleanupFailed = await cleanupUnlinkedLoveMedia(uploaded.map(item => item.path)); }
        catch { cleanupFailed = true; }
      }
      setFormErr((err instanceof Error ? err.message : '发布失败，请稍后再试。')
        + (cleanupFailed ? ' 部分附件未能确认或清理，请刷新「我的投稿」并联系管理员核对。' : ''));
    } finally {
      setBusy(false);
    }
  }

  const shown = mine ? myPosts : posts;

  const [focusedPostId, setFocusedPostId] = useState<string | null>(null);
  const focusDoneRef = useRef<string | null>(null);
  // 从首页卡片直达：?post=<id> 时定位到该表白、展开评论并高亮。
  useEffect(() => {
    const target = searchParams.get('post');
    if (!target || focusDoneRef.current === target || loading) return;
    if (!shown.some(x => x.id === target)) {
      if (mine) setMine(false);
      return;
    }
    focusDoneRef.current = target;
    setFocusedPostId(target);
    if (openId !== target) void toggleComments(target);
    const timer = window.setTimeout(() => {
      document.getElementById(`love-post-${target}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    const clear = window.setTimeout(() => setFocusedPostId(null), 2600);
    return () => { window.clearTimeout(timer); window.clearTimeout(clear); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, loading, shown, mine]);
  // 抽卡数据：与列表同一份公开/我的投稿，不改拉取、缓存与权限；作者行沿用列表口径保匿名不可识别。
  const stackItems = useMemo<StackCardItem[]>(() => shown.map(p => {
    const cc = loveCategoryColor(p.category);
    return {
      id: p.id,
      category: p.category,
      categoryBg: cc.bg,
      categoryFg: cc.fg,
      content: p.content,
      recipientName: p.recipient_name,
      timeLabel: p.status === 'pending' ? '审核中' : p.status === 'rejected' ? '未通过' : p.status === 'hidden' ? '已被隐藏' : timeAgo(p.created_at),
      commentCount: counts[p.id] || 0,
      authorLabel: p.is_anonymous ? '匿名同学' : (mine ? '我发布的' : ((p as PublicPost).author_display_name || '班级同学')),
      mediaCount: (mediaByPost[p.id] || []).length,
    };
  }), [shown, counts, mediaByPost, mine]);

  // F6：抽卡模式可删除的投稿 id（仅「我的投稿」视图下自己的帖子；公开列表不含 author_id，无法判定归属，沿用列表口径只在我的视图给删除入口）。
  const stackCanDeleteIds = useMemo(() => {
    if (!mine || !session?.user.id) return undefined;
    return new Set((shown as MyPost[]).filter(p => p.author_id === session.user.id).map(p => p.id));
  }, [mine, shown, session]);

  // F6：抽卡「删除投稿」复用列表的 deletePost（含二次确认与作者校验）。
  function deletePostFromStack(postId: string) {
    const target = (shown as MyPost[]).find(p => p.id === postId);
    if (target) void deletePost(target);
  }

  // 抽卡「看评论」：切回列表并定位该帖，复用 ?post 深链高亮口径（展开评论 + 滚动定位 + 高亮）。
  function viewCommentsFromStack(postId: string) {
    setViewMode('list');
    focusDoneRef.current = postId;
    setFocusedPostId(postId);
    if (openId !== postId) void toggleComments(postId);
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      next.set('post', postId);
      return next;
    });
    window.setTimeout(() => {
      document.getElementById(`love-post-${postId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    window.setTimeout(() => setFocusedPostId(null), 2600);
  }

  const tabStyle = (selected: boolean): React.CSSProperties => ({
    border: 0,
    borderRadius: 999,
    padding: '10px 16px',
    minHeight: 44,
    background: selected ? '#fff' : 'transparent',
    color: selected ? '#1c1c1e' : '#6e6e73',
    boxShadow: selected ? '0 1px 4px rgba(0,0,0,.14), 0 0 0 .5px rgba(0,0,0,.04)' : 'none',
    cursor: 'pointer',
    fontSize: 13,
    fontWeight: selected ? 700 : 600,
    whiteSpace: 'nowrap',
  });
  return <main className="kb2 kb2-love" style={{ maxWidth: 760, margin: '0 auto', padding: '12px 0 110px', color: '#202124' }}>
    {/* 效果批次2：顶部粒子星尘（canvas，离屏/滚动暂停），内容层垫高不挡文字 */}
    <div style={{ position: 'relative' }}>
    <Particles className="fx-particles-tall" />
    <div style={{ position: 'relative', zIndex: 1 }}>
    <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '6px 2px 16px' }}>
      <div style={{ minWidth: 0 }}>
        <h1 style={{ fontSize: 26, lineHeight: 1.2, margin: '7px 0 0', letterSpacing: '-.5px' }}>
          {/* fx3 批次1：111 FallingText 坠落字作页标题（原 BlurText 换此，同为逐字入场不叠加） */}
          <FallingText key={activeTab} text={activeTab === 'confessions' ? '表白墙' : '帖子'} />
        </h1>
      </div>
      {/* 液态玻璃第一批：表白墙/帖子切换换 GlassTabs（切换逻辑不变，走 switchTab 改 URL 参数；
          语义由 role="tab" 的 tablist 变成 segmented control（radio 组），视觉与行为一致；
          下方「全部心意 / 我的投稿」与「列表/抽卡浏览」两组本次不动） */}
      <GlassTabs
        aria-label="切换内容"
        size="lg"
        value={activeTab}
        onValueChange={(v) => switchTab(v)}
        options={[
          { value: 'confessions', label: '表白墙' },
          { value: 'posts', label: '帖子' },
        ]}
      />
    </header>
    </div>
    </div>
    <section id="love-wall-content" role="tabpanel" aria-label={activeTab === 'posts' ? '普通帖子' : '表白墙投稿'}>
    {activeTab === 'posts' ? <Daily embedded /> : <>
      <p style={{ color: '#606673', lineHeight: 1.7, fontSize: 13, margin: '0 0 4px' }}>把喜欢、感谢和没来得及说的话，留在这里。</p>

    <div style={{ display: 'flex', gap: 8, margin: '16px 2px 14px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {/* 液态玻璃第二批：「全部心意 / 我的投稿」换 GlassTabs（切换逻辑不变，
            仍是 setMine；右侧「列表/抽卡浏览」那组不动，避免同屏两组 tab 玻璃）。 */}
        <GlassTabs
          aria-label="切换投稿范围"
          size="lg"
          value={mine ? 'mine' : 'all'}
          onValueChange={(v) => setMine(v === 'mine')}
          options={[
            { value: 'all', label: '全部心意' },
            { value: 'mine', label: '我的投稿' },
          ]}
        />
      </div>
      <div role="tablist" aria-label="浏览方式" style={{ display: 'inline-flex', alignItems: 'center', gap: 2, padding: 4, borderRadius: 999, background: '#f1f3f6', border: '1px solid #e8ebf0' }}>
        <button type="button" role="tab" aria-selected={viewMode === 'list'} onClick={() => setViewMode('list')} style={tabStyle(viewMode === 'list')}>列表浏览</button>
        <button type="button" role="tab" aria-selected={viewMode === 'stack'} onClick={() => setViewMode('stack')} style={tabStyle(viewMode === 'stack')}>抽卡浏览</button>
      </div>
    </div>

    {notice && <p role="status" style={{ background: '#f2f5fb', border: '1px solid #dfe6f2', borderRadius: 12, padding: '10px 12px', color: '#333946', fontSize: 12.5, lineHeight: 1.6, margin: '0 2px 12px' }}>{notice}</p>}

    {/* 信息流：和班级动态一样的时间流卡片 */}
    {showSkeleton && (<>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '14px 0 4px', color: 'var(--mut, #606673)', fontSize: 13 }}>
        <FreeFxLoader variant="ecg" size="md" label="表白加载中" />
        <span aria-hidden="true">正在加载心意…</span>
      </div>
      <FeedSkeleton count={2} />
    </>)}
    {!loading && shown.length === 0 && <div style={{ padding: 24, textAlign: 'center', color: '#606673', border: '1px dashed #dfe3ea', borderRadius: 18 }}>{mine ? '你还没有投稿，点右下角按钮写下第一份心意吧。' : '这里还没有内容，点右下角按钮写下第一份温柔的心意吧。'}</div>}
    {!loading && shown.length > 0 && viewMode === 'stack' ? (
      <StackCards
        key={mine ? 'stack-mine' : 'stack-all'}
        items={stackItems}
        onViewComments={viewCommentsFromStack}
        onExitToList={() => setViewMode('list')}
        onReport={id => void reportLove('love_wall', id, '这条表白')}
        canDeleteIds={stackCanDeleteIds}
        onDelete={deletePostFromStack}
        deletingId={deletingPostId}
      />
    ) : (
    <div style={{ display: 'grid', gap: 12 }}>
      {shown.map(p => {
        const cc = loveCategoryColor(p.category);
        const statusText = p.status === 'pending' ? '审核中' : p.status === 'rejected' ? '未通过' : p.status === 'hidden' ? '已被隐藏' : timeAgo(p.created_at);
        const est = mine && p.status === 'pending' ? estimates?.byId.get(p.id) : undefined;
        const canDelete = mine && !!session?.user.id && (p as MyPost).author_id === session.user.id;
        return <article key={p.id} id={`love-post-${p.id}`} style={{ padding: 17, borderRadius: 18, border: focusedPostId === p.id ? '1.5px solid #d97831' : '1px solid #e9ebf0', background: '#fff', boxShadow: focusedPostId === p.id ? '0 0 0 4px rgba(217,120,49,.16), 0 8px 28px #202a3d0a' : '0 8px 28px #202a3d0a', transition: 'border-color .3s ease, box-shadow .3s ease' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 11, fontWeight: 700, background: cc.bg, color: cc.fg, borderRadius: 999, padding: '4px 10px' }}>{p.category}</span>
            <span style={{ fontSize: 11, color: '#8a93a1' }}>{statusText}</span>
          </div>
          {p.recipient_name && <div style={{ marginTop: 10, fontSize: 12.5, color: '#333946' }}>TO · <b>{p.recipient_name}</b></div>}
          {/* fx4 批次3：263 TextRevealCard——正文默认模糊遮罩，点按逐字显现（全文 aria 可达；深链聚焦自动显字） */}
          <TextRevealCard
            text={stripRichText(p.content)}
            initialRevealed={focusedPostId === p.id}
            style={{ lineHeight: 1.8, margin: '10px 0 12px', fontSize: 14.5 }}
          />
          {(mediaByPost[p.id] || []).length > 0 && <LoveMediaGrid items={mediaByPost[p.id]} />}
          <div style={{ fontSize: 11, color: '#606673' }}>{p.is_anonymous ? '匿名同学' : (mine ? '我发布的' : ((p as PublicPost).author_display_name || '班级同学'))} · {p.status === 'pending' ? '审核通过后公开展示' : p.status === 'published' ? '已公开展示' : p.status === 'hidden' ? '已被隐藏，其他同学看不到' : '未公开展示'}</div>
          {est && <div style={{ fontSize: 11, color: '#606673', marginTop: 4 }}>{estimateText(est, estimates?.adminActive ?? false)}</div>}
          {(canDelete || (mine && (p.status === 'hidden' || p.status === 'rejected'))) && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10, paddingTop: 9, borderTop: '1px solid #f0f2f6' }}>
              {mine && (p.status === 'hidden' || p.status === 'rejected') && (
                <AppealButton targetType="love" targetId={p.id} />
              )}
              {canDelete && (
              <button
                type="button"
                disabled={deletingPostId === p.id}
                onClick={() => void deletePost(p as MyPost)}
                style={{ border: '1px solid #f0d8dc', borderRadius: 999, padding: '7px 12px', background: '#fff7f8', color: '#ad394b', fontSize: 12, fontWeight: 700, cursor: deletingPostId === p.id ? 'wait' : 'pointer' }}
              >
                {deletingPostId === p.id ? '删除中…' : '删除投稿'}
              </button>
              )}
            </div>
          )}
          {p.status === 'published' && (
            <div style={{ marginTop: 10, borderTop: '1px solid #f0f2f6', paddingTop: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <button onClick={() => void toggleComments(p.id)} style={{ border: 0, background: 'transparent', color: '#5a6472', fontSize: 12.5, cursor: 'pointer', padding: 0 }}>
                  评论{counts[p.id] ? `（${counts[p.id]}）` : ''} <svg viewBox="0 0 24 24" aria-hidden="true" style={{ width: 12, height: 12, verticalAlign: -1, marginLeft: 2, transform: openId === p.id ? 'rotate(180deg)' : 'none', transition: 'transform .18s ease' }} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg>
                </button>
                {!(mine && (p as MyPost).author_id === session?.user.id) && (
                  <button type="button" onClick={() => void reportLove('love_wall', p.id, '这条表白')}
                    style={{ border: 0, background: 'transparent', color: '#8a93a1', fontSize: 12, cursor: 'pointer', padding: 0 }}>
                    举报
                  </button>
                )}
              </div>
              {openId === p.id && (
                <div style={{ marginTop: 10, display: 'grid', gap: 10 }}>
                  {(commentsByPost[p.id] || []).length === 0 && <div style={{ fontSize: 12, color: '#8a93a1' }}>还没有评论，来写第一条吧。</div>}
                  {(commentsByPost[p.id] || []).map(c => (
                    <div key={c.id} style={{ fontSize: 13, lineHeight: 1.6 }}>
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                        <span style={{ fontWeight: 700, color: '#333946' }}>{c.name}</span>
                        <span style={{ color: '#8a93a1', fontSize: 11 }}>{timeAgo(c.created_at)}</span>
                        {session?.user.id === c.author_id && (
                          <button type="button" onClick={() => beginEditComment(c)}
                            style={{ border: 0, background: 'transparent', color: '#526b9a', fontSize: 11, cursor: 'pointer', padding: 0 }}>
                            编辑
                          </button>
                        )}
                        {(session?.user.id === c.author_id || isAdmin) && (
                          <button type="button" onClick={() => void deleteComment(c)}
                            style={{ border: 0, background: 'transparent', color: '#b3261e', fontSize: 11, cursor: 'pointer', padding: 0 }}>
                            删除
                          </button>
                        )}
                        {session?.user.id !== c.author_id && (
                          <button type="button" onClick={() => void reportLove('love_wall_comment', c.id, '这条评论')}
                            style={{ border: 0, background: 'transparent', color: '#8a93a1', fontSize: 11, cursor: 'pointer', padding: 0 }}>
                            举报
                          </button>
                        )}
                      </div>
                      {editingComment !== null && editingComment.id === c.id ? (
                        <div style={{ display: 'grid', gap: 7, marginTop: 7 }}>
                          <textarea
                            value={editingComment.text}
                            onChange={event => setEditingComment(current => current?.id === c.id ? { ...current, text: event.target.value } : current)}
                            maxLength={300}
                            rows={3}
                            aria-label="编辑评论"
                            style={{ width: '100%', minHeight: 72, boxSizing: 'border-box', resize: 'vertical', border: '1px solid #d9dee7', borderRadius: 10, padding: '9px 11px', font: 'inherit', color: '#202124', background: '#fff' }}
                          />
                          <div style={{ display: 'flex', gap: 7, justifyContent: 'flex-end' }}>
                            <button type="button" disabled={savingComment} onClick={() => setEditingComment(null)}
                              style={{ border: '1px solid #e2e5eb', background: '#fff', color: '#596273', borderRadius: 9, padding: '6px 10px', fontSize: 11 }}>
                              取消
                            </button>
                            <button type="button" disabled={savingComment} onClick={() => void saveEditComment(c)}
                              style={{ border: 0, background: '#243a5a', color: '#fff', borderRadius: 9, padding: '6px 11px', fontSize: 11 }}>
                              {savingComment ? '保存中…' : '保存修改'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ color: '#202124', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.content}</div>
                      )}
                    </div>
                  ))}
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input value={drafts[p.id] || ''} onChange={e => setDrafts(prev => ({ ...prev, [p.id]: e.target.value }))} maxLength={300} placeholder="写评论…" style={{ ...field, padding: '9px 12px' }} onKeyDown={e => { if (e.key === 'Enter') void sendComment(p.id); }} />
                    <button onClick={() => void sendComment(p.id)} disabled={cBusy} style={{ ...primary, padding: '9px 16px', flex: '0 0 auto' }}>发送</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </article>;
      })}
    </div>
    )}

    {/* 唯一的发布入口：悬浮按钮（避开底部 Dock） */}
    <PulsatingButton onClick={() => { void openCompose(); }} aria-label="写表白"
      pulseColor="rgba(180, 67, 85, .5)"
      style={{ position: 'fixed', right: 18, bottom: 'calc(92px + env(safe-area-inset-bottom))', zIndex: 60, padding: '13px 20px', background: '#B44355', fontWeight: 600, fontSize: 14, boxShadow: '0 8px 20px rgba(60,30,35,.22)' }}>
      写表白
    </PulsatingButton>

    {/* 发布面板：底部弹层，字段与原来的投稿表单一致 */}
    {composing && (
      <div role="dialog" aria-modal="true" aria-label="写表白"
        style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(16,20,28,.45)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}
        onClick={() => !busy && setComposing(false)}>
        <section onClick={e => e.stopPropagation()}
          style={{ width: '100%', maxWidth: 620, maxHeight: 'calc(100dvh - 12px)', overflowY: 'auto', background: '#fff', borderRadius: '22px 22px 0 0', padding: '18px 18px calc(18px + env(safe-area-inset-bottom))', boxSizing: 'border-box' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <b style={{ fontSize: 16 }}>写表白</b>
            <button onClick={() => !busy && setComposing(false)} aria-label="关闭" style={{ border: 0, background: '#f2f4f7', width: 32, height: 32, borderRadius: '50%', cursor: 'pointer', fontSize: 14, color: '#333946' }}>✕</button>
          </div>
          <label style={{ display: 'block', fontSize: 12, color: '#606673', margin: '14px 0 6px' }}>投稿类型</label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {categories.map(c => (
              <button key={c} type="button" onClick={() => setCategory(c)}
                style={{ padding: '8px 14px', borderRadius: 999, border: `1px solid ${category === c ? '#58aeb0' : '#dfe3ea'}`, background: category === c ? 'rgba(88,174,176,.10)' : '#fff', color: '#202124', fontSize: 13, fontFamily: 'inherit', cursor: 'pointer' }}>{c}</button>
            ))}
          </div>
          <label style={{ display: 'block', fontSize: 12, color: '#606673', margin: '12px 0 6px' }}>收件人（选填）</label>
          <input value={recipientSearch} onChange={e => setRecipientSearch(e.target.value)} maxLength={40} placeholder="搜索班级成员姓名或用户名" style={field} />
          <OptionSheet title="选择收件人" value={recipientId}
            buttonText={recipientId ? (recipientLabel || '已选收件人') : '不指定收件人'}
            buttonStyle={{ ...field, marginTop: 8, justifyContent: 'space-between', cursor: 'pointer', textAlign: 'left' }}
            options={[{ value: '', label: '不指定收件人' }, ...recipientOptions.map(p => ({ value: p.id as string, label: p.display_name || p.username }))]}
            onChange={v => {
              const selected = recipientOptions.find(p => p.id === v);
              setRecipientId(v);
              setRecipientLabel(selected ? (selected.display_name || selected.username) : '');
            }} />
          {recipientId && <div style={{ fontSize: 11, color: '#606673', marginTop: 5 }}>发布后收件人会收到匿名通知；投稿者身份仍只对管理员可见。</div>}
          <label style={{ display: 'block', fontSize: 12, color: '#606673', margin: '12px 0 6px' }}>写下你的心意</label>
          <textarea value={content} onChange={e => setContent(e.target.value)} maxLength={500} rows={4} placeholder="请尊重他人，不要发布联系方式、隐私或让对方不舒服的内容。" style={{ ...field, resize: 'vertical' }} />
          <label style={{ display: 'block', fontSize: 12, color: '#606673', margin: '12px 0 6px' }}>添加照片 / 视频（选填）</label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {pick.map((x, i) => (
              <div key={i} style={{ position: 'relative', width: 76, height: 76, borderRadius: 12, overflow: 'hidden', background: '#f2f4f7', border: '1px solid #e9ebf0' }}>
                {x.kind === 'image'
                  ? <BlurImg src={x.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  : <video src={x.url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} muted playsInline />}
                <button onClick={() => removePick(i)} aria-label="移除附件" style={{ position: 'absolute', top: 3, right: 3, width: 20, height: 20, borderRadius: '50%', border: 0, background: 'rgba(16,20,28,.65)', color: '#fff', fontSize: 11, cursor: 'pointer', lineHeight: '20px', padding: 0 }}>✕</button>
                {busy && upPct[i] !== undefined && (
                  <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: 'rgba(16,20,28,.55)', padding: '3px 5px' }}>
                    <SmoothProgress value={upPct[i]} tone="dark" label={upPct[i] >= 100 ? '已上传' : `上传中 ${upPct[i]}%`} />
                  </div>
                )}
              </div>
            ))}
            <button onClick={() => fileRef.current?.click()} style={{ width: 76, height: 76, borderRadius: 12, border: '1px dashed #c9d1de', background: '#fbfcfe', color: '#606673', fontSize: 22, cursor: 'pointer' }}>＋</button>
          </div>
          <div style={{ fontSize: 11.5, color: '#8a93a1', marginTop: 6 }}>照片最多 9 张（单张不超过 10MB，发之前会自动压缩），视频最多 3 个（单个不超过 50MB）</div>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/avif,video/mp4,video/webm,video/quicktime,video/ogg,video/x-m4v,video/3gpp" multiple hidden onChange={onPickFiles} />
          {/* 液态玻璃第二批：匿名开关换成上游 Checkbox（原来是手写 role="switch"
              的 pill 按钮；行为不变，仍是 anon 布尔切换）。行容器由 div 改成
              label，与设置页的开关行同款：点行文字也能切换，复选框的无障碍
              名称就取行里的「匿名发布」文字。 */}
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, margin: '14px 0 4px', cursor: 'pointer' }}>
            <span>
              <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#202632' }}>匿名发布</span>
              <span style={{ display: 'block', fontSize: 12, color: '#606673', marginTop: 2, lineHeight: 1.5 }}>{anon ? '开启：墙上显示为「匿名同学」，不显示你的名字' : '关闭：墙上会显示你的名字'}</span>
            </span>
            {/* 上游 Checkbox 的默认 label 是英文 "Remember this device"；行里已有「匿名发布」
                文字，这里传空 label，不渲染它自带的英文。 */}
            <Checkbox checked={anon} onChange={setAnon} label="" />
          </label>
          <div style={{ margin: '6px 0 12px', fontSize: 12, color: '#606673', lineHeight: 1.6 }}>开关默认按个人中心的隐私设置（表白墙隐藏姓名），每次发帖都能单独改；只影响新帖子。</div>
          {formErr && <p role="status" style={{ color: '#b3261e', fontSize: 12, lineHeight: 1.6 }}>{formErr}</p>}
          {/* 液态玻璃第二批：发布按钮换成上游 GlassActionButton（PulsatingButton
              只留给上方的「写表白」入口）。publish() 失败抛错、成功后表单即关闭，
              按钮只做呈现；先发后审逻辑不动。 */}
          <GlassActionButton pendingLabel="提交中…" successLabel="已发布" errorLabel="发布失败"
            className="w-full justify-center" disabled={busy} onAction={publish}>发布</GlassActionButton>
        </section>
      </div>
    )}
    </>}
    </section>
  </main>;
}

function LoveMediaGrid({ items }: { items: MediaItem[] }) {
  const imgs = items.filter(i => i.kind === 'image');
  const vids = items.filter(i => i.kind === 'video');
  return <div style={{ margin: '2px 0 10px' }}>
    {imgs.length > 0 && <div style={{ display: 'grid', gridTemplateColumns: imgs.length === 1 ? '1fr' : 'repeat(3, 1fr)', gap: 6 }}>
      {imgs.map((m, i) => m.url
        ? <button key={m.id} type="button" aria-label="查看大图" onClick={() => void openPhotoGallery(imgs.filter(x => x.url).map(x => ({ src: (x.fullUrl ?? x.url) as string })), imgs.filter(x => x.url).findIndex(x => x.id === m.id))} style={{ border: 0, padding: 0, background: 'transparent', cursor: 'zoom-in', display: 'block', width: '100%' }}><BlurImg src={m.url} fallbackSrc={m.fullUrl} alt="" style={{ width: '100%', aspectRatio: imgs.length === 1 ? 'auto' : '1 / 1', maxHeight: imgs.length === 1 ? 340 : undefined, objectFit: 'cover', borderRadius: 12, display: 'block' }} /></button>
        : <div key={m.id} style={{ width: '100%', aspectRatio: '1 / 1', borderRadius: 12, background: '#f2f4f7' }} />)}
    </div>}
    {vids.map(m => m.url
      ? <video key={m.id} src={m.url} controls playsInline preload="metadata" style={{ width: '100%', borderRadius: 12, marginTop: 6, background: '#000', maxHeight: 380, display: 'block' }} />
      : null)}
  </div>;
}

const field: React.CSSProperties = { width: '100%', boxSizing: 'border-box', border: '1px solid #dfe3ea', background: '#fff', color: '#202124', padding: '11px 12px', borderRadius: 12, outline: 'none', font: 'inherit', fontSize: 13 };
const primary: React.CSSProperties = { border: 0, borderRadius: 999, padding: '11px 18px', background: '#202632', color: '#fff', fontWeight: 800, cursor: 'pointer' };
