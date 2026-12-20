import { adminErrorMessage } from '../../lib/errorMessage';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import type { Database } from '../../lib/database.types';
import type { AdminPost as Post, AdminComment as Cmt } from '../../types/content';
import { mut, alog, timeAgo } from './shared';
import { confirmDialog, promptDialog } from '../../lib/dialog';
import AdminProTable from '../../components/admin-pro/AdminProTable';
import AdminStatCard from '../../components/admin-pro/AdminStatCard';

type Report = Database['public']['Tables']['reports']['Row'];
type BoardRow = Database['public']['Tables']['board_messages']['Row'];
type AnonymousQuestionReview = { id: string; question: string; answer: string | null; status: string; is_public: boolean; moderation_hidden: boolean; created_at: string; asker_id: string; recipient_id: string; asker_name: string | null; recipient_name: string | null };

// Pro 重做：审核流水线改共享 AdminStatCard（点卡切换队列），五个子队列
// 各改共享 AdminProTable（react-admin List 版式：搜索 + 状态筛选药丸 +
// 分页 + 行内操作；批量隐藏/恢复改走表格内选框）。
// 队列划分借 SashiDo content-moderation-application 的思路（Apache-2.0，
// 只借版式、不搬代码）：举报 → 内容 → 回收站 → 匿名提问。
// 数据查询、RPC、二次确认与置顶 3 条上限口径一字不动。
type PostRow = Post & { visibility: 'visible' | 'hidden' };
type CommentRow = Cmt & { visibility: 'visible' | 'hidden' };
type QuestionRow = AnonymousQuestionReview & { qstate: 'pending' | 'answered' | 'hidden' };
type TrashRow = {
  key: string; kind: 'board' | 'post' | 'comment'; title: string;
  author: string; deletedAt: string; ref: BoardRow | Post | Cmt;
};
const KIND_LABEL: Record<TrashRow['kind'], string> = { board: '公告', post: '帖子', comment: '评论' };

