import { adminErrorMessage } from '../lib/errorMessage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { ProfileAdminIdentity as Profile } from '../types/profile';
import { confirmDialog } from '../lib/dialog';
import AdminStatCard from './admin-pro/AdminStatCard';
import OptionSheet from './OptionSheet';
import AdminDateTimePicker, { formatShanghai } from './AdminDateTimePicker';

// wo55-164 发送失败重试入口：通知表（database.types.ts 的 notifications
// Row：id/profile_id/type/title/body/link/is_read/created_at）没有失败状态
// 字段，admin_send_notification_campaign 失败时直接抛错、不写任何行——
// 因此不存在「发送失败的通知行」可挂重试按钮。本项改为同类顶替：发送
// 失败时把失败那次的完整内容与收件人留在本页状态里，面板上给「重试发送」
// 按钮，点后按原发送逻辑（同一 RPC、同一参数口径）重发一次并刷新状态。
type FailedSend = {
  title: string; body: string; link: string;
  allRecipients: boolean; recipientIds: string[]; at: string;
};

type Notice = {
  id: string | number;
  profile_id: string;
  type: string | null;
  title: string | null;
  body: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
};

const typeLabels: Record<string, string> = {
  comment: '评论', like: '点赞', greeting: '留言', notice: '公告', admin_message: '管理员消息', moderation: '纪律处理',
  love: '表白', love_wall: '表白墙', system: '系统', feedback: '反馈进度',
};

// wo55-023 跳转路径常用预设（站内相对路径，点选填入，仍可手动改）。
// wo55-223：不存在的 '/discover' 已不在预设里——并行线 PR #1120 已把它换成真实路由
// /explore（发现页，路由表已核对；/discover 无匹配路由会 fallback 到 /home）。
// 本批保留 live 的换法，不再单独删项；预设路径均已核对真实存在。
const linkPresets = ['/me/notifications', '/explore', '/board', '/events', '/chat'];

// wo55-230 置顶 id 的本机存取（键名 qznb-admin-pinned-notifications）：
// 只存 id 字符串数组，读不到或格式不对时返回空数组，不打断列表展示。
const PINNED_NOTIFICATIONS_KEY = 'qznb-admin-pinned-notifications';
function loadPinnedNotificationIds(): string[] {
  try {
    const raw = localStorage.getItem(PINNED_NOTIFICATIONS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string');
  } catch { return []; }
}

// wo55-147/149：收件人显示名（profiles 映射优先，取不到时用 people 列表兜底，再取不到用 ID 前 8 位）。
function recipientDisplayName(id: string, profiles: Record<string, Profile>, people: Profile[]) {
  const p = profiles[id];
  if (p) return p.display_name || p.real_name || p.username || id.slice(0, 8);
  const person = people.find(item => item.id === id);
  return person?.display_name || person?.real_name || person?.username || id.slice(0, 8);
}

// wo55-148 通知模板快捷回复：点选填入标题 + 正文，链接保持用户已填的不动，仍可手动改。
// 文案写清是给管理员群发的通用提醒。
const noticeTemplates = [
  { key: 'announcement', label: '公告提醒', title: '公告提醒', body: '管理员群发提醒：站内发布了新的公告，请大家留意查看最新公告内容。' },
  { key: 'event', label: '活动提醒', title: '活动提醒', body: '管理员群发提醒：近期有新的社区活动，欢迎大家查看活动详情并参与。' },
  { key: 'discipline', label: '纪律提醒', title: '纪律提醒', body: '管理员群发提醒：请大家遵守社区规范，文明发言，共同维护良好的社区氛围。' },
  { key: 'welcome', label: '欢迎新人', title: '欢迎新人', body: '管理员群发提醒：欢迎新成员加入社区，请查看站内公告与活动，尽快熟悉社区。' },
];

// Pro 重做：通知中心是站内通知的收件箱（发 + 查记录），版式借
// chatwoot/chatwoot 的收件箱（约 41.4k stars）：顶部汇总卡可点切换
// 全部 / 未读 / 已读 + 搜索 + 按日期分组的列表，未读药丸 + 归档只隐藏
// 本次查看；发送表单改 Pro 面板与字段。查询、发送 RPC 与归档口径一字不动。
export default function AdminNotificationCenter({ setMsg }: { setMsg: (s: string) => void }) {
  const [rows, setRows] = useState<Notice[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [filter, setFilter] = useState<'all' | 'unread' | 'read'>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [people, setPeople] = useState<Profile[]>([]);
  const [composeOpen, setComposeOpen] = useState(false);
  const [allRecipients, setAllRecipients] = useState(true);
  const [selectedRecipients, setSelectedRecipients] = useState<string[]>([]);
  const [recipientQuery, setRecipientQuery] = useState('');
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [noticeLink, setNoticeLink] = useState('/me/notifications');
  const [sending, setSending] = useState(false);
  // BoardUI 式收件箱：归档只隐藏本次查看、不删数据、不改已读状态，刷新后恢复。
  const [archivedIds, setArchivedIds] = useState<string[]>([]);
  // wo55-320 只看已归档开关：打开后列表只显示 archivedIds 里的通知（归档口径
  // 不变：仅本次查看隐藏、不删数据、不改已读状态）；与现有类型/未读/收件人
  // 等筛选叠加（在已筛选结果里再过滤归档）；无已归档通知时开关禁用。
  const [onlyArchived, setOnlyArchived] = useState(false);
  // wo55-230 通知置顶（本机）：置顶 id 存 localStorage，只影响本次查看排序，
  // 不改数据库、不改已读状态；置顶的行排在列表最前并带「已置顶」标记。
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => loadPinnedNotificationIds());
  // wo55-229 未读按类型筛选：'all' 或 typeLabels 的键，未分类用 '__unknown__'；
  // 点一个类型只看该类型的未读通知，再点同一类型恢复全部；与 wo55-013 的
  // 类型筛选、wo55-132 只看未读开关叠加使用，共用 shown 的筛选口径。
  const [unreadTypeFilter, setUnreadTypeFilter] = useState<string>('all');
  // wo55-013 按通知类型筛选：'all' 或 typeLabels 的键，未分类用 '__unknown__'。
  const [typeFilter, setTypeFilter] = useState<string>('all');
  // wo55-014 按日期范围筛选。
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'yesterday' | 'last7'>('all');
  // wo55-015 排序：最新在前 / 最早在前。
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  // wo55-016 分页：第 1 页起，每页 20 / 50 / 全部。
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<20 | 50 | 'all'>(20);
  // wo55-019 正文展开状态：逐条受控，展开/收起全部按钮批量改写本页条目。
  const [bodyExpanded, setBodyExpanded] = useState<Record<string, boolean>>({});
  // wo55-114：仅看管理员发送。notifications 表没有 actor/来源/批量标识列
  // （见 database.types.ts 与 drift baseline 迁移）；核对全部写路径后，
  // 'notice' 仅由管理员群发 RPC admin_send_notification_campaign 写入，
  // 'admin_message' 仅由管理员私信 RPC 写入，前端没有任何直接 insert，
  // 因此按 type ∈ ('notice', 'admin_message') 区分管理员定向发送。
  const [adminOnly, setAdminOnly] = useState(false);
  // wo55-132 只看未读开关：打开时只显示未读（与上方「未读」筛选药丸是同一过滤，另见下方注释）。
  const [unreadOnly, setUnreadOnly] = useState(false);
  // wo55-131 一键全部标记已读进行中。
  const [markAllReadBusy, setMarkAllReadBusy] = useState(false);
  // wo55-147 按收件人筛选：'all' 或收件人 profile_id，选后只显示该收件人的通知。
  const [recipientFilter, setRecipientFilter] = useState<string>('all');
  // wo55-255 按发送人筛选：notifications 表没有发送人/actor 字段（见 wo55-114
  // 的核对），按类型口径区分发送方——管理员（群发通知/管理员私信/纪律处理）、
  // 系统（系统通知/反馈进度）、成员触发（评论/点赞/留言/表白等由成员操作触发），
  // 其余类型归「其他」。选项从已加载通知去重、附条数；只筛当前已加载行。
  const [senderFilter, setSenderFilter] = useState<string>('all');
  // wo55-164 上次发送失败的内容（见文件顶部 FailedSend 说明）：有值时显示重试面板。
  const [failedSend, setFailedSend] = useState<FailedSend | null>(null);
  // wo55-165 自定义日期范围筛选：起止日期用站内 AdminDateTimePicker 选；
  // 与 wo55-014 的快捷 chips 互斥——开自定义时 chips 回到「全部日期」，点 chips 时关自定义，避免两者叠加筛空。
  const [customRangeOpen, setCustomRangeOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  // wo55-166 通知正文全文搜索：只按正文关键词过滤（与上方通用搜索分开，后者还搜标题/成员/ID）。
  const [bodyQuery, setBodyQuery] = useState('');
  // wo55-294 通知标题关键词搜索：只按标题关键词过滤（与上方通用搜索分开，
  // 后者还搜正文/成员/ID；与 wo55-166 正文搜索对称，只看 title 字段）。
  const [titleQuery, setTitleQuery] = useState('');
  // wo55-179 只看有链接的通知：打开时只显示 link 字段非空的通知。
  const [onlyWithLink, setOnlyWithLink] = useState(false);
  // wo55-275 只看置顶开关：打开后只列已置顶通知（复用 wo55-230 的置顶口径：
  // 本机 localStorage 的 pinnedIds）；与现有全部筛选叠加。
  const [pinnedOnly, setPinnedOnly] = useState(false);
  // wo55-334 按角色快选收件人用的角色表：people（profiles 直查，只取
  // id/username/display_name/real_name）没有 role 字段；角色取自超管专用
  // RPC admin_member_accounts（011 迁移，返回每人 role：member/admin/
  // super_admin；普通管理员调用会被 42501 拒绝，见 AdminAccountManagement
  // 的核对注释）。取不到时 rolesAvailable 为 false，快捷按钮禁用并写清原因，
  // 不编造角色、不改 profiles 查询、不改权限口径。
  const [memberRoles, setMemberRoles] = useState<Record<string, string>>({});
  const [rolesAvailable, setRolesAvailable] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setMsg('');
    const { data, error } = await supabase
      .from('notifications')
      .select('id,profile_id,type,title,body,link,is_read,created_at')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) {
      setMsg('通知中心读取失败：当前管理员可能没有 notifications 表的读取权限。为保护用户隐私，本页不会尝试绕过数据库权限。');
      setLoading(false);
      setLoaded(true);
      return;
    }
    const next = (data || []) as Notice[];
    setRows(next);
    const { data: joinedPeople, error: peopleListError } = await supabase
      .from('profiles')
      .select('id,username,display_name,real_name')
      .eq('joined', true)
      .order('created_at', { ascending: false })
      .limit(1000);
    if (!peopleListError) setPeople((joinedPeople || []) as Profile[]);
    // wo55-334：角色表取自超管专用 RPC admin_member_accounts（同 AdminBulkEmail
    // 取邮箱的写法：失败时静默回退，rolesAvailable 保持 false，快捷按钮禁用，
    // 不影响名单加载与发送；只读角色、不做权限判定）。
    const { data: accountRows, error: accountsError } = await supabase.rpc('admin_member_accounts');
    if (!accountsError && Array.isArray(accountRows)) {
      const map: Record<string, string> = {};
      (accountRows as Array<{ id?: string; role?: string }>).forEach(r => {
        if (r?.id && r?.role) map[r.id] = r.role;
      });
      setMemberRoles(map);
      setRolesAvailable(true);
    } else {
      setMemberRoles({});
      setRolesAvailable(false);
    }
    // wo55-133 成员管理页「给已选成员发通知」的 handoff：读到即预填收件人
    // 并打开发送表单；只认已加入成员 id，用后清除该键，避免刷新后重复带入。
    try {
      const raw = localStorage.getItem('qznb-admin-notify-recipients');
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          const joinedIds = new Set(((joinedPeople || []) as Profile[]).map(p => p.id));
          const ids = parsed.filter((id): id is string => typeof id === 'string' && joinedIds.has(id)).slice(0, 100);
          if (ids.length) {
            setSelectedRecipients(ids);
            setAllRecipients(false);
            setComposeOpen(true);
            setMsg(`已从成员管理带入 ${ids.length} 位收件人，请填写标题与正文后发送。`);
          }
        }
        localStorage.removeItem('qznb-admin-notify-recipients');
      }
    } catch { /* handoff 读失败不打断列表展示 */ }
    const ids = [...new Set(next.map(n => n.profile_id).filter(Boolean))];
    if (ids.length) {
      const { data: people, error: peopleError } = await supabase
        .from('profiles')
        .select('id,username,display_name,real_name')
        .in('id', ids);
      if (!peopleError) {
        setProfiles(Object.fromEntries((people || []).map(p => [p.id, p])));
      }
    } else setProfiles({});
    setLoading(false);
    setLoaded(true);
  }, [setMsg]);

  useEffect(() => { void load(); }, [load]);

  const counts = useMemo(() => ({
    all: rows.length,
    unread: rows.filter(n => !n.is_read).length,
    read: rows.filter(n => n.is_read).length,
    // wo55-114：管理员定向发送条数（群发 notice + 管理员私信 admin_message）。
    adminSent: rows.filter(n => n.type === 'notice' || n.type === 'admin_message').length,
  }), [rows]);

  // wo55-013 各类型数量（从现有 typeLabels 派生，未分类单计）。
  const typeCounts = useMemo(() => {
    const next: Record<string, number> = Object.fromEntries(Object.keys(typeLabels).map(k => [k, 0]));
    let unknown = 0;
    rows.forEach(n => {
      const key = n.type || '';
      if (key && key in next) next[key] += 1;
      else unknown += 1;
    });
    return { byType: next, unknown };
  }, [rows]);

  // wo55-179 有链接的通知条数（link 字段非空）。
  const linkedCount = useMemo(() => rows.filter(n => (n.link || '').trim()).length, [rows]);
  // wo55-320：已归档条数（最近 200 条已加载行里在 archivedIds 中的条数；
  // 归档只隐藏本次查看，刷新后恢复，因此只按当前已加载行统计）。
  const archivedCount = useMemo(() => rows.filter(n => archivedIds.includes(String(n.id))).length, [rows, archivedIds]);
  // wo55-275：已置顶条数（最近 200 条已加载行里在 pinnedIds 中的条数）。
  const pinnedCount = useMemo(() => rows.filter(n => pinnedIds.includes(String(n.id))).length, [rows, pinnedIds]);

  // wo55-229 未读通知按类型分组计数：只统计未读（is_read=false），只列
  // 有未读的类型；与 wo55-202 的类型分布不同（那是当前筛选结果的全部类型）。
  const unreadTypeCounts = useMemo(() => {
    const byType: Record<string, number> = Object.fromEntries(Object.keys(typeLabels).map(k => [k, 0]));
    let unknown = 0;
    let total = 0;
    rows.forEach(n => {
      if (n.is_read) return;
      total += 1;
      const key = n.type || '';
      if (key && key in byType) byType[key] += 1;
      else unknown += 1;
    });
    return { byType, unknown, total };
  }, [rows]);

  // wo55-026 今日新增数（按本地日期零点起算，与日期筛选同一口径）。
  const todayCount = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return rows.filter(n => n.created_at && new Date(n.created_at).getTime() >= start.getTime()).length;
  }, [rows]);

  const filteredPeople = useMemo(() => {
    const q = recipientQuery.trim().toLocaleLowerCase();
    return people.filter(p => !q || [p.username, p.display_name, p.real_name, p.id]
      .filter(Boolean).join(' ').toLocaleLowerCase().includes(q));
  }, [people, recipientQuery]);

  function toggleRecipient(id: string) {
    if (selectedRecipients.includes(id)) {
      setSelectedRecipients(current => current.filter(value => value !== id));
      return;
    }
    if (selectedRecipients.length >= 100) {
      setMsg('指定收件人最多 100 个。');
      return;
    }
    setSelectedRecipients(current => [...current, id]);
  }

  // wo55-024 收件人全选 / 清空已选：全选受 100 人上限约束，超限按现有口径提示。
  function selectAllRecipients() {
    if (!people.length) return setMsg('成员名单尚未成功加载，或目前没有已加入成员，暂不能发送。');
    if (people.length > 100) {
      setSelectedRecipients(people.slice(0, 100).map(p => p.id));
      setMsg('指定收件人最多 100 个，已选前 100 位成员。');
      return;
    }
    setSelectedRecipients(people.map(p => p.id));
  }

  // wo55-334：已加入成员里各角色的人数（角色表见上方 state 注释；角色未取到时为 0）。
  const adminRecipientCount = useMemo(() => people.filter(p => memberRoles[p.id] === 'admin').length, [people, memberRoles]);
  const superAdminRecipientCount = useMemo(() => people.filter(p => memberRoles[p.id] === 'super_admin').length, [people, memberRoles]);

  // wo55-334 只选管理员 / 只选超管：把对应角色的已加入成员加入已选收件人
  // （不清空已有选择，仍受 100 人上限约束：已有已选占满时不加、能加多少加
  // 多少，超限的如实报数，不静默丢弃）。角色含义：admin = 内容管理员，
  // super_admin = 超级管理员（与账号管理页的角色口径一致）。
  function selectRecipientsByRole(role: 'admin' | 'super_admin') {
    if (!rolesAvailable) { setMsg('当前账号看不到成员角色（角色信息仅超级管理员可见），无法按角色选收件人。'); return; }
    const roleLabel = role === 'admin' ? '内容管理员' : '超级管理员';
    const ids = people.filter(p => memberRoles[p.id] === role).map(p => p.id);
    if (!ids.length) { setMsg(`已加入成员里没有${roleLabel}。`); return; }
    const fresh = ids.filter(id => !selectedRecipients.includes(id));
    const already = ids.length - fresh.length;
    const room = 100 - selectedRecipients.length;
    if (room <= 0) { setMsg('指定收件人已满 100 人，无法再加入。'); return; }
    const added = fresh.slice(0, room);
    setSelectedRecipients(prev => [...prev, ...added]);
    const skipped = fresh.length - added.length;
    setMsg(`已加入 ${added.length} 位${roleLabel}${already ? `（${already} 位已在已选里）` : ''}${skipped ? `，另有 ${skipped} 位因 100 人上限未加入` : ''}。`);
  }

  async function sendNotification() {
    if (!noticeTitle.trim() || noticeTitle.trim().length > 120) return setMsg('通知标题需填写，且不超过 120 字。');
    if (!noticeBody.trim() || noticeBody.trim().length > 2000) return setMsg('通知正文需填写，且不超过 2000 字。');
    const link = noticeLink.trim() || '/me/notifications';
    if (!link.startsWith('/') || link.startsWith('//') || link.length > 300) return setMsg('跳转地址必须是站内相对路径。');
    if (!people.length) return setMsg('成员名单尚未成功加载，或目前没有已加入成员，暂不能发送。');
    if (!allRecipients && !selectedRecipients.length) return setMsg('请先选择收件成员。');
    const recipientCount = allRecipients ? people.length : selectedRecipients.length;
    if (allRecipients && recipientCount > 1000) return setMsg('全体发送人数超过 1000，请改为分批指定成员。');
    if (!(await confirmDialog(
      '确认向' + (allRecipients ? '全部已加入成员' : '选中的 ' + recipientCount + ' 位成员')
      + '发送站内通知？发送后无法撤回。',
      { confirmText: '确认发送' },
    ))) return;

    setSending(true);
    const { data: sent, error } = await supabase.rpc('admin_send_notification_campaign', {
      p_title: noticeTitle.trim(),
      p_body: noticeBody.trim(),
      p_link: link,
      p_recipient_ids: allRecipients ? undefined : selectedRecipients,
    });
    setSending(false);
    if (error) {
      // wo55-164：发送失败时把本次内容与收件人留下来，供重试面板重发（不写库、不丢内容）。
      setFailedSend({
        title: noticeTitle.trim(), body: noticeBody.trim(), link,
        allRecipients, recipientIds: [...selectedRecipients], at: new Date().toISOString(),
      });
      setMsg('发送站内通知失败：' + adminErrorMessage(error));
      return;
    }
    setFailedSend(null);
    setMsg('站内通知已创建，成功写入 ' + sent + ' 位成员的通知列表。手机推送或邮件送达不在本功能范围内。');
    setNoticeTitle('');
    setNoticeBody('');
    setNoticeLink('/me/notifications');
    setSelectedRecipients([]);
    setComposeOpen(false);
    await load();
  }

  // wo55-164 重试发送：按上次失败的原内容与原收件人重发一次（同一 RPC、
  // 同一参数口径，含原发送逻辑的站内二次确认）；成功后清掉失败记录并刷新
  // 列表，再失败则更新失败时间、保留面板可继续重试。
  async function retryFailedSend() {
    if (!failedSend) return;
    if (!(await confirmDialog(
      '确认按上次失败的内容重新发送站内通知？收件人与上次相同，发送后无法撤回。',
      { confirmText: '重试发送' },
    ))) return;
    setSending(true);
    const { data: sent, error } = await supabase.rpc('admin_send_notification_campaign', {
      p_title: failedSend.title,
      p_body: failedSend.body,
      p_link: failedSend.link,
      p_recipient_ids: failedSend.allRecipients ? undefined : failedSend.recipientIds,
    });
    setSending(false);
    if (error) {
      setFailedSend({ ...failedSend, at: new Date().toISOString() });
      setMsg('重试发送失败：' + adminErrorMessage(error));
      return;
    }
    setFailedSend(null);
    setMsg('重试发送成功，成功写入 ' + sent + ' 位成员的通知列表。');
    await load();
  }

  // wo55-013/014/015 筛选 + 排序（分页前）：类型、日期范围、已读状态、搜索、排序。
  // wo55-147：再按收件人筛选（recipientFilter 为 'all' 时不过滤）。
  // wo55-165：自定义日期范围打开时用起止时间筛创建时间（与 wo55-014 快捷 chips 互斥）。
  // wo55-166：再按正文关键词过滤（只看 body 字段）。
  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    const bq = bodyQuery.trim().toLocaleLowerCase();
    // wo55-294：标题关键词（只看 title 字段）。
    const tq = titleQuery.trim().toLocaleLowerCase();
    const startOf = (d: Date) => { const c = new Date(d); c.setHours(0, 0, 0, 0); return c.getTime(); };
    const today = startOf(new Date());
    const list = rows.filter(n => {
      // wo55-320：只看已归档打开时只留 archivedIds 里的通知，关闭时照旧排除
      // 已归档（与现有全部筛选叠加，在已筛选结果里再过滤归档）。
      if (onlyArchived) { if (!archivedIds.includes(String(n.id))) return false; }
      else if (archivedIds.includes(String(n.id))) return false;
      if (recipientFilter !== 'all' && n.profile_id !== recipientFilter) return false;
      // wo55-255 按发送人筛选（只筛当前已加载行）。
      if (senderFilter !== 'all' && senderOf(n) !== senderFilter) return false;
      if (filter === 'unread' && n.is_read) return false;
      if (filter === 'read' && !n.is_read) return false;
      // wo55-132 只看未读开关打开时只显示未读（与上面 filter 的未读筛选叠加；
      // 打开开关时自动把 filter 切回「全部」，避免两者叠加筛出空列表）。
      if (unreadOnly && n.is_read) return false;
      // wo55-229 未读按类型筛选：只看该类型的未读通知（与 wo55-013 类型筛选、
      // wo55-132 只看未读开关叠加；wo55-201 未读导出复用同一份 shown 口径）。
      if (unreadTypeFilter !== 'all') {
        if (n.is_read) return false;
        if (unreadTypeFilter === '__unknown__') {
          if (n.type && n.type in typeLabels) return false;
        } else if (n.type !== unreadTypeFilter) return false;
      }
      // wo55-114：仅管理员发送（群发 notice + 管理员私信 admin_message）。
      if (adminOnly && n.type !== 'notice' && n.type !== 'admin_message') return false;
      // wo55-179 只看有链接的通知：link 字段非空才显示。
      if (onlyWithLink && !(n.link || '').trim()) return false;
      // wo55-275 只看置顶开关打开时只列已置顶通知（wo55-230 的本机置顶口径）。
      if (pinnedOnly && !pinnedIds.includes(String(n.id))) return false;
      if (typeFilter !== 'all') {
        if (typeFilter === '__unknown__') {
          if (n.type && n.type in typeLabels) return false;
        } else if (n.type !== typeFilter) return false;
      }
      if (customRangeOpen) {
        const t = n.created_at ? new Date(n.created_at).getTime() : 0;
        if (customFrom && t < new Date(customFrom).getTime()) return false;
        if (customTo && t > new Date(customTo).getTime()) return false;
      } else if (dateFilter !== 'all') {
        const t = n.created_at ? startOf(new Date(n.created_at)) : 0;
        if (dateFilter === 'today' && t < today) return false;
        if (dateFilter === 'yesterday' && (t < today - 864e5 || t >= today)) return false;
        if (dateFilter === 'last7' && t < today - 6 * 864e5) return false;
      }
      if (bq && !(n.body || '').toLocaleLowerCase().includes(bq)) return false;
      // wo55-294：再按标题关键词过滤（只看 title 字段）。
      if (tq && !(n.title || '').toLocaleLowerCase().includes(tq)) return false;
      if (!q) return true;
      const p = profiles[n.profile_id];
      return [n.title, n.body, n.type, n.profile_id, p?.username, p?.display_name, p?.real_name]
        .filter(Boolean).join(' ').toLocaleLowerCase().includes(q);
    });
    list.sort((a, b) => {
      const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
      const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
      return sortOrder === 'desc' ? tb - ta : ta - tb;
    });
    return list;
  }, [rows, profiles, filter, query, archivedIds, onlyArchived, typeFilter, dateFilter, sortOrder, adminOnly, unreadOnly, recipientFilter, senderFilter, customRangeOpen, customFrom, customTo, bodyQuery, titleQuery, onlyWithLink, unreadTypeFilter, pinnedOnly, pinnedIds]);

  // wo55-202 通知类型分布（当前筛选下各类型数量）：按 shown（当前全部筛选
  // 结果，含类型筛选本身）分组；有记录的类型才列出，未分类单计；占比按 shown
  // 总数算，行按条数降序。注意：必须放在 shown 定义之后（useMemo 回调立即执行，
  // 放前面会撞 shown 的 TDZ）。
  const typeDistribution = useMemo(() => {
    const total = shown.length;
    const rows = Object.entries(typeLabels)
      .map(([key, label]) => ({ key, label, count: shown.filter(n => n.type === key).length }))
      .filter(item => item.count > 0);
    const unknown = shown.filter(n => !(n.type && n.type in typeLabels)).length;
    if (unknown > 0) rows.push({ key: '__unknown__', label: '未分类', count: unknown });
    return { total, rows: rows.sort((a, b) => b.count - a.count) };
  }, [shown]);

  // wo55-255 发送方口径（见上方 state 注释）：按 type 分组，选项从已加载
  // 通知去重，只列已加载行里出现过的发送方，附条数。
  const senderLabels: Record<string, string> = { admin: '管理员', system: '系统', member: '成员触发', __other__: '其他' };
  function senderOf(n: Notice): string {
    if (n.type === 'notice' || n.type === 'admin_message' || n.type === 'moderation') return 'admin';
    if (n.type === 'system' || n.type === 'feedback') return 'system';
    if (n.type === 'comment' || n.type === 'like' || n.type === 'greeting' || n.type === 'love' || n.type === 'love_wall') return 'member';
    return '__other__';
  }
  const senderOptions = useMemo(() => {
    const counts = new Map<string, number>();
    rows.forEach(n => { const key = senderOf(n); counts.set(key, (counts.get(key) ?? 0) + 1); });
    return (['admin', 'system', 'member', '__other__'] as const)
      .filter(key => (counts.get(key) ?? 0) > 0)
      .map(key => ({ key, label: senderLabels[key], count: counts.get(key) ?? 0 }));
  }, [rows]);

  // wo55-147 收件人选项：已加入成员（people）与当前通知里出现过的收件人取并集，显示姓名，按姓名排序。
  const recipientOptions = useMemo(() => {
    const byId = new Map<string, string>();
    people.forEach(person => byId.set(person.id, person.display_name || person.real_name || person.username || person.id.slice(0, 8)));
    rows.forEach(n => {
      if (n.profile_id && !byId.has(n.profile_id)) byId.set(n.profile_id, recipientDisplayName(n.profile_id, profiles, people));
    });
    return [...byId.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  }, [people, rows, profiles]);

  // wo55-149 收件人通知量 Top 榜：取当前筛选结果（shown）按 profile_id 分组取前 5 名。
  const topRecipients = useMemo(() => {
    const counts = new Map<string, number>();
    shown.forEach(n => { if (n.profile_id) counts.set(n.profile_id, (counts.get(n.profile_id) ?? 0) + 1); });
    return [...counts.entries()]
      .map(([id, count]) => ({ id, count, name: recipientDisplayName(id, profiles, people) }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [shown, profiles, people]);

  // wo55-016 切换筛选或排序后回到第 1 页。
  // wo55-165/166：自定义日期范围与正文搜索变化时同样回到第 1 页。
  // wo55-179：只看有链接的通知开关变化时同样回到第 1 页。
  // wo55-229：未读按类型筛选变化时同样回到第 1 页。
  // wo55-255：按发送人筛选变化时同样回到第 1 页。
  // wo55-275：只看置顶开关变化时同样回到第 1 页。
  // wo55-293/294：清除全部筛选与标题搜索变化时同样回到第 1 页。
  // wo55-320：只看已归档开关变化时同样回到第 1 页。
  useEffect(() => { setPage(1); }, [filter, typeFilter, dateFilter, sortOrder, query, pageSize, adminOnly, unreadOnly, recipientFilter, senderFilter, customRangeOpen, customFrom, customTo, bodyQuery, titleQuery, onlyWithLink, unreadTypeFilter, pinnedOnly, onlyArchived]);

  // wo55-016 分页：页码夹在合法范围内，分组只对当前页条目做。
  const totalPages = pageSize === 'all' ? 1 : Math.max(1, Math.ceil(shown.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paged = useMemo(() => {
    if (pageSize === 'all') return shown;
    return shown.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  }, [shown, pageSize, currentPage]);

  // wo55-201 当前筛选结果里的未读条数（导出未读 CSV 的按钮文案与禁用状态共用）。
  const unreadShownCount = useMemo(() => shown.filter(n => !n.is_read).length, [shown]);

  // wo55-017 导出当前筛选结果为 CSV：时间、类型、标题、接收成员、已读状态。
  // wo55-180：再加「链接」列（link 字段，无链接留空）。
  // wo55-201：抽成通用导出（列表 + 文件名标识 + 完成提示由调用方给），未读导出复用同一写法。
  function exportNoticesCsv(list: Notice[], fileLabel: string, doneMsg: string) {
    const escapeCell = (value: string) => '"' + value.replace(/"/g, '""') + '"';
    const lines = [['时间', '类型', '标题', '接收成员', '已读状态', '链接'].map(escapeCell).join(',')];
    list.forEach(n => {
      const p = profiles[n.profile_id];
      lines.push([
        n.created_at ? new Date(n.created_at).toLocaleString() : '时间未知',
        typeLabels[n.type || ''] || n.type || '未分类',
        n.title || '（无标题）',
        p?.display_name || p?.real_name || p?.username || n.profile_id || '未知',
        n.is_read ? '已读' : '未读',
        n.link || '',
      ].map(escapeCell).join(','));
    });
    const today = new Date();
    const stamp = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '通知中心' + (fileLabel ? '-' + fileLabel : '') + '-' + stamp + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setMsg(doneMsg);
  }

  function exportCsv() {
    exportNoticesCsv(shown, '', '已导出当前筛选的 ' + shown.length + ' 条通知为 CSV。');
  }

  // wo55-201 未读通知一键导出 CSV：只导当前筛选结果里的未读通知（已归档的
  // 已排除在 shown 外），列与文件名写法与 wo55-017/180 相同；无未读时不下载。
  function exportUnreadCsv() {
    const unread = shown.filter(n => !n.is_read);
    if (!unread.length) { setMsg('当前筛选结果里没有未读通知可导出。'); return; }
    exportNoticesCsv(unread, '未读', '已导出当前筛选结果里的 ' + unread.length + ' 条未读通知为 CSV。');
  }

  // wo55-018 单条通知复制标题 + 正文（剪贴板不可用时用临时文本域兜底）。
  async function copyNotice(n: Notice) {
    const text = (n.title || '（无标题）') + (n.body ? '\n' + n.body : '');
    try {
      await navigator.clipboard.writeText(text);
      setMsg('已复制该条通知的标题与正文。');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setMsg('已复制该条通知的标题与正文。');
      } catch {
        setMsg('复制失败：当前浏览器不允许访问剪贴板，请手动复制。');
      }
      ta.remove();
    }
  }

  // wo55-305 复制通知链接：只复制 link 字段本身（站内相对路径，如 /explore），
  // 不拼域名、不改链接；剪贴板不可用时用临时文本域兜底（复用 wo55-018 写法）。
  async function copyNoticeLink(n: Notice) {
    const link = (n.link || '').trim();
    if (!link) { setMsg('这条通知没有设置跳转链接。'); return; }
    try {
      await navigator.clipboard.writeText(link);
      setMsg('已复制通知链接');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = link;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setMsg('已复制通知链接');
      } catch {
        setMsg('复制失败：当前浏览器不允许访问剪贴板，请手动复制。');
      }
      ta.remove();
    }
  }

  // wo55-230 置顶 / 取消置顶：只改本机 pinnedIds 并写回 localStorage，
  // 不改数据库、不改已读状态；排序只在本次查看的列表分组里生效。
  function togglePin(id: string) {
    setPinnedIds(prev => {
      const next = prev.includes(id) ? prev.filter(value => value !== id) : [...prev, id];
      try { localStorage.setItem(PINNED_NOTIFICATIONS_KEY, JSON.stringify(next)); } catch { /* 本机存不下只影响置顶，不阻断列表 */ }
      return next;
    });
  }

  // wo55-020 批量归档：归档当前筛选结果里的全部已读通知，只进 archivedIds。
  function archiveAllRead() {
    const readIds = shown.filter(n => n.is_read).map(n => String(n.id));
    if (!readIds.length) return setMsg('当前筛选结果里没有已读通知可归档。');
    setArchivedIds(prev => [...new Set([...prev, ...readIds])]);
    setMsg('已归档当前筛选结果里的 ' + readIds.length + ' 条已读通知（仅本次查看隐藏，不删数据、不改已读状态）。');
  }

  // wo55-131 一键全部标记已读：复用成员端 Friends.tsx markNotificationRead 的
  // 单条写法（notifications 表直 update is_read=true），对当前筛选结果里的
  // 未读通知逐条调用；逐条带 .select('id') 回读计成功，完成后刷新列表并报
  // 成功/失败数。注意权限口径：仓库迁移里的 nt_upd 策略只允许改
  // profile_id = 本人的行（drift baseline），所以他人名下的通知行会返回
  // 0 行、计入失败并如实提示；要管理员能改全站通知需另立 RPC/迁移线，本项
  // 不新增后端、不改 RLS。
  async function markAllRead() {
    const targets = shown.filter(n => !n.is_read);
    if (!targets.length) return setMsg('当前筛选结果里没有未读通知。');
    setMarkAllReadBusy(true);
    let ok = 0;
    let failed = 0;
    for (const n of targets) {
      const { data, error } = await supabase.from('notifications')
        .update({ is_read: true })
        .eq('id', Number(n.id))
        .select('id');
      if (error || !data || data.length === 0) failed += 1;
      else ok += 1;
    }
    setMarkAllReadBusy(false);
    await load();
    setMsg(failed === 0
      ? `已全部标记已读：${ok} 条。`
      : `标记已读完成：成功 ${ok} 条，失败 ${failed} 条（失败的可能是他人名下的通知，当前权限只允许改自己的行）。`);
  }

  // wo55-019 展开全部正文 / 收起全部：批量改写当前页有正文条目的展开状态。
  const pagedBodyIds = paged.filter(n => n.body).map(n => String(n.id));
  const allBodyExpanded = pagedBodyIds.length > 0 && pagedBodyIds.every(id => bodyExpanded[id]);
  function toggleExpandAll() {
    const next = !allBodyExpanded;
    setBodyExpanded(prev => {
      const copy = { ...prev };
      pagedBodyIds.forEach(id => { copy[id] = next; });
      return copy;
    });
  }

  // wo55-293 一键清除全部筛选：把类型/日期（快捷 chips 与自定义范围）/
  // 收件人/发送人/未读（筛选药丸与开关）/仅管理员发送/只看有链接/只看置顶/
  // 只看已归档/未读按类型/通用搜索/正文搜索/标题搜索全部恢复默认，排序恢复最新在前；
  // 已归档（本次查看隐藏）与本机置顶不属于筛选条件，不动。
  const hasActiveFilters = filter !== 'all' || query.trim() !== '' || bodyQuery.trim() !== '' || titleQuery.trim() !== ''
    || typeFilter !== 'all' || dateFilter !== 'all' || customRangeOpen || customFrom !== '' || customTo !== ''
    || sortOrder !== 'desc' || adminOnly || unreadOnly || recipientFilter !== 'all' || senderFilter !== 'all'
    || unreadTypeFilter !== 'all' || onlyWithLink || pinnedOnly || onlyArchived;
  function clearAllFilters() {
    setFilter('all');
    setQuery('');
    setBodyQuery('');
    setTitleQuery('');
    setTypeFilter('all');
    setDateFilter('all');
    setCustomRangeOpen(false);
    setCustomFrom('');
    setCustomTo('');
    setSortOrder('desc');
    setAdminOnly(false);
    setUnreadOnly(false);
    setRecipientFilter('all');
    setSenderFilter('all');
    setUnreadTypeFilter('all');
    setOnlyWithLink(false);
    setPinnedOnly(false);
    setOnlyArchived(false);
    setMsg('已清除全部筛选，恢复默认排序（最新在前）。');
  }

  // 按日期分组（今天 / 昨天 / 更早），只对当前页条目分组；组内顺序沿用当前排序。
  // wo55-230：置顶的行单独成「已置顶」组排在列表最前（组内仍按当前排序），
  // 只影响本次查看的展示顺序，不改数据库、不改已读状态。
  const grouped = useMemo(() => {
    const startOf = (d: Date) => { const c = new Date(d); c.setHours(0, 0, 0, 0); return c.getTime(); };
    const today = startOf(new Date());
    const pinnedSet = new Set(pinnedIds);
    const pinnedItems = paged.filter(n => pinnedSet.has(String(n.id)));
    const groups: { label: string; items: Notice[] }[] = [
      { label: '今天', items: [] },
      { label: '昨天', items: [] },
      { label: '更早', items: [] },
    ];
    paged.filter(n => !pinnedSet.has(String(n.id))).forEach(n => {
      const t = n.created_at ? startOf(new Date(n.created_at)) : 0;
      if (t >= today) groups[0].items.push(n);
      else if (t >= today - 864e5) groups[1].items.push(n);
      else groups[2].items.push(n);
    });
    return [
      ...(pinnedItems.length ? [{ label: '已置顶', items: pinnedItems }] : []),
      ...groups.filter(g => g.items.length > 0),
    ];
  }, [paged, pinnedIds]);

  return <section className="admin-notifications-page">
    <div className="admin-pro-panel">
      <div className="admin-pro-panel-head">
        <div>
          <h2 className="admin-pro-panel-title" style={{ fontSize: 16 }}>发送站内通知</h2>
          <p className="admin-pro-panel-sub">通知会出现在成员的通知中心，不代表系统推送或邮件送达。</p>
        </div>
        <button type="button" className="mini ghost" onClick={() => setComposeOpen(value => !value)}>{composeOpen ? '收起' : '新建通知'}</button>
      </div>
      {composeOpen && <div style={{ display: 'grid', gap: 10 }}>
        {/* wo55-148 通知模板快捷回复：点选填入标题与正文，链接保持用户已填的不动，仍可手动改。 */}
        <div>
          <div style={{ fontSize: 12.5, color: 'rgba(0,0,0,0.88)', marginBottom: 6 }}>模板快捷回复（管理员群发的通用提醒，点选填入后仍可手动改）</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {noticeTemplates.map(template => <button key={template.key} type="button"
              className="admin-pro-chip" onClick={() => { setNoticeTitle(template.title); setNoticeBody(template.body); }}>{template.label}</button>)}
          </div>
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5, color: 'rgba(0,0,0,0.88)' }}>
          <input type="checkbox" checked={allRecipients} onChange={e => setAllRecipients(e.target.checked)} />
          发送给全部已加入成员（最多 1000 人）
        </label>
        {!allRecipients && <>
          <div className="admin-pro-field" style={{ marginBottom: 0 }}>
            <label htmlFor="admin-notice-recipient-query">搜索收件成员</label>
            <input id="admin-notice-recipient-query" value={recipientQuery} onChange={e => setRecipientQuery(e.target.value)} placeholder="搜索昵称、用户名…" />
          </div>
          {/* wo55-024 全选 / 清空已选（全选受 100 人上限约束）。 */}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="mini ghost" onClick={selectAllRecipients}>全选</button>
            <button type="button" className="mini ghost" onClick={() => setSelectedRecipients([])}>清空已选</button>
            {/* wo55-334 只选管理员 / 只选超管快捷选：把对应角色的已加入成员加入
                已选收件人（不清空已有选择，仍受 100 人上限约束）；角色信息仅超管
                可见，取不到时按钮禁用并写清原因。 */}
            <button type="button" className="mini ghost" data-wo="wo55-334" disabled={!rolesAvailable}
              title={rolesAvailable ? '把已加入成员里的内容管理员（role=admin）加入已选收件人' : '角色信息仅超级管理员可见，当前账号无法按角色选人'}
              onClick={() => selectRecipientsByRole('admin')}>只选管理员{rolesAvailable ? `（${adminRecipientCount}）` : ''}</button>
            <button type="button" className="mini ghost" data-wo="wo55-334" disabled={!rolesAvailable}
              title={rolesAvailable ? '把已加入成员里的超级管理员（role=super_admin）加入已选收件人' : '角色信息仅超级管理员可见，当前账号无法按角色选人'}
              onClick={() => selectRecipientsByRole('super_admin')}>只选超管{rolesAvailable ? `（${superAdminRecipientCount}）` : ''}</button>
            {!rolesAvailable && <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12 }}>角色信息仅超级管理员可见，当前账号无法按角色选人。</span>}
            <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12 }}>已选 {selectedRecipients.length}/100 人</span>
          </div>
          {/* wo55-025 已选收件人 chips：点 × 逐个移除，不用重进列表取消。 */}
          {selectedRecipients.length > 0 && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {selectedRecipients.map(id => {
              const person = people.find(p => p.id === id);
              const name = person?.display_name || person?.real_name || person?.username || id.slice(0, 8);
              return <span key={id} className="admin-pro-chip is-active" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                {name}
                <button type="button" aria-label={'移除收件人 ' + name} onClick={() => setSelectedRecipients(current => current.filter(value => value !== id))} style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, lineHeight: 1, fontSize: 13 }}>×</button>
              </span>;
            })}
          </div>}
          <div className="admin-pro-list" style={{ maxHeight: 150, overflowY: 'auto' }}>
            {filteredPeople.map(person => <label key={person.id} className="admin-pro-list-row" style={{ cursor: 'pointer' }}>
              <input type="checkbox" checked={selectedRecipients.includes(person.id)} onChange={() => toggleRecipient(person.id)} />
              <strong>{person.display_name || person.real_name || person.username || '未命名成员'}</strong>
              <span style={{ fontSize: 11, color: 'rgba(0,0,0,0.65)', flexShrink: 0 }}>@{person.username || person.id.slice(0, 8)}</span>
            </label>)}
            {!filteredPeople.length && <p className="admin-pro-empty">没有匹配成员。</p>}
          </div>
        </>}
        <div className="admin-pro-field" style={{ marginBottom: 0 }}>
          {/* wo55-022 标题实时字数 x/120。 */}
          <label htmlFor="admin-notice-title">通知标题 · 最多 120 字 <span style={{ color: 'rgba(0,0,0,0.65)', fontWeight: 400 }}>{noticeTitle.length}/120</span></label>
          <input id="admin-notice-title" value={noticeTitle} onChange={e => setNoticeTitle(e.target.value)} maxLength={120} placeholder="通知标题（最多 120 字）" />
        </div>
        <div className="admin-pro-field" style={{ marginBottom: 0 }}>
          {/* wo55-022 正文实时字数 x/2000。 */}
          <label htmlFor="admin-notice-body">通知正文 · 最多 2000 字 <span style={{ color: 'rgba(0,0,0,0.65)', fontWeight: 400 }}>{noticeBody.length}/2000</span></label>
          <textarea id="admin-notice-body" value={noticeBody} onChange={e => setNoticeBody(e.target.value)} maxLength={2000} rows={4} placeholder="通知正文（最多 2000 字）" style={{ width: '100%', resize: 'vertical' }} />
        </div>
        <div className="admin-pro-field" style={{ marginBottom: 0 }}>
          <label htmlFor="admin-notice-link">站内跳转路径</label>
          <input id="admin-notice-link" value={noticeLink} onChange={e => setNoticeLink(e.target.value)} maxLength={300} placeholder="站内跳转路径，例如 /me/notifications" />
          {/* wo55-023 跳转路径常用预设 chips：点选填入输入框，仍可手动改。 */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
            {linkPresets.map(preset => <button key={preset} type="button"
              className={['admin-pro-chip', noticeLink === preset ? 'is-active' : ''].join(' ')}
              aria-pressed={noticeLink === preset} onClick={() => setNoticeLink(preset)}>{preset}</button>)}
          </div>
        </div>
        <div className="admin-pro-actions-row" style={{ marginBottom: 0 }}>
          <button className="pri" style={{ width: 'auto', padding: '10px 22px', opacity: sending ? .6 : 1 }} disabled={sending} onClick={() => void sendNotification()}>{sending ? '发送中…' : '确认发送站内通知'}</button>
        </div>
      </div>}
    </div>

    {/* wo55-164 发送失败重试入口：上次发送失败时留下面板，点「重试发送」按原
        内容与原收件人重发一次（同一 RPC）；成功后面板消失并刷新列表。 */}
    {failedSend && (
      <div className="admin-pro-panel" style={{ borderColor: 'rgba(190,18,60,.4)' }}>
        <div style={{ fontSize: 13, fontWeight: 700 }}>上次发送失败，可重试发送</div>
        <p className="admin-pro-panel-sub" style={{ margin: '6px 0' }}>
          {new Date(failedSend.at).toLocaleString()} 发送失败：标题「{failedSend.title}」，收件人{failedSend.allRecipients ? '全部已加入成员' : `${failedSend.recipientIds.length} 位指定成员`}。点「重试发送」按原内容与原收件人重发一次。
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="mini" disabled={sending} onClick={() => void retryFailedSend()}>{sending ? '重试发送中…' : '重试发送'}</button>
          <button type="button" className="mini ghost" onClick={() => setFailedSend(null)}>不再重试</button>
        </div>
      </div>
    )}

    <div className="admin-pro-stat-grid">
      <AdminStatCard label="最近记录" value={counts.all} unit="条" hint="最近最多 200 条" onClick={() => setFilter('all')} />
      <AdminStatCard label="未读" value={counts.unread} unit="条" hint="点卡只看未读" onClick={() => setFilter('unread')} />
      <AdminStatCard label="已读" value={counts.read} unit="条" hint="点卡只看已读" onClick={() => setFilter('read')} />
      {/* wo55-026 今日新增卡：点卡按今天筛选（与 wo55-014 联动）；点卡时关掉 wo55-165 自定义日期范围，避免两者叠加。 */}
      <AdminStatCard label="今日新增" value={todayCount} unit="条" hint="点卡只看今天" onClick={() => { setDateFilter('today'); setCustomRangeOpen(false); setCustomFrom(''); setCustomTo(''); setPage(1); }} />
    </div>

    {/* wo55-202 通知类型分布统计卡：当前筛选结果里各类型的条数与占比；点某一行
        按该类型筛选（复用 wo55-013 的 typeFilter，未分类行对应 '__unknown__'）。 */}
    <div className="admin-pro-panel" data-wo="wo55-202">
      <div style={{ fontSize: 13, fontWeight: 700 }}>类型分布（当前筛选）</div>
      {typeDistribution.total === 0 ? (
        <p className="admin-pro-panel-sub" style={{ margin: '6px 0 0' }}>当前筛选下暂无通知。</p>
      ) : (
        <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
          {typeDistribution.rows.map(item => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTypeFilter(item.key)}
              title={`点按只看「${item.label}」类型的通知`}
              style={{ display: 'flex', gap: 8, alignItems: 'center', width: '100%', padding: 0, border: 'none', background: 'none', cursor: 'pointer', textAlign: 'left', fontSize: 12.5, color: 'rgba(0,0,0,0.88)' }}
            >
              <span style={{ width: 76, flexShrink: 0 }}>{item.label}</span>
              <span style={{ flex: 1, height: 8, borderRadius: 4, background: 'rgba(0,0,0,.06)', overflow: 'hidden' }}>
                <span style={{ display: 'block', height: '100%', width: `${(item.count / typeDistribution.total) * 100}%`, background: 'rgba(22,119,255,.55)', borderRadius: 4 }} />
              </span>
              <span style={{ width: 92, flexShrink: 0, textAlign: 'right', color: '#7a6a55' }}>{item.count} 条 · {((item.count / typeDistribution.total) * 100).toFixed(1)}%</span>
            </button>
          ))}
        </div>
      )}
      <p className="admin-pro-panel-sub" style={{ margin: '8px 0 0' }}>共 {typeDistribution.total} 条（当前筛选结果）；点某一行按该类型筛选。</p>
    </div>

    <div className="admin-pro-panel">
      <div className="admin-pro-panel-head">
        <div>
          <h2 className="admin-pro-panel-title" style={{ fontSize: 16 }}>站内通知中心</h2>
          <p className="admin-pro-panel-sub">查看现有通知的创建与已读状态。此处的“已创建”不代表手机推送或邮件一定送达。</p>
        </div>
        <button type="button" className="mini ghost" disabled={loading} onClick={() => void load()}>{loading ? '刷新中…' : '刷新'}</button>
      </div>
      {/* wo55-229 未读通知按类型分组 chips：在未读筛选区上方，按通知 type 分组
          统计未读条数，只显示有未读的类型；点一个类型只看该类型的未读通知，
          再点同一类型恢复全部；与 wo55-013 类型筛选、wo55-132 只看未读开关叠加，
          与 wo55-201 未读导出共用 shown 的筛选口径。无未读时不显示这一行。 */}
      {unreadTypeCounts.total > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10, alignItems: 'center' }} role="group" aria-label="按类型看未读通知" data-wo="wo55-229">
          <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12 }}>未读按类型：</span>
          <button type="button" className={['admin-pro-chip', unreadTypeFilter === 'all' ? 'is-active' : ''].join(' ')}
            aria-pressed={unreadTypeFilter === 'all'} onClick={() => setUnreadTypeFilter('all')}>全部未读 {unreadTypeCounts.total}</button>
          {Object.entries(typeLabels).map(([key, label]) => unreadTypeCounts.byType[key] > 0 && <button key={key} type="button"
            className={['admin-pro-chip', unreadTypeFilter === key ? 'is-active' : ''].join(' ')}
            aria-pressed={unreadTypeFilter === key}
            onClick={() => setUnreadTypeFilter(current => current === key ? 'all' : key)}>{label} {unreadTypeCounts.byType[key]}</button>)}
          {unreadTypeCounts.unknown > 0 && <button type="button"
            className={['admin-pro-chip', unreadTypeFilter === '__unknown__' ? 'is-active' : ''].join(' ')}
            aria-pressed={unreadTypeFilter === '__unknown__'}
            onClick={() => setUnreadTypeFilter(current => current === '__unknown__' ? 'all' : '__unknown__')}>未分类 {unreadTypeCounts.unknown}</button>}
        </div>
      )}
      <div className="admin-pro-table-toolbar" style={{ marginBottom: 0 }}>
        <label className="admin-pro-table-search">
          <span aria-hidden="true">搜</span>
          <input value={query} onChange={e => setQuery(e.target.value)}
            placeholder="搜索通知标题、内容、成员或账号 ID"
            aria-label="搜索通知记录" />
        </label>
        {/* wo55-166 正文搜索：只按通知正文关键词过滤（前端过滤已有列表），与上方通用搜索分开。 */}
        <label className="admin-pro-table-search">
          <span aria-hidden="true">文</span>
          <input value={bodyQuery} onChange={e => setBodyQuery(e.target.value)}
            placeholder="正文搜索：只按通知正文关键词过滤"
            aria-label="正文搜索" />
        </label>
        {bodyQuery.trim() && <button type="button" className="mini ghost" onClick={() => setBodyQuery('')}>清除正文搜索</button>}
        {/* wo55-294 标题搜索：只按通知标题关键词过滤（前端过滤已有列表），与上方通用搜索、正文搜索分开。 */}
        <label className="admin-pro-table-search">
          <span aria-hidden="true">标</span>
          <input value={titleQuery} onChange={e => setTitleQuery(e.target.value)}
            placeholder="标题搜索：只按通知标题关键词过滤"
            aria-label="标题搜索" />
        </label>
        {titleQuery.trim() && <button type="button" className="mini ghost" onClick={() => setTitleQuery('')}>清除标题搜索</button>}
        {([
          ['all', '全部', counts.all],
          ['unread', '未读', counts.unread],
          ['read', '已读', counts.read],
        ] as const).map(([v, label, count]) => <button key={v} type="button"
          className={['admin-pro-chip', filter === v ? 'is-active' : ''].join(' ')}
          aria-pressed={filter === v} onClick={() => setFilter(v)}>{label} {count}</button>)}
        {/* wo55-114：仅管理员发送（群发通知 + 管理员私信，见上方字段核对注释）。 */}
        <button type="button"
          className={['admin-pro-chip', adminOnly ? 'is-active' : ''].join(' ')}
          aria-pressed={adminOnly} onClick={() => setAdminOnly(value => !value)}>仅管理员发送 {counts.adminSent}</button>
        {/* wo55-132 只看未读开关 + 未读计数徽标：开关打开时只显示未读（与上方「未读」
            筛选药丸同一过滤），徽标显示当前未读条数（前端计算）；打开开关时自动把
            筛选药丸切回「全部」，避免两者叠加筛出空列表。 */}
        <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 12.5, color: 'rgba(0,0,0,0.88)', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={e => {
              const next = e.target.checked;
              setUnreadOnly(next);
              if (next) setFilter('all');
            }}
            aria-label="只看未读"
          />
          只看未读
          <span className="admin-pro-status-pill is-warning">{counts.unread} 条未读</span>
        </label>
        {/* wo55-179 只看有链接的通知开关 + 符合条数：只显示 link 字段非空的通知。 */}
        <label data-wo="wo55-179" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 12.5, color: 'rgba(0,0,0,0.88)', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={onlyWithLink}
            onChange={e => setOnlyWithLink(e.target.checked)}
            aria-label="只看有链接的通知"
          />
          只看有链接的通知
          <span className="admin-pro-status-pill is-warning">{linkedCount} 条有链接</span>
        </label>
        {/* wo55-275 只看置顶开关 + 已置顶条数：打开后只列已置顶通知（wo55-230 本机置顶口径）；置顶只在最近 200 条已加载行里统计。 */}
        <label data-wo="wo55-275" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 12.5, color: 'rgba(0,0,0,0.88)', cursor: 'pointer' }} title="只列最近 200 条里已置顶的通知">
          <input
            type="checkbox"
            checked={pinnedOnly}
            onChange={e => setPinnedOnly(e.target.checked)}
            aria-label="只看置顶"
          />
          只看置顶
          <span className="admin-pro-status-pill is-warning">{pinnedCount} 条已置顶</span>
        </label>
        {/* wo55-320 只看已归档开关 + 已归档条数：打开后只列本次查看已归档的通知
            （归档口径不变：仅本次查看隐藏、不删数据、不改已读状态）；与现有全部
            筛选叠加；无已归档通知时禁用并写清原因（先点某条通知旁的「归档」）。 */}
        <label data-wo="wo55-320" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 12.5, color: 'rgba(0,0,0,0.88)', cursor: archivedCount === 0 ? 'not-allowed' : 'pointer', opacity: archivedCount === 0 ? .55 : 1 }} title={archivedCount === 0 ? '暂无已归档通知：先点某条通知旁的「归档」' : '只显示本次查看已归档的通知'}>
          <input
            type="checkbox"
            checked={onlyArchived}
            disabled={archivedCount === 0}
            onChange={e => setOnlyArchived(e.target.checked)}
            aria-label="只看已归档"
          />
          只看已归档
          <span className="admin-pro-status-pill is-warning">{archivedCount} 条已归档</span>
        </label>
      </div>
      {/* wo55-013 按通知类型筛选 chips：从现有 typeLabels 派生，全部 + 各类型 + 数量。 */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }} role="group" aria-label="按通知类型筛选">
        <button type="button" className={['admin-pro-chip', typeFilter === 'all' ? 'is-active' : ''].join(' ')}
          aria-pressed={typeFilter === 'all'} onClick={() => setTypeFilter('all')}>全部类型 {counts.all}</button>
        {Object.entries(typeLabels).map(([key, label]) => <button key={key} type="button"
          className={['admin-pro-chip', typeFilter === key ? 'is-active' : ''].join(' ')}
          aria-pressed={typeFilter === key} onClick={() => setTypeFilter(key)}>{label} {typeCounts.byType[key] || 0}</button>)}
        {typeCounts.unknown > 0 && <button type="button"
          className={['admin-pro-chip', typeFilter === '__unknown__' ? 'is-active' : ''].join(' ')}
          aria-pressed={typeFilter === '__unknown__'} onClick={() => setTypeFilter('__unknown__')}>未分类 {typeCounts.unknown}</button>}
      </div>
      {/* wo55-014 按日期范围筛选 chips：全部 / 今天 / 昨天 / 近 7 天。点 chips 时关掉 wo55-165 自定义日期范围，避免两者叠加筛空。 */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }} role="group" aria-label="按日期范围筛选">
        {([
          ['all', '全部日期'],
          ['today', '今天'],
          ['yesterday', '昨天'],
          ['last7', '近 7 天'],
        ] as const).map(([v, label]) => <button key={v} type="button"
          className={['admin-pro-chip', dateFilter === v ? 'is-active' : ''].join(' ')}
          aria-pressed={dateFilter === v} onClick={() => { setDateFilter(v); setCustomRangeOpen(false); setCustomFrom(''); setCustomTo(''); }}>{label}</button>)}
        {/* wo55-015 排序切换：最新在前 / 最早在前。 */}
        <button type="button" className="admin-pro-chip is-active" aria-pressed={sortOrder === 'desc'}
          onClick={() => setSortOrder(value => value === 'desc' ? 'asc' : 'desc')}
          title="点击切换排序">{sortOrder === 'desc' ? '最新在前 ↓' : '最早在前 ↑'}</button>
      </div>
      {/* wo55-165 自定义日期范围筛选：起止日期用站内 AdminDateTimePicker（北京时间），筛选通知创建时间落在区间内的记录；打开时默认当天 00:00 至现在，快捷 chips 回到「全部日期」。 */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }} role="group" aria-label="自定义日期范围筛选">
        <button type="button" className={['admin-pro-chip', customRangeOpen ? 'is-active' : ''].join(' ')}
          aria-pressed={customRangeOpen}
          onClick={() => {
            if (!customRangeOpen) {
              setDateFilter('all');
              const start = new Date(); start.setHours(0, 0, 0, 0);
              setCustomFrom(start.toISOString());
              setCustomTo(new Date().toISOString());
            }
            setCustomRangeOpen(value => !value);
          }}>自定义日期范围</button>
        {customRangeOpen && <span style={{ fontSize: 12, color: 'rgba(0,0,0,0.65)' }}>创建时间在区间内：{customFrom ? formatShanghai(customFrom) : '未设起点'} 至 {customTo ? formatShanghai(customTo) : '未设终点'}</span>}
      </div>
      {customRangeOpen && (
        <div data-wo="wo55-169" style={{ display: 'grid', gap: 10, marginTop: 8 }}>
          <div>
            <div style={{ fontSize: 12.5, marginBottom: 6 }}>起始日期</div>
            <AdminDateTimePicker value={customFrom || new Date().toISOString()} onChange={setCustomFrom} hint="range" />
          </div>
          <div>
            <div style={{ fontSize: 12.5, marginBottom: 6 }}>结束日期</div>
            <AdminDateTimePicker value={customTo || new Date().toISOString()} onChange={setCustomTo} hint="range" />
          </div>
          <div>
            <button type="button" className="mini ghost" onClick={() => { setCustomRangeOpen(false); setCustomFrom(''); setCustomTo(''); }}>清除自定义日期范围</button>
          </div>
        </div>
      )}
      {/* wo55-147 按收件人筛选：站内 OptionSheet，选项为已加入成员与当前通知里出现过的收件人，显示姓名；按钮文案显示当前所选人名，另有清除按钮恢复全部。 */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }} role="group" aria-label="按收件人筛选">
        <OptionSheet
          value={recipientFilter}
          title="按收件人筛选"
          buttonText={recipientFilter === 'all' ? '按收件人筛选' : `收件人：${recipientDisplayName(recipientFilter, profiles, people)}`}
          buttonClassName="admin-pro-chip"
          options={[{ value: 'all', label: '全部收件人' }, ...recipientOptions.map(person => ({ value: person.id, label: person.name }))]}
          onChange={value => setRecipientFilter(value)}
        />
        {recipientFilter !== 'all' && <button type="button" className="mini ghost" onClick={() => setRecipientFilter('all')}>清除收件人筛选</button>}
      </div>
      {/* wo55-255 按发送人筛选 chips：选项从已加载通知的发送方去重（附条数），
          只筛当前已加载行；通知表无发送人字段，发送方按类型口径区分（见上方注释）。 */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }} role="group" aria-label="按发送人筛选" data-wo="wo55-255">
        <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12 }}>发送人：</span>
        <button type="button" className={['admin-pro-chip', senderFilter === 'all' ? 'is-active' : ''].join(' ')}
          aria-pressed={senderFilter === 'all'} onClick={() => setSenderFilter('all')}>全部发送人 {rows.length}</button>
        {senderOptions.map(option => <button key={option.key} type="button"
          className={['admin-pro-chip', senderFilter === option.key ? 'is-active' : ''].join(' ')}
          aria-pressed={senderFilter === option.key}
          onClick={() => setSenderFilter(current => current === option.key ? 'all' : option.key)}>{option.label} {option.count}</button>)}
        {senderFilter !== 'all' && <button type="button" className="mini ghost" onClick={() => setSenderFilter('all')}>清除发送人筛选</button>}
      </div>
      {/* wo55-016 每页条数选择（按钮 chips，不用原生 select）+ wo55-017 导出 + wo55-019 展开全部 + wo55-020 批量归档已读。 */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
        <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12 }}>每页</span>
        {([
          [20, '20'],
          [50, '50'],
          ['all', '全部'],
        ] as const).map(([v, label]) => <button key={String(v)} type="button"
          className={['admin-pro-chip', pageSize === v ? 'is-active' : ''].join(' ')}
          aria-pressed={pageSize === v} onClick={() => setPageSize(v)}>{label}</button>)}
        <button type="button" className="mini ghost" data-wo="wo55-180" onClick={exportCsv} disabled={!shown.length}>导出 CSV（{shown.length} 条）</button>
        {/* wo55-201 未读通知一键导出 CSV：只导当前筛选结果里的未读通知，列与上方导出相同；无未读时禁用。 */}
        <button type="button" className="mini ghost" data-wo="wo55-201" onClick={exportUnreadCsv} disabled={unreadShownCount === 0}>导出未读 CSV（{unreadShownCount} 条）</button>
        <button type="button" className="mini ghost" onClick={toggleExpandAll} disabled={!pagedBodyIds.length}>{allBodyExpanded ? '收起全部' : '展开全部正文'}</button>
        {/* wo55-293 一键清除全部筛选：清空类型/日期/收件人/未读等全部筛选条件并恢复默认排序（最新在前）；无筛选生效时禁用。 */}
        <button type="button" className="mini ghost" data-wo="wo55-293" onClick={clearAllFilters} disabled={!hasActiveFilters}>清除全部筛选</button>
        <button type="button" className="mini ghost" onClick={archiveAllRead} disabled={!shown.some(n => n.is_read)}>批量归档已读</button>
        {/* wo55-131 一键全部标记已读：对当前筛选结果里的未读通知逐条标记，完成后报成功/失败数。 */}
        <button type="button" className="mini ghost" onClick={() => void markAllRead()} disabled={markAllReadBusy || !shown.some(n => !n.is_read)}>
          {markAllReadBusy ? '标记中…' : `全部标记已读${shown.some(n => !n.is_read) ? `（${shown.filter(n => !n.is_read).length} 条未读）` : ''}`}
        </button>
      </div>
      <p className="admin-pro-panel-note">最近最多 200 条记录；发送操作只新增站内通知，不修改或删除历史通知。</p>
    </div>

    {/* wo55-149 收件人通知量 Top 榜：取当前筛选结果前 5 名，点人名即按该人筛选（复用 wo55-147 的筛选状态）；无数据时不显示该行。 */}
    {topRecipients.length > 0 && (
      <div className="admin-pro-panel">
        <div style={{ fontSize: 13, fontWeight: 700 }}>通知最多的收件人</div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
          {topRecipients.map(item => (
            <button key={item.id} type="button"
              className={['admin-pro-chip', recipientFilter === item.id ? 'is-active' : ''].join(' ')}
              aria-pressed={recipientFilter === item.id}
              onClick={() => setRecipientFilter(item.id)}
              title={`只看 ${item.name} 的通知`}>
              {item.name} {item.count} 条
            </button>
          ))}
        </div>
      </div>
    )}

    {loading && <p className="admin-pro-empty">正在读取通知记录…</p>}
    {!loading && loaded && shown.length === 0 && <p className="admin-pro-empty">{onlyArchived ? (archivedCount === 0 ? '暂无已归档通知：先点某条通知旁的「归档」，再打开「只看已归档」开关。' : '当前筛选下没有已归档通知，试试放宽其他筛选。') : pinnedOnly ? (pinnedCount === 0 ? '暂无置顶通知：先点某条通知旁的「置顶」，再打开「只看置顶」开关。' : '当前筛选下没有置顶通知，试试放宽其他筛选。') : rows.length ? '没有符合条件的通知。' : '没有可读取的通知记录，或当前账号没有读取权限。'}</p>}
    {archivedIds.length > 0 && <p className="admin-pro-panel-note" data-wo="wo55-320">已归档 {archivedIds.length} 条（仅本次查看隐藏，不删数据、不改已读状态） <button type="button" className="mini ghost" style={{ marginLeft: 6 }} onClick={() => { setArchivedIds([]); setOnlyArchived(false); }}>恢复全部</button></p>}
    {grouped.map(g => (
      <div key={g.label}>
        <div style={{ color: 'rgba(0,0,0,0.65)', fontSize: 11, fontWeight: 700, margin: '14px 0 8px' }}>{g.label} · {g.items.length} 条{g.items.some(n => !n.is_read) ? ` · 未读 ${g.items.filter(n => !n.is_read).length}` : ''}</div>
        <div style={{ display: 'grid', gap: 10 }}>
          {g.items.map(n => {
        const p = profiles[n.profile_id];
        return <article key={String(n.id)} className="admin-pro-panel" style={{ marginBottom: 0, opacity: n.is_read ? .82 : 1 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 750, fontSize: 14, overflowWrap: 'anywhere' }}>{n.title || '（无标题）'}</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 7 }}>
                <span className="admin-pro-status-pill is-waiting">{typeLabels[n.type || ''] || n.type || '未分类'}</span>
                <span className={['admin-pro-status-pill', n.is_read ? 'is-healthy' : 'is-warning'].join(' ')}>{n.is_read ? '已读' : '未读'}</span>
                {/* wo55-230 置顶的行带「已置顶」标记。 */}
                {pinnedIds.includes(String(n.id)) && <span className="admin-pro-status-pill is-healthy" data-wo="wo55-230">已置顶</span>}
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, flexShrink: 0 }}>
              <time style={{ color: 'rgba(0,0,0,0.65)', fontSize: 10, whiteSpace: 'nowrap' }}>{n.created_at ? new Date(n.created_at).toLocaleString() : '时间未知'}</time>
              <button type="button" className="mini ghost" onClick={() => setArchivedIds(prev => [...prev, String(n.id)])}>归档</button>
              {/* wo55-230 置顶 / 取消置顶（本机，不改数据库、不改已读状态）。 */}
              <button type="button" className="mini ghost" data-wo="wo55-230" aria-pressed={pinnedIds.includes(String(n.id))} onClick={() => togglePin(String(n.id))}>{pinnedIds.includes(String(n.id)) ? '取消置顶' : '置顶'}</button>
            </div>
          </div>
          {/* wo55-018 复制标题 + 正文；wo55-021 有 link 时新页签打开站内路径。 */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
            <button type="button" className="mini ghost" onClick={() => void copyNotice(n)}>复制</button>
            {n.link && <button type="button" className="mini ghost" onClick={() => window.open(n.link as string, '_blank', 'noopener,noreferrer')}>打开链接</button>}
            {/* wo55-305 复制通知链接：有 link 时点按复制该链接并提示；无链接的行不显示本按钮。 */}
            {(n.link || '').trim() && <button type="button" className="mini ghost" data-wo="wo55-305" onClick={() => void copyNoticeLink(n)}>复制通知链接</button>}
          </div>
          {n.body && <details style={{ marginTop: 10, borderTop: '1px solid rgba(0,0,0,.08)', paddingTop: 9 }}
            open={bodyExpanded[String(n.id)] ?? false}
            onToggle={e => setBodyExpanded(prev => ({ ...prev, [String(n.id)]: e.currentTarget.open }))}>
            <summary style={{ cursor: 'pointer', color: '#ec4899', fontSize: 12 }}>展开通知内容</summary>
            <p className="admin-pro-cell-text" style={{ marginTop: 6 }}>{n.body}</p>
          </details>}
          <details style={{ marginTop: 8 }}>
            <summary style={{ cursor: 'pointer', color: 'rgba(0,0,0,0.65)', fontSize: 11 }}>查看接收对象</summary>
            <div className="admin-pro-detail-list" style={{ marginTop: 6 }}>
              <div className="admin-pro-detail-row"><span>成员</span><span>{p?.display_name || p?.real_name || p?.username || '未找到对应资料'}</span></div>
              <div className="admin-pro-detail-row"><span>用户名</span><span>{p?.username || '未设置'}</span></div>
              <div className="admin-pro-detail-row"><span>接收者 ID</span><span>{n.profile_id || '未知'}</span></div>
              <div className="admin-pro-detail-row"><span>通知 ID</span><span>{String(n.id)}</span></div>
              {n.link && <div className="admin-pro-detail-row"><span>站内跳转</span><span>{n.link}</span></div>}
            </div>
          </details>
        </article>;
          })}
        </div>
      </div>
    ))}
    {/* wo55-016 分页：上一页 / 下一页 + 页码「第 X 页 / 共 Y 页」。 */}
    {loaded && shown.length > 0 && <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', marginTop: 16 }}>
      <button type="button" className="mini ghost" disabled={currentPage <= 1} onClick={() => setPage(value => Math.max(1, value - 1))}>上一页</button>
      <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12 }}>第 {currentPage} 页 / 共 {totalPages} 页（共 {shown.length} 条）</span>
      <button type="button" className="mini ghost" disabled={currentPage >= totalPages} onClick={() => setPage(value => Math.min(totalPages, value + 1))}>下一页</button>
    </div>}
  </section>;
}