export default function Moderate({ setMsg, setUndoableMsg }: {
  setMsg: (s: string) => void;
  setUndoableMsg?: (s: string, auditId: number) => void;
}) {
  const [sub, setSub] = useState<'posts' | 'comments' | 'reports' | 'trash' | 'questions'>('reports');
  const [posts, setPosts] = useState<Post[]>([]);
  const [cmts, setCmts] = useState<Cmt[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [trashP, setTrashP] = useState<Post[]>([]);
  const [trashC, setTrashC] = useState<Cmt[]>([]);
  const [trashB, setTrashB] = useState<BoardRow[]>([]);
  const [anonymousQuestions, setAnonymousQuestions] = useState<AnonymousQuestionReview[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [postSections, setPostSections] = useState<Record<number, string>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [pinnedCount, setPinnedCount] = useState(0);
  const [pinBusyId, setPinBusyId] = useState<number | null>(null);

  async function load() {
    const [p, c, r, tp, tc, tb, pinCnt] = await Promise.all([
      supabase.from('posts').select('id, author_id, content, image_url, created_at, deleted_at, section, moderation_status, hidden_reason, hidden_at, pinned_at, is_featured').order('created_at', { ascending: false }).limit(50),
      supabase.from('comments').select('id, post_id, author_id, content, created_at, deleted_at, moderation_status, hidden_reason, hidden_at').order('created_at', { ascending: false }).limit(50),
      supabase.from('reports').select('*').order('created_at', { ascending: false }).limit(50),
      supabase.from('posts').select('id, author_id, content, image_url, created_at, deleted_at, section, moderation_status, hidden_reason, hidden_at, pinned_at, is_featured').not('deleted_at', 'is', null).order('deleted_at', { ascending: false }).limit(50),
      supabase.from('comments').select('id, post_id, author_id, content, created_at, deleted_at, moderation_status, hidden_reason, hidden_at').not('deleted_at', 'is', null).order('deleted_at', { ascending: false }).limit(50),
      supabase.from('board_messages').select('*').not('deleted_at', 'is', null).order('deleted_at', { ascending: false }).limit(50),
      supabase.from('posts').select('id', { count: 'exact', head: true }).not('pinned_at', 'is', null).is('deleted_at', null).eq('moderation_status', 'visible'),
    ]);
    setPinnedCount(pinCnt.count ?? 0);
    const aq = await (supabase as any).rpc('admin_list_anonymous_questions');
    setAnonymousQuestions((aq.data ?? []) as AnonymousQuestionReview[]);
    setPosts(p.data ?? []); setCmts(c.data ?? []); setReports((r.data ?? []) as Report[]);
    setTrashP(tp.data ?? []); setTrashC(tc.data ?? []); setTrashB((tb.data ?? []) as BoardRow[]);
    const commentPostIds = [...new Set([...(c.data ?? []), ...(tc.data ?? [])].map(comment => comment.post_id))];
    const sectionMap: Record<number, string> = {};
    if (commentPostIds.length) {
      const { data: commentPosts } = await supabase.from('posts').select('id, section').in('id', commentPostIds);
      (commentPosts ?? []).forEach(post => { sectionMap[post.id] = post.section ?? 'feed'; });
    }
    setPostSections(sectionMap);
    const ids = new Set<string>();
    (p.data ?? []).forEach((x: any) => ids.add(x.author_id));
    (c.data ?? []).forEach((x: any) => ids.add(x.author_id));
    (tp.data ?? []).forEach((x: any) => ids.add(x.author_id));
    (tc.data ?? []).forEach((x: any) => ids.add(x.author_id));
    (tb.data ?? []).forEach((x: any) => ids.add(x.author_id));
    if (ids.size) {
      const { data: dir } = await supabase.rpc('member_directory', { q: '', lim: 200, skip: 0 });
      const mp: Record<string, string> = {};
      ((dir ?? []) as any[]).forEach((x: any) => { mp[x.id] = x.display_name ?? x.username; });
      setNames(mp);
    }
  }
  useEffect(() => { load(); }, []);

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  // 审计第 7 批（C-13）：alog() 失败不再静默，给可见提示；彻底删除改走带服务端审计的 RPC，不再经 alog。
  async function logAudit(action: string, detail: unknown) {
    const ok = await alog(action, detail);
    if (!ok) setMsg('审计日志写入失败：本次操作已生效，但审计记录可能缺失，请稍后在审计日志页核对。');
  }

  async function hidePost(p: Post, hide: boolean) {
    if (!(await confirmDialog(hide ? '隐藏这条帖子？（进回收站，可恢复）' : '恢复这条帖子？'))) return;
    const { error } = await supabase.rpc('admin_set_post_hidden', { p_id: p.id, p_hidden: hide });
    if (!error) { await logAudit(hide ? 'post_hide' : 'post_restore', { id: p.id }); load(); }
    else setMsg('失败：' + adminErrorMessage(error));
  }
  async function setPin(p: Post, pinned: boolean, featured: boolean) {
    setPinBusyId(p.id);
    const { data, error } = await supabase.rpc('admin_set_post_pin', { p_id: p.id, p_pinned: pinned, p_featured: featured });
    setPinBusyId(null);
    if (error) { setMsg('失败：' + adminErrorMessage(error)); return; }
    // 置顶审计由 RPC 本身写入（含操作前状态，可撤销），前端不再重复写一条。
    const cnt = (data as any)?.pinned_count;
    const pinMsg = pinned ? `已置顶（置顶 ${cnt ?? ''}/3）` : featured !== p.is_featured ? (featured ? '已设为精选' : '已取消精选') : '已取消置顶';
    const auditId = (data as any)?.audit_id;
    if (setUndoableMsg && typeof auditId === 'number') setUndoableMsg(pinMsg, auditId);
    else setMsg(pinMsg);
    load();
  }
  async function delPost(p: Post) {
    if (!(await confirmDialog('彻底删除这条帖子？不可恢复！', { danger: true, confirmText: '确认彻底删除' }))) return;
    if (!(await confirmDialog('再次确认：真的彻底删除吗？', { danger: true, confirmText: '确认彻底删除' }))) return;
    // 审计第 7 批（C-13）：彻底删除走 admin_purge_post，删除与审计同一事务，不再先删后补 alog。
    const { data, error } = await supabase.rpc('admin_purge_post', { p_id: p.id });
    if (!error && data) { load(); }
    else setMsg('失败：' + (error ? adminErrorMessage(error) : '帖子不存在或已被删除'));
  }
  async function restoreModerated(kind: 'post' | 'comment', id: number) {
    if (!(await confirmDialog('恢复显示这条内容？恢复后其他同学可以重新看到，相关命中记录会标记为已解决。', { confirmText: '确认恢复' }))) return;
    const { data, error } = await supabase.rpc('admin_moderate_content', { p_kind: kind, p_id: String(id), p_action: 'restore' });
    if (!error) {
      load();
      const auditId = (data as any)?.audit_id;
      if (setUndoableMsg && typeof auditId === 'number') setUndoableMsg('已恢复显示。', auditId);
      else setMsg('已恢复显示。');
    }
    else setMsg('失败：' + adminErrorMessage(error));
  }
  async function hideCmt(c: Cmt, hide: boolean) {
    if (!(await confirmDialog(hide ? '隐藏这条评论？' : '恢复这条评论？'))) return;
    const { error } = await supabase.rpc('admin_set_comment_hidden', { p_id: c.id, p_hidden: hide });
    if (!error) { await logAudit(hide ? 'comment_hide' : 'comment_restore', { id: c.id }); load(); }
    else setMsg('失败：' + adminErrorMessage(error));
  }
  async function setAnonymousQuestionHidden(question: AnonymousQuestionReview, hidden: boolean) {
    if (!(await confirmDialog(hidden ? '隐藏这条匿名提问？成员将无法继续查看。' : '恢复这条匿名提问？'))) return;
    const { error } = await (supabase as any).rpc('admin_set_anonymous_question_hidden', {
      p_question_id: question.id,
      p_hidden: hidden,
    });
    if (error) { setMsg('操作失败：' + adminErrorMessage(error)); return; }
    await logAudit(hidden ? 'anonymous_question_hide' : 'anonymous_question_restore', { id: question.id });
    await load();
    setMsg(hidden ? '匿名提问已隐藏。' : '匿名提问已恢复。');
  }

  async function restoreBoard(b: BoardRow) {
    if (!(await confirmDialog('恢复这条公告？恢复后立即公开显示。', { confirmText: '确认恢复' }))) return;
    const { error } = await supabase.from('board_messages').update({ deleted_at: null }).eq('id', b.id);
    if (!error) { await logAudit('notice_restore', { id: b.id }); load(); }
    else setMsg('失败：' + adminErrorMessage(error));
  }
  async function purgeBoard(b: BoardRow) {
    if (!(await confirmDialog('彻底删除这条公告？不可恢复！', { danger: true, confirmText: '确认彻底删除' }))) return;
    if (!(await confirmDialog('再次确认：真的彻底删除吗？', { danger: true, confirmText: '确认彻底删除' }))) return;
    // 审计第 7 批（C-13）：彻底删除走 admin_purge_board_message，删除与审计同一事务。
    const { data, error } = await supabase.rpc('admin_purge_board_message', { p_id: b.id });
    if (!error && data) { load(); }
    else setMsg('失败：' + (error ? adminErrorMessage(error) : '公告不存在或已被删除'));
  }
  async function purgeCmt(c: Cmt) {
    if (!(await confirmDialog('彻底删除这条评论？不可恢复！', { danger: true, confirmText: '确认彻底删除' }))) return;
    if (!(await confirmDialog('再次确认：真的彻底删除吗？', { danger: true, confirmText: '确认彻底删除' }))) return;
    // 审计第 7 批（C-13）：彻底删除走 admin_purge_comment，删除与审计同一事务。
    const { data, error } = await supabase.rpc('admin_purge_comment', { p_id: c.id });
    if (!error && data) { load(); }
    else setMsg('失败：' + (error ? adminErrorMessage(error) : '评论不存在或已被删除'));
  }

  async function handleReport(r: Report, ok: boolean) {
    const answer = ok ? null : await promptDialog('驳回原因（可选）：');
    if (!ok && answer === null) return;
    const note = answer ?? '';
    const { error } = await supabase.from('reports').update({
      status: ok ? 'done' : 'rejected', handle_note: note || null, handled_at: new Date().toISOString(),
    }).eq('id', r.id);
    if (!error) { await logAudit('report_handle', { id: r.id, result: ok ? 'done' : 'rejected', note }); load(); setMsg('已处理'); }
    else setMsg('失败：' + adminErrorMessage(error));
  }

  const isModerationHidden = (row: { deleted_at: string | null; moderation_status: string }) =>
    !!row.deleted_at || row.moderation_status === 'hidden';

  // 批量隐藏/恢复改走表格内选框：调用方把本页勾选的行传进来，这里只处理
  // 其中状态相符的行（已隐藏的不再隐藏、未隐藏的不再恢复），其余照旧逐条
  // 调 RPC 并逐条写审计。
  async function batchSetPostsHidden(targets: Post[], hide: boolean) {
    const applicable = targets.filter(post => hide ? !post.deleted_at : !!post.deleted_at);
    if (!applicable.length) {
      setMsg('当前选择中没有可' + (hide ? '隐藏' : '恢复') + '的帖子。');
      return;
    }
    const verb = hide ? '隐藏' : '恢复';
    if (!(await confirmDialog('确认' + verb + '选中的 ' + applicable.length + ' 条帖子？', { confirmText: '确认' + verb }))) return;

    setBatchBusy(true);
    let success = 0;
    let failed = 0;
    for (const post of applicable) {
      const { error } = await supabase.rpc('admin_set_post_hidden', {
        p_id: post.id,
        p_hidden: hide,
      });
      if (error) {
        failed++;
        continue;
      }
      success++;
      await logAudit(hide ? 'post_hide' : 'post_restore', { id: post.id, batch: true });
    }
    setBatchBusy(false);
    await load();
    setMsg(verb + '帖子完成：成功 ' + success + ' 条，失败 ' + failed + ' 条。');
  }

  async function batchSetCommentsHidden(targets: Cmt[], hide: boolean) {
    const applicable = targets.filter(comment => hide ? !comment.deleted_at : !!comment.deleted_at);
    if (!applicable.length) {
      setMsg('当前选择中没有可' + (hide ? '隐藏' : '恢复') + '的评论。');
      return;
    }
    const verb = hide ? '隐藏' : '恢复';
    if (!(await confirmDialog('确认' + verb + '选中的 ' + applicable.length + ' 条评论？', { confirmText: '确认' + verb }))) return;

    setBatchBusy(true);
    let success = 0;
    let failed = 0;
    for (const comment of applicable) {
      const { error } = await supabase.rpc('admin_set_comment_hidden', {
        p_id: comment.id,
        p_hidden: hide,
      });
      if (error) {
        failed++;
        continue;
      }
      success++;
      await logAudit(hide ? 'comment_hide' : 'comment_restore', { id: comment.id, batch: true });
    }
    setBatchBusy(false);
    await load();
    setMsg(verb + '评论完成：成功 ' + success + ' 条，失败 ' + failed + ' 条。');
  }

  const pending = reports.filter(r => r.status === 'pending').length;
  const trashCount = trashP.length + trashC.length + trashB.length;
  const hiddenPosts = posts.filter(p => isModerationHidden(p)).length;
  const hiddenComments = cmts.filter(c => isModerationHidden(c)).length;

  const postRows: PostRow[] = posts.map(p => ({ ...p, visibility: isModerationHidden(p) ? 'hidden' : 'visible' }));
  const commentRows: CommentRow[] = cmts.map(c => ({ ...c, visibility: isModerationHidden(c) ? 'hidden' : 'visible' }));
  const questionRows: QuestionRow[] = anonymousQuestions.map(q => ({
    ...q,
    qstate: q.moderation_hidden ? 'hidden' : q.status === 'answered' ? 'answered' : 'pending',
  }));
  const trashRows: TrashRow[] = [
    ...trashB.map(b => ({ key: 'b' + b.id, kind: 'board' as const, title: (b.title ? b.title + ' ' : '') + (b.content || '').slice(0, 120), author: names[b.author_id || ''] || '…', deletedAt: b.deleted_at || b.created_at, ref: b })),
    ...trashP.map(p => ({ key: 'p' + p.id, kind: 'post' as const, title: (p.content || '').slice(0, 120), author: names[p.author_id] || '…', deletedAt: p.deleted_at || p.created_at, ref: p })),
    ...trashC.map(c => ({ key: 'c' + c.id, kind: 'comment' as const, title: (c.content || '').slice(0, 120), author: names[c.author_id] || '…', deletedAt: c.deleted_at || c.created_at, ref: c })),
  ];

  const sectionLabel = (section?: string | null) => section === 'daily' ? '日常' : '动态';
  const postSectionLabel = (postId: number) =>
    postSections[postId] === 'daily' ? '日常' : postSections[postId] === 'feed' ? '动态' : '帖子';

  const postActions = (p: Post) => (
    <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
      {p.moderation_status === 'hidden' && <button className="mini" onClick={() => restoreModerated('post', p.id)}>恢复显示</button>}
      {!p.deleted_at && (p.pinned_at
        ? <button className="mini ghost" disabled={pinBusyId === p.id} onClick={() => setPin(p, false, p.is_featured)}>取消置顶</button>
        : <button className="mini ghost" disabled={pinBusyId === p.id || pinnedCount >= 3 || p.moderation_status === 'hidden'}
            title={p.moderation_status === 'hidden' ? '已隐藏的帖子不能置顶，请先恢复显示' : pinnedCount >= 3 ? '置顶已满 3 条，请先取消一条' : undefined}
            onClick={() => setPin(p, true, p.is_featured)}>置顶</button>)}
      {!p.deleted_at && <button className="mini ghost" disabled={pinBusyId === p.id} onClick={() => setPin(p, !!p.pinned_at, !p.is_featured)}>{p.is_featured ? '取消精选' : '精选'}</button>}
      {p.deleted_at
        ? <button className="mini" onClick={() => hidePost(p, false)}>恢复</button>
        : <button className="mini ghost" onClick={() => hidePost(p, true)}>隐藏</button>}
      <button className="mini danger" onClick={() => delPost(p)}>彻底删除</button>
    </span>
  );

  const SUB_TITLES: Record<typeof sub, { title: string; sub: string }> = {
    reports: { title: '举报处理', sub: '待处理举报先处理；驳回可留原因，处理结果写入审计日志。' },
    posts: { title: '帖子审核', sub: '每类最多载入最近 50 条；置顶帖排在动态流最前，最多 3 条；精选只加徽标，不改变排序。' },
    comments: { title: '评论审核', sub: '每类最多载入最近 50 条；隐藏与永久删除仍保留二次确认。' },
    trash: { title: '回收站', sub: '撤下的公告、隐藏的帖子和评论会先来到这里，可以恢复；彻底删除不可恢复。' },
    questions: { title: '匿名提问审核', sub: '隐藏后成员将无法继续查看；恢复后重新可见。' },
  };

  return (
    <div className="admin-moderation-page">
      <div className="admin-pro-stat-grid">
        <AdminStatCard label="待处理举报" value={pending} unit="条" hint="点卡切换到举报队列" deltaInvert onClick={() => setSub('reports')} />
        <AdminStatCard label="帖子" value={posts.length} unit="条" hint={`已隐藏 ${hiddenPosts} 条`} onClick={() => setSub('posts')} />
        <AdminStatCard label="评论" value={cmts.length} unit="条" hint={`已隐藏 ${hiddenComments} 条`} onClick={() => setSub('comments')} />
        <AdminStatCard label="回收站" value={trashCount} unit="条" hint="公告、帖子、评论合计" onClick={() => setSub('trash')} />
        <AdminStatCard label="匿名提问" value={anonymousQuestions.length} unit="条" hint="点卡切换到匿名提问队列" onClick={() => setSub('questions')} />
      </div>

      <section className="admin-pro-panel">
        <div className="admin-pro-panel-head">
          <div>
            <h3 className="admin-pro-panel-title">{SUB_TITLES[sub].title}</h3>
            <p className="admin-pro-panel-sub">{SUB_TITLES[sub].sub}</p>
          </div>
          <button className="mini ghost" disabled={refreshing} onClick={() => void refresh()}>{refreshing ? '刷新中…' : '刷新'}</button>
        </div>

        {sub === 'posts' && (
          <p className="admin-pro-panel-note" style={{ marginTop: 0, marginBottom: 10 }}>
            置顶 {pinnedCount}/3{pinnedCount >= 3 ? '（已满，请先取消一条再置顶）' : ''}。批量操作：勾选本页行后在表头批量隐藏 / 恢复。
          </p>
        )}

        {sub === 'reports' && (
          <AdminProTable<Report>
            columns={[
              {
                key: 'target', label: '举报对象',
                render: r => <strong>{r.target_type} #{r.target_id}</strong>,
              },
              { key: 'reason', label: '原因', render: r => <span className="admin-pro-cell-text">{r.reason}</span> },
              {
                key: 'status', label: '状态',
                render: r => <span className={['admin-pro-status-pill', r.status === 'pending' ? 'is-warning' : r.status === 'done' ? 'is-healthy' : 'is-waiting'].join(' ')}>{r.status === 'pending' ? '待处理' : r.status === 'done' ? '已处理' : '已驳回'}</span>,
              },
              { key: 'created_at', label: '时间', render: r => <span style={{ whiteSpace: 'nowrap' }}>{timeAgo(r.created_at)}</span> },
              {
                key: 'note', label: '处理备注',
                render: r => <span style={mut}>{r.handle_note || '—'}</span>,
              },
              {
                key: 'actions', label: '操作',
                render: r => r.status === 'pending' ? (
                  <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                    <button className="mini" onClick={() => handleReport(r, true)}>已处理</button>
                    <button className="mini ghost" onClick={() => handleReport(r, false)}>驳回</button>
                  </span>
                ) : <span style={mut}>—</span>,
              },
            ]}
            rows={reports}
            rowKey={r => r.id}
            searchKeys={r => `${r.reason} ${r.target_type} ${r.target_id} ${r.status}`}
            searchPlaceholder="搜索举报原因、对象类型、编号…"
            filters={[{
              key: 'status', label: '状态',
              options: [
                { value: 'pending', label: `待处理 ${reports.filter(r => r.status === 'pending').length}` },
                { value: 'done', label: `已处理 ${reports.filter(r => r.status === 'done').length}` },
                { value: 'rejected', label: `已驳回 ${reports.filter(r => r.status === 'rejected').length}` },
              ],
            }]}
            emptyText="没有符合条件的举报"
            ariaLabel="举报列表"
          />
        )}

        {sub === 'posts' && (
          <AdminProTable<PostRow>
            columns={[
              {
                key: 'content', label: '内容',
                render: p => (
                  <span>
                    <span className="admin-pro-cell-text">{(p.content || '').slice(0, 120)}</span>
                    <span className="admin-pro-cell-sub">{sectionLabel(p.section)} · #{p.id}{p.moderation_status === 'hidden' ? ` · 已被隐藏${p.hidden_reason ? ` · ${p.hidden_reason}` : ''}` : ''}{p.deleted_at ? ' · 已隐藏（回收站）' : ''}</span>
                  </span>
                ),
              },
              { key: 'author', label: '作者', render: p => <span>{names[p.author_id] || '…'}</span> },
              {
                key: 'visibility', label: '状态',
                render: p => (
                  <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
                    <span className={['admin-pro-status-pill', isModerationHidden(p) ? 'is-warning' : 'is-healthy'].join(' ')}>{isModerationHidden(p) ? '已隐藏' : '正常'}</span>
                    {p.pinned_at && <span className="admin-pro-status-pill is-info">置顶</span>}
                    {p.is_featured && <span className="admin-pro-status-pill is-waiting">精选</span>}
                  </span>
                ),
              },
              { key: 'created_at', label: '时间', render: p => <span style={{ whiteSpace: 'nowrap' }}>{timeAgo(p.created_at)}</span> },
              { key: 'actions', label: '操作', render: p => postActions(p) },
            ]}
            rows={postRows}
            rowKey={p => p.id}
            searchKeys={p => `${p.content ?? ''} ${names[p.author_id] ?? ''} ${p.id} ${p.hidden_reason ?? ''}`}
            searchPlaceholder="搜索内容、发布者、帖子编号…"
            filters={[{
              key: 'visibility', label: '状态',
              options: [
                { value: 'visible', label: `正常 ${postRows.filter(p => p.visibility === 'visible').length}` },
                { value: 'hidden', label: `已隐藏 ${hiddenPosts}` },
              ],
            }]}
            batchActions={[
              { label: '批量隐藏', run: rows => { void batchSetPostsHidden(rows, true); } },
              { label: '批量恢复', run: rows => { void batchSetPostsHidden(rows, false); } },
            ]}
            emptyText="没有符合条件的帖子"
            ariaLabel="帖子列表"
          />
        )}

        {sub === 'comments' && (
          <AdminProTable<CommentRow>
            columns={[
              {
                key: 'content', label: '内容',
                render: c => (
                  <span>
                    <span className="admin-pro-cell-text">{(c.content || '').slice(0, 120)}</span>
                    {c.moderation_status === 'hidden' && <span className="admin-pro-cell-sub">已被隐藏{c.hidden_reason ? ` · ${c.hidden_reason}` : ''}</span>}
                  </span>
                ),
              },
              { key: 'author', label: '作者', render: c => <span>{names[c.author_id] || '…'}</span> },
              { key: 'post', label: '所属帖子', render: c => <span>{postSectionLabel(c.post_id)} #{c.post_id}</span> },
              {
                key: 'visibility', label: '状态',
                render: c => <span className={['admin-pro-status-pill', isModerationHidden(c) ? 'is-warning' : 'is-healthy'].join(' ')}>{isModerationHidden(c) ? '已隐藏' : '正常'}</span>,
              },
              { key: 'created_at', label: '时间', render: c => <span style={{ whiteSpace: 'nowrap' }}>{timeAgo(c.created_at)}{c.deleted_at ? ' · 已隐藏（回收站）' : ''}</span> },
              {
                key: 'actions', label: '操作',
                render: c => (
                  <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                    {c.moderation_status === 'hidden' && <button className="mini" onClick={() => restoreModerated('comment', c.id)}>恢复显示</button>}
                    {c.deleted_at
                      ? <button className="mini" onClick={() => hideCmt(c, false)}>恢复</button>
                      : <button className="mini ghost" onClick={() => hideCmt(c, true)}>隐藏</button>}
                  </span>
                ),
              },
            ]}
            rows={commentRows}
            rowKey={c => c.id}
            searchKeys={c => `${c.content ?? ''} ${names[c.author_id] ?? ''} ${c.post_id} ${c.hidden_reason ?? ''}`}
            searchPlaceholder="搜索内容、发布者、帖子编号…"
            filters={[{
              key: 'visibility', label: '状态',
              options: [
                { value: 'visible', label: `正常 ${commentRows.filter(c => c.visibility === 'visible').length}` },
                { value: 'hidden', label: `已隐藏 ${hiddenComments}` },
              ],
            }]}
            batchActions={[
              { label: '批量隐藏', run: rows => { void batchSetCommentsHidden(rows, true); } },
              { label: '批量恢复', run: rows => { void batchSetCommentsHidden(rows, false); } },
            ]}
            emptyText="没有符合条件的评论"
            ariaLabel="评论列表"
          />
        )}

        {sub === 'questions' && (
          <AdminProTable<QuestionRow>
            columns={[
              {
                key: 'question', label: '提问',
                render: q => (
                  <span>
                    <span className="admin-pro-cell-text">{q.question}</span>
                    {q.answer && <span className="admin-pro-cell-sub">回答：{q.answer}</span>}
                  </span>
                ),
              },
              { key: 'people', label: '提问人 → 收件人', render: q => <span>{q.asker_name || '匿名提问'} → {q.recipient_name || '…'}</span> },
              {
                key: 'qstate', label: '状态',
                render: q => <span className={['admin-pro-status-pill', q.qstate === 'hidden' ? 'is-error' : q.qstate === 'answered' ? 'is-healthy' : 'is-warning'].join(' ')}>{q.qstate === 'hidden' ? '已隐藏' : q.qstate === 'answered' ? '已回答' : '待回答'}</span>,
              },
              { key: 'created_at', label: '时间', render: q => <span style={{ whiteSpace: 'nowrap' }}>{timeAgo(q.created_at)}{q.is_public ? ' · 公开' : ' · 不公开'}</span> },
              {
                key: 'actions', label: '操作',
                render: q => q.moderation_hidden
                  ? <button className="mini" onClick={() => setAnonymousQuestionHidden(q, false)}>恢复</button>
                  : <button className="mini ghost" onClick={() => setAnonymousQuestionHidden(q, true)}>隐藏</button>,
              },
            ]}
            rows={questionRows}
            rowKey={q => q.id}
            searchKeys={q => `${q.question} ${q.answer ?? ''} ${q.asker_name ?? ''} ${q.recipient_name ?? ''}`}
            searchPlaceholder="搜索提问、回答、提问人…"
            filters={[{
              key: 'qstate', label: '状态',
              options: [
                { value: 'pending', label: `待回答 ${questionRows.filter(q => q.qstate === 'pending').length}` },
                { value: 'answered', label: `已回答 ${questionRows.filter(q => q.qstate === 'answered').length}` },
                { value: 'hidden', label: `已隐藏 ${questionRows.filter(q => q.qstate === 'hidden').length}` },
              ],
            }]}
            emptyText="没有符合条件的匿名提问"
            ariaLabel="匿名提问列表"
          />
        )}

        {sub === 'trash' && (
          <AdminProTable<TrashRow>
            columns={[
              { key: 'kind', label: '类型', render: r => <strong>{KIND_LABEL[r.kind]}</strong> },
              { key: 'title', label: '内容', render: r => <span className="admin-pro-cell-text">{r.title}</span> },
              { key: 'author', label: '作者', render: r => <span>{r.author}</span> },
              { key: 'deletedAt', label: '删除于', render: r => <span style={{ whiteSpace: 'nowrap' }}>{timeAgo(r.deletedAt)}</span> },
              {
                key: 'actions', label: '操作',
                render: r => (
                  <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                    {r.kind === 'board' && <>
                      <button className="mini" onClick={() => restoreBoard(r.ref as BoardRow)}>恢复</button>
                      <button className="mini danger" onClick={() => purgeBoard(r.ref as BoardRow)}>彻底删除</button>
                    </>}
                    {r.kind === 'post' && <>
                      <button className="mini" onClick={() => hidePost(r.ref as Post, false)}>恢复</button>
                      <button className="mini danger" onClick={() => delPost(r.ref as Post)}>彻底删除</button>
                    </>}
                    {r.kind === 'comment' && <>
                      <button className="mini" onClick={() => hideCmt(r.ref as Cmt, false)}>恢复</button>
                      <button className="mini danger" onClick={() => purgeCmt(r.ref as Cmt)}>彻底删除</button>
                    </>}
                  </span>
                ),
              },
            ]}
            rows={trashRows}
            rowKey={r => r.key}
            searchKeys={r => `${r.title} ${r.author} ${KIND_LABEL[r.kind]}`}
            searchPlaceholder="搜索内容、作者…"
            filters={[{
              key: 'kind', label: '类型',
              options: [
                { value: 'board', label: `公告 ${trashB.length}` },
                { value: 'post', label: `帖子 ${trashP.length}` },
                { value: 'comment', label: `评论 ${trashC.length}` },
              ],
            }]}
            emptyText={trashCount === 0 ? '回收站是空的。撤下的公告、隐藏的帖子和评论会先来到这里，可以恢复。' : '这个筛选下没有内容。'}
            ariaLabel="回收站列表"
          />
        )}
      </section>
    </div>
  );
}

/* ---------------- 公告管理 ---------------- */
