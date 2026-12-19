import { adminErrorMessage } from '../lib/errorMessage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { mut, timeAgo } from '../pages/admin/shared';
import { confirmDialog, promptDialog } from '../lib/dialog';
import OptionSheet from './OptionSheet';
import AdminProTable from './admin-pro/AdminProTable';
import AdminStatCard from './admin-pro/AdminStatCard';

type ApprovalRequest = {
  id: string;
  action_type: 'delete_member_account' | 'set_role';
  target_user_id: string;
  target_name: string;
  requester_id: string;
  requester_name: string;
  requested_role: string | null;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  created_at: string;
  expires_at: string;
  decided_at: string | null;
  decided_by_name: string;
  decision_note: string | null;
};

const actionLabel = (item: ApprovalRequest) => item.action_type === 'delete_member_account'
  ? '永久删除成员账号'
  : '调整成员角色为' + (item.requested_role === 'admin' ? '内容管理员' : '普通成员');

const statusLabel: Record<ApprovalRequest['status'], string> = {
  pending: '待审批',
  approved: '已批准',
  rejected: '已拒绝',
  expired: '已过期',
};

const STATUS_PILL: Record<ApprovalRequest['status'], string> = {
  pending: 'is-warning',
  approved: 'is-healthy',
  rejected: 'is-waiting',
  expired: 'is-waiting',
};

// Pro 重做：四态计数改共享 AdminStatCard（点卡切换），审批列表改共享
// AdminProTable（NocoBase 约 25k stars 的审批版式：待办按到期升序、
// 已办按提交降序、行内批准/拒绝 + 原因必填；react-admin List 的搜索 +
// 分页照此排）。飞书式审批只借状态机与待办列表结构：待办（待审）与已办
// （通过 / 驳回 / 已过期）分区。当前后端只有 pending / approved /
// rejected / expired 四态，没有单独的「退回」态：需退回重改的申请用驳回
// 并写明原因，申请人按原因改后重新发起。决定流程与 72 小时有效期不变。
export default function AdminApprovalCenter({ setMsg, me }: { setMsg: (message: string) => void; me: string }) {
  const [rows, setRows] = useState<ApprovalRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<'pending' | 'approved' | 'rejected' | 'expired' | 'all'>('pending');
  // wo55-185：按申请人筛选（站内 OptionSheet；'' = 全部申请人），与
  // 上面 filter 状态筛选叠加生效。
  const [applicantFilter, setApplicantFilter] = useState('');
  // wo55-198：审批按目标类型筛选（'all' = 全部类型），与申请人筛选、
  // 状态筛选叠加生效；只有 delete_member_account / set_role 两类。
  const [actionTypeFilter, setActionTypeFilter] = useState<'all' | ApprovalRequest['action_type']>('all');
  // wo55-249：审批按处理人筛选（'' = 全部处理人，'__undecided__' = 只看
  // 无处理人的记录），与申请人/状态/目标类型筛选叠加生效；处理人名取
  // decided_by_name（已处理项才有值），选项从已加载记录去重。
  const [handlerFilter, setHandlerFilter] = useState('');
  // wo55-304：审批按「是否我处理」筛选：'all' = 全部，'mine' = 我处理的，
  // 'others' = 他人处理的；与申请人/状态/目标类型/处理人（wo55-249）/
  // 剩余期限分档/只看待我审批筛选叠加生效。未处理的记录（无 decided_by_name）
  // 两边都不进。
  const [handlerSelfFilter, setHandlerSelfFilter] = useState<'all' | 'mine' | 'others'>('all');
  // wo55-304：当前登录人的显示名（供「我处理的」判定用）：决定记录里只有
  // decided_by_name、没有 decided_by id，故用名字比对；名字取自本人 profiles
  // 行（display_name 优先、没有用 username，与 RPC 的 decided_by_name
  // 口径一致），取不到时用本人发起过的申请上的 requester_name 兜底。
  const [myName, setMyName] = useState('');
  // wo55-250：待我审批批量驳回的统一理由框；逐条驳回时当作 p_note 传给
  // 已有的 admin_decide_sensitive_action；可留空（留空时批量驳回会站内
  // 二次确认），批量通过不读这个值。
  const [batchRejectReason, setBatchRejectReason] = useState('');
  const [batchRejectBusy, setBatchRejectBusy] = useState(false);
  // wo55-266：待我审批批量通过的进行中标志（与 wo55-250 批量驳回的
  // batchRejectBusy 对应）；通过不读统一理由框，不需要理由 state。
  const [batchApproveBusy, setBatchApproveBusy] = useState(false);
  // wo55-197：审批按提交时间排序切换：'default' 走原规则（待办按到期升
  // 序、已办按提交降序），'newest' / 'oldest' 按提交时间排；待我审批置
  // 顶（wo55-168）不受排序切换影响。
  const [approvalSort, setApprovalSort] = useState<'default' | 'newest' | 'oldest'>('default');
  // wo55-278：审批待办按剩余期限分档筛选：'all' = 全部待办，'soon' = 24
  // 小时内到期，'later' = 24 小时以上，'overdue' = 已过有效期仍待审批；
  // 只对待审批项分档（已处理/已过期项不进分档）；点分档时自动把状态切
  // 到「待审批」，避免与其他状态叠加筛空。
  const [deadlineBucket, setDeadlineBucket] = useState<'all' | 'soon' | 'later' | 'overdue'>('all');
  // wo55-290 只看待我审批开关：只显示待审批且不是我发起的申请（wo55-168
  // 待我审批口径）；打开时自动把状态切到「待审批」，与 wo55-278 分档点选
  // 的自动切状态同理；只改展示/筛选，不改审批逻辑与权限。
  const [onlyMine, setOnlyMine] = useState(false);
  // wo55-291 审批待办按剩余期限排序切换：'asc' = 剩余最少在前（默认，与原
  // 待办按到期升序一致），'desc' = 剩余最多在前；只在提交时间排序为默认
  // 且状态为「待审批」时生效（wo55-197 的最新/最早在前优先）；点按切换时
  // 自动把状态切到「待审批」并把提交时间排序切回默认，方便直接看到效果。
  const [remainingSort, setRemainingSort] = useState<'asc' | 'desc'>('asc');
  const [error, setError] = useState('');
  // wo55-319 审批记录「同申请人历史」展开：存当前展开的那条记录 id（同一
  // 时间只展开一条，再点收起）；历史只用当前已加载的 rows 内存过滤
  // （按 requester_id 匹配，不额外发请求）；申请人名取不到时用 ID 前 8 位
  // （wo55-185 口径）；N 为除本条外的同申请人记录数，0 条时不显示按钮。
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  // wo55-333 提醒横幅点按后跳到的待办区（下方筛选 + 表格所在的 panel）。
  const todoSectionRef = useRef<HTMLElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: rpcError } = await supabase.rpc('admin_sensitive_action_requests');
    if (rpcError) {
      setError(adminErrorMessage(rpcError));
      setRows([]);
    } else {
      setRows(Array.isArray(data) ? data as ApprovalRequest[] : []);
    }
    // wo55-304：顺带取本人显示名（只读本人 profiles 行）；取不到不报错，
    // 判定改走 myDisplayName 里本人申请上的 requester_name 兜底。
    if (me) {
      const { data: prof } = await supabase.from('profiles').select('display_name,username').eq('id', me).maybeSingle();
      setMyName(prof?.display_name?.trim() || prof?.username?.trim() || '');
    }
    setLoading(false);
  }, [me]);

  useEffect(() => { void load(); }, [load]);

  const statusCounts = useMemo(() => {
    const counts: Record<ApprovalRequest['status'], number> = { pending: 0, approved: 0, rejected: 0, expired: 0 };
    rows.forEach(item => { counts[item.status]++; });
    return counts;
  }, [rows]);

  // wo55-167 审批通过率：只按已有审批列表前端统计，不新增 RPC；通过率 =
  // 已通过 / 已处理（已通过 + 已驳回），已过期不算已处理（从未被决定）。
  const approvalRate = useMemo(() => {
    const approved = statusCounts.approved;
    const decided = statusCounts.approved + statusCounts.rejected;
    return {
      approved,
      decided,
      pct: decided > 0 ? Math.round((approved / decided) * 1000) / 10 : null,
    };
  }, [statusCounts]);

  /** 审批处理耗时展示（wo55-235）：<1 小时显示 X 分钟，<48 小时显示 X 小时，
      否则 X 天；保留 1 位小数。 */
  function formatApprovalDuration(ms: number): string {
    if (ms < 3600 * 1000) return `${(ms / 60000).toFixed(1)} 分钟`;
    if (ms < 48 * 3600 * 1000) return `${(ms / 3600000).toFixed(1)} 小时`;
    return `${(ms / 86400000).toFixed(1)} 天`;
  }

  // wo55-235 审批耗时统计：只按前端已有审批列表统计，不新增 RPC；已处理 =
  // decided_at 非空（已通过 + 已驳回；已过期从未被决定，不算）；耗时 =
  // decided_at − created_at，负值（脏数据）不计入。
  const approvalDuration = useMemo(() => {
    const durations = rows
      .filter(item => item.decided_at)
      .map(item => new Date(item.decided_at as string).getTime() - new Date(item.created_at).getTime())
      .filter(ms => Number.isFinite(ms) && ms >= 0);
    if (durations.length === 0) return null;
    const avg = durations.reduce((a, b) => a + b, 0) / durations.length;
    return {
      count: durations.length,
      avgText: formatApprovalDuration(avg),
      maxText: formatApprovalDuration(Math.max(...durations)),
    };
  }, [rows]);

  // wo55-168 待我审批：待审批且不是我发起的申请，我能处理（申请人不能
  // 批自己的申请）；isActionableForMe 只改排序/展示，不改审批逻辑与权限。
  const isActionableForMe = useCallback(
    (item: ApprovalRequest) => item.status === 'pending' && item.requester_id !== me,
    [me],
  );

  // wo55-278：待审批项按剩余期限分档计数（剩余 = expires_at − 现在；
  // 已过有效期的待审批项单计「已过期」，不并入 24 小时内到期）。
  const deadlineCounts = useMemo(() => {
    const now = Date.now();
    const counts = { all: 0, soon: 0, later: 0, overdue: 0 };
    rows.forEach(item => {
      if (item.status !== 'pending') return;
      counts.all++;
      const remain = new Date(item.expires_at).getTime() - now;
      if (!Number.isFinite(remain) || remain < 0) counts.overdue++;
      else if (remain < 24 * 3600 * 1000) counts.soon++;
      else counts.later++;
    });
    return counts;
  }, [rows]);

  // wo55-290 待我审批计数：待审批且不是我发起的申请数（wo55-168 口径），
  // 从已加载记录派生。
  const onlyMineCount = useMemo(() => rows.filter(item => isActionableForMe(item)).length, [rows, isActionableForMe]);

  // wo55-304：当前登录人的显示名（myName 为主；myName 为空时用本人发起过
  // 的申请上的 requester_name 兜底，仍取不到为空串，见下）。
  const myDisplayName = useMemo(() => {
    if (myName.trim()) return myName.trim();
    const mine = rows.find(item => item.requester_id === me);
    return mine?.requester_name?.trim() || '';
  }, [myName, rows, me]);

  // wo55-304：「我处理的」判定：本人以登录 id（me）锚定（与 wo55-168 待我
  // 审批的本人判定一致：requester_id 与 me 比 id）；决定记录里没有
  // decided_by id，只有 decided_by_name，故处理人比对走显示名
  // （myDisplayName，与 RPC 的 decided_by_name 同口径 display_name/username）。
  // myDisplayName 为空时谁都算不上「我处理的」，不猜。
  const isHandledByMe = useCallback(
    (item: ApprovalRequest) => myDisplayName !== '' && item.decided_by_name !== '' && item.decided_by_name === myDisplayName,
    [myDisplayName],
  );

  // wo55-304：「是否我处理」三态计数（从已加载记录派生）；未处理记录
  // （无 decided_by_name）两边都不进；myDisplayName 为空时两边都是 0，
  // 不把未分类的已处理记录算进「他人处理」。
  const handlerSelfCounts = useMemo(() => {
    let mine = 0;
    let others = 0;
    rows.forEach(item => {
      if (!item.decided_by_name) return;
      if (myDisplayName !== '' && item.decided_by_name === myDisplayName) mine++;
      else if (myDisplayName !== '') others++;
    });
    return { all: rows.length, mine, others };
  }, [rows, myDisplayName]);

  // wo55-185：申请人选项从当前 rows 派生（按 requester_id 去重）；
  // 显示申请人名，取不到用 ID 前 8 位；括号里是该申请人的申请数。
  const applicantOptions = useMemo(() => {
    const byId = new Map<string, { name: string; count: number }>();
    rows.forEach(item => {
      const entry = byId.get(item.requester_id) ?? { name: item.requester_name?.trim() || item.requester_id.slice(0, 8), count: 0 };
      entry.count++;
      byId.set(item.requester_id, entry);
    });
    return [
      { value: '', label: `全部申请人（${rows.length} 项）` },
      ...[...byId.entries()].map(([id, entry]) => ({ value: id, label: `${entry.name}（${entry.count} 项）` })),
    ];
  }, [rows]);

  // wo55-198：目标类型计数从全部审批记录派生（与状态卡同口径）。
  const actionTypeCounts = useMemo(() => {
    const counts: Record<ApprovalRequest['action_type'], number> = { delete_member_account: 0, set_role: 0 };
    rows.forEach(item => { counts[item.action_type]++; });
    return counts;
  }, [rows]);

  // wo55-249：处理人选项从当前 rows 派生（按 decided_by_name 去重）；
  // 显示处理人名，括号里是该处理人已处理的申请数；无处理人的记录
  // （待审批与已过期）单列「未处理」一项。
  const handlerOptions = useMemo(() => {
    const byName = new Map<string, number>();
    let undecided = 0;
    rows.forEach(item => {
      if (item.decided_by_name) byName.set(item.decided_by_name, (byName.get(item.decided_by_name) ?? 0) + 1);
      else undecided++;
    });
    return {
      list: [
        { value: '', label: `全部处理人（${rows.length} 项）` },
        ...[...byName.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ value: name, label: `${name}（${count} 项）` })),
        ...(undecided > 0 ? [{ value: '__undecided__', label: `未处理（${undecided} 项）` }] : []),
      ],
      undecided,
    };
  }, [rows]);

  const visible = useMemo(() => {
    // wo55-185：申请人筛选与状态筛选叠加（先按申请人、再按状态）。
    const byApplicant = applicantFilter ? rows.filter(item => item.requester_id === applicantFilter) : [...rows];
    const byStatus = filter === 'all' ? byApplicant : byApplicant.filter(item => item.status === filter);
    // wo55-198：目标类型筛选与申请人/状态筛选叠加。
    const byType = actionTypeFilter === 'all' ? byStatus : byStatus.filter(item => item.action_type === actionTypeFilter);
    // wo55-249：处理人筛选与申请人/状态/目标类型筛选叠加；'__undecided__'
    // 只看无处理人的记录（待审批与已过期），处理人名取 decided_by_name。
    const list = handlerFilter === '' ? byType
      : handlerFilter === '__undecided__' ? byType.filter(item => !item.decided_by_name)
      : byType.filter(item => item.decided_by_name === handlerFilter);
    // wo55-278：剩余期限分档只对待审批项生效（已处理/已过期项不进分档；
    // 点分档时状态已自动切到「待审批」，见下方 chips 的 onClick）。
    const byDeadline = deadlineBucket === 'all' ? list : list.filter(item => {
      if (item.status !== 'pending') return false;
      const remain = new Date(item.expires_at).getTime() - Date.now();
      if (deadlineBucket === 'overdue') return !Number.isFinite(remain) || remain < 0;
      if (deadlineBucket === 'soon') return Number.isFinite(remain) && remain >= 0 && remain < 24 * 3600 * 1000;
      return Number.isFinite(remain) && remain >= 24 * 3600 * 1000;
    });
    // wo55-290 只看待我审批：只留待审批且不是我发起的申请（wo55-168
    // 口径）；与申请人/状态/目标类型/处理人/剩余期限分档筛选叠加。
    const byMine = onlyMine ? byDeadline.filter(item => isActionableForMe(item)) : byDeadline;
    // wo55-304：按「是否我处理」筛选（全部 / 我处理的 / 他人处理的）；
    // 未处理的记录不进「他人处理」；与上面全部筛选叠加；导出（wo55-196）
    // 走 visible，本筛选同样生效。
    const bySelf = handlerSelfFilter === 'all' ? byMine
      : handlerSelfFilter === 'mine' ? byMine.filter(item => isHandledByMe(item))
      : byMine.filter(item => myDisplayName !== '' && !!item.decided_by_name && item.decided_by_name !== myDisplayName);
    // wo55-168 待我审批的条目排在列表最前（任意筛选视图都置顶），再按原
    // 规则排：待办按到期升序、已办按提交降序。
    bySelf.sort((a, b) => {
      const rankA = isActionableForMe(a) ? 0 : 1;
      const rankB = isActionableForMe(b) ? 0 : 1;
      if (rankA !== rankB) return rankA - rankB;
      // wo55-197：非默认排序时按提交时间排；默认走原规则。
      if (approvalSort === 'newest') return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      if (approvalSort === 'oldest') return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      // wo55-291：待审批视图默认按剩余期限排，'asc' 剩余最少在前（原口径），
      // 'desc' 剩余最多在前；剩余期限 = expires_at − 现在，与 wo55-278
      // 分档同口径（已过有效期的待审批项剩余为负，排在最前）。
      if (filter === 'pending') {
        const diff = new Date(a.expires_at).getTime() - new Date(b.expires_at).getTime();
        return remainingSort === 'asc' ? diff : -diff;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
    return bySelf;
  }, [rows, filter, applicantFilter, actionTypeFilter, handlerFilter, handlerSelfFilter, approvalSort, isActionableForMe, isHandledByMe, myDisplayName, deadlineBucket, onlyMine, remainingSort]);

  const expiringSoon = (item: ApprovalRequest) =>
    item.status === 'pending' && new Date(item.expires_at).getTime() - Date.now() < 24 * 3600 * 1000;

  // wo55-319 同申请人历史：除本条外、同一 requester_id 的其他审批记录
  // （当前已加载 rows 内存过滤，不额外发请求）；按提交时间倒序排，最新的在前。
  function sameApplicantHistory(item: ApprovalRequest): ApprovalRequest[] {
    return rows
      .filter(x => x.requester_id === item.requester_id && x.id !== item.id)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }

  // wo55-319 同申请人历史里的处理结果文案：已处理显示处理人 + 处理时间 +
  // 处理备注；待审批显示「待审批」；已过期显示「已过期，未处理」。
  function historyDecisionText(item: ApprovalRequest): string {
    if (item.status === 'pending') return '待审批';
    if (item.status === 'expired') return '已过期，未处理';
    const parts = [item.decided_by_name || '管理员', item.decided_at ? new Date(item.decided_at).toLocaleString() : ''];
    return parts.filter(Boolean).join(' · ') + (item.decision_note ? ` · ${item.decision_note}` : '');
  }

  // wo55-196 审批记录导出 CSV（写法照 AdminReviewCenter wo55-138：
  // Blob + '\uFEFF' + '\r\n'）：导出当前筛选下的审批记录（申请人/
  // 状态/目标类型筛选都生效）；处理人/处理时间/处理备注只在已处理项
  // 上有值，待处理项留空，不编造。
  // wo55-236：末尾再加「处理耗时（小时）」列，已处理行填
  // (decided_at − created_at)/3600000 保留 1 位小数，待处理行留空。
  // wo55-292：再加「是否超期」列——按剩余期限是否已过期（expires_at −
  // 现在 < 0 为「是」，未过期为「否」，与 wo55-278 分档同口径）；
  // expires_at 取不到或非法时留空，不编造。
  function exportApprovalsCsv() {
    if (!visible.length) { setMsg('当前没有审批记录可导出。'); return; }
    const escapeCell = (value: string) => '"' + value.replace(/"/g, '""') + '"';
    const lines = [['申请', '目标', '申请人', '状态', '原因', '提交时间', '到期时间', '处理人', '处理时间', '处理备注', '处理耗时（小时）', '是否超期'].map(escapeCell).join(',')];
    visible.forEach(item => {
      lines.push([
        actionLabel(item),
        item.target_name,
        item.requester_name,
        statusLabel[item.status],
        item.reason,
        new Date(item.created_at).toLocaleString(),
        new Date(item.expires_at).toLocaleString(),
        item.decided_by_name || '',
        item.decided_at ? new Date(item.decided_at).toLocaleString() : '',
        item.decision_note ?? '',
        item.decided_at ? (() => { const ms = new Date(item.decided_at as string).getTime() - new Date(item.created_at).getTime(); return Number.isFinite(ms) && ms >= 0 ? (ms / 3600000).toFixed(1) : ''; })() : '',
        (() => { const remain = new Date(item.expires_at).getTime() - Date.now(); return Number.isFinite(remain) ? (remain < 0 ? '是' : '否') : ''; })(),
      ].map(escapeCell).join(','));
    });
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'qznb-approvals-' + stamp + '.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setMsg(`已导出 ${visible.length} 条审批记录。`);
  }

  async function decide(item: ApprovalRequest, approve: boolean) {
    if (item.status !== 'pending') return;
    if (item.requester_id === me) {
      setMsg('这是你发起的申请，需要由另一位超级管理员处理；本人不能批准或拒绝自己的申请。');
      return;
    }
    let note = '';
    if (approve) {
      if (!(await confirmDialog(
        '批准后将立即执行「' + actionLabel(item) + '」。请先核对申请人、对象和原因。此操作可能不可逆。',
        { danger: item.action_type === 'delete_member_account', confirmText: '批准并执行' },
      ))) return;
    } else {
      const value = await promptDialog('填写拒绝原因（至少 3 个字）', { placeholder: '说明拒绝原因' });
      if (!value || value.trim().length < 3) {
        setMsg('未处理：请填写至少 3 个字的拒绝原因。');
        return;
      }
      note = value.trim();
    }

    setBusy(item.id);
    const { error: decisionError } = await supabase.rpc('admin_decide_sensitive_action', {
      p_request_id: item.id,
      p_approve: approve,
      p_note: note,
    });
    setBusy(null);
    if (decisionError) {
      const selfApproval = decisionError.message.toLowerCase().includes('requester cannot approve their own request');
      setMsg(selfApproval
        ? '这是你发起的申请，需要由另一位超级管理员处理；本人不能批准或拒绝自己的申请。'
        : (approve ? '审批执行失败：' : '拒绝申请失败：') + adminErrorMessage(decisionError));
      if (selfApproval) await load();
      return;
    }
    setMsg(approve ? '审批通过，操作已由数据库执行。' : '已拒绝该审批申请。');
    await load();
  }

  // wo55-250 待我审批批量驳回：只处理勾选中「待审批且不是我发起」的申请
  // （wo55-168 待我审批口径；本人发起或已处理的勾选项跳过并计入汇总）；
  // 逐条调已有驳回逻辑（与单条拒绝同一条 admin_decide_sensitive_action，
  // p_approve=false，p_note 用上方统一理由框），不改单条逻辑。理由框留空
  // 时站内二次确认（confirmDialog，不用原生弹窗）；填了但不足 3 个字时
  // 按单条拒绝的口径拦下（至少 3 个字）。跑完汇总成功/失败数与失败明细，
  // 再刷新列表；理由框留着不清空，方便接着驳回下一批。
  async function batchReject(selectedItems: ApprovalRequest[]) {
    if (batchRejectBusy) return;
    const targets = selectedItems.filter(item => isActionableForMe(item));
    const skipped = selectedItems.length - targets.length;
    if (!targets.length) {
      setMsg('选中的申请里没有可由你驳回的待审批项（本人发起或已处理的申请不进批量驳回）。');
      return;
    }
    const note = batchRejectReason.trim().slice(0, 500);
    if (note.length > 0 && note.length < 3) {
      setMsg('批量驳回理由至少 3 个字，改好后再点批量驳回；留空则会二次确认。');
      return;
    }
    if (!note) {
      if (!(await confirmDialog(
        `未填写驳回理由，确定要批量驳回选中的 ${targets.length} 项待审批申请吗？驳回后申请人可按原因修改后重新发起。`,
        { danger: true, confirmText: '确认批量驳回' },
      ))) return;
    }
    setBatchRejectBusy(true);
    let ok = 0;
    const fails: { label: string; reason: string }[] = [];
    for (const item of targets) {
      const { error: decisionError } = await supabase.rpc('admin_decide_sensitive_action', {
        p_request_id: item.id,
        p_approve: false,
        p_note: note,
      });
      if (decisionError) fails.push({ label: `${actionLabel(item)}（${item.target_name}）`, reason: adminErrorMessage(decisionError) });
      else ok++;
    }
    setBatchRejectBusy(false);
    const failText = fails.length
      ? `\n失败明细：\n${fails.slice(0, 10).map(f => `${f.label}：${f.reason}`).join('\n')}${fails.length > 10 ? `\n另有 ${fails.length - 10} 条失败未列出。` : ''}`
      : '';
    setMsg(`批量驳回完成：成功 ${ok} 项，失败 ${fails.length} 项。`
      + (skipped > 0 ? `跳过 ${skipped} 项（本人发起或非待审批）。` : '') + failText);
    await load();
  }

  // wo55-266 待我审批批量通过：照 wo55-250 批量驳回的现有实现方式（多选、
  // 逐条调已有通过逻辑、结果汇总成功/失败数），只把驳回换成通过；只处理
  // 勾选中「待审批且不是我发起」的申请（wo55-168 待我审批口径；本人发起
  // 或已处理的勾选项跳过并计入汇总）；不需要统一理由框（通过不读理由，
  // p_note 传空串）；批准会立即执行，先站内二次确认（confirmDialog，不用
  // 原生弹窗）；逐条失败不中断整批，跑完汇总成功/失败数与失败明细，再刷新列表。
  async function batchApprove(selectedItems: ApprovalRequest[]) {
    if (batchApproveBusy) return;
    const targets = selectedItems.filter(item => isActionableForMe(item));
    const skipped = selectedItems.length - targets.length;
    if (!targets.length) {
      setMsg('选中的申请里没有可由你通过的待审批项（本人发起或已处理的申请不进批量通过）。');
      return;
    }
    if (!(await confirmDialog(
      `确定要批量通过选中的 ${targets.length} 项待审批申请吗？批准后将立即执行对应操作，此操作可能不可逆。`,
      { danger: true, confirmText: '确认批量通过' },
    ))) return;
    setBatchApproveBusy(true);
    let ok = 0;
    const fails: { label: string; reason: string }[] = [];
    for (const item of targets) {
      const { error: decisionError } = await supabase.rpc('admin_decide_sensitive_action', {
        p_request_id: item.id,
        p_approve: true,
        p_note: '',
      });
      if (decisionError) fails.push({ label: `${actionLabel(item)}（${item.target_name}）`, reason: adminErrorMessage(decisionError) });
      else ok++;
    }
    setBatchApproveBusy(false);
    const failText = fails.length
      ? `\n失败明细：\n${fails.slice(0, 10).map(f => `${f.label}：${f.reason}`).join('\n')}${fails.length > 10 ? `\n另有 ${fails.length - 10} 条失败未列出。` : ''}`
      : '';
    setMsg(`批量通过完成：成功 ${ok} 项，失败 ${fails.length} 项。`
      + (skipped > 0 ? `跳过 ${skipped} 项（本人发起或非待审批）。` : '') + failText);
    await load();
  }

  return (
    <div className="admin-approvals-page">
      <div className="admin-pro-stat-grid">
        <AdminStatCard label="我的待办" value={statusCounts.pending} unit="项" hint="按到期时间升序，最快过期的在最前" onClick={() => setFilter('pending')} />
        <AdminStatCard label="已通过" value={statusCounts.approved} unit="项" hint="批准后操作已由数据库执行" onClick={() => setFilter('approved')} />
        <AdminStatCard label="已驳回" value={statusCounts.rejected} unit="项" hint="驳回须写明原因，可重新发起" onClick={() => setFilter('rejected')} />
        <AdminStatCard label="已过期" value={statusCounts.expired} unit="项" hint="72 小时未处理自动过期" onClick={() => setFilter('expired')} />
        {/* wo55-167 审批通过率统计卡：已通过 / 已处理（已通过 + 已驳回），
            已过期不算已处理；无已处理项时显示 —，不编造。 */}
        <AdminStatCard label="审批通过率" value={approvalRate.pct === null ? '—' : `${approvalRate.pct}%`}
          hint={`已通过 ${approvalRate.approved} 项 · 已处理 ${approvalRate.decided} 项`}
          onClick={() => setFilter('approved')} />
        {/* wo55-235 审批耗时统计卡：已处理审批的平均处理耗时与最长处理耗时
            + 已处理条数；无已处理审批时 hint 显示「暂无已处理审批」，不编造。
            （AdminStatCard 为共享组件、不接受 data-wo，标识用本注释；卡片
            本身不点按筛选，无 onClick。） */}
        <AdminStatCard label="平均处理耗时" value={approvalDuration ? approvalDuration.avgText : '—'}
          hint={approvalDuration ? `最长 ${approvalDuration.maxText} · 已处理 ${approvalDuration.count} 项` : '暂无已处理审批'} />
      </div>

      <section className="admin-pro-panel" style={{ marginBottom: 12 }}>
        <div className="admin-pro-panel-head">
          <div>
            <h3 className="admin-pro-panel-title">双人审批中心</h3>
            <p className="admin-pro-panel-sub">高风险操作必须由另一位超级管理员批准；申请人不能批准自己的申请。</p>
          </div>
          <button className="mini" disabled={loading} onClick={() => void load()}>{loading ? '刷新中…' : '刷新'}</button>
        </div>
        <p className="admin-pro-panel-note" style={{ marginTop: 0 }}>
          申请有效期为 72 小时，超时未处理自动过期，不会再被执行。批准时会重新检查目标账号状态，防止过期或目标已变化的申请被执行。驳回请写明原因，申请人改后可重新发起。
        </p>
        {error && <p style={{ color: '#be123c', fontSize: 12.5, marginBottom: 0 }}>读取失败：{error}</p>}
      </section>

      {/* wo55-333 审批待办「24 小时内到期」提醒横幅：待审批且剩余期限 <24 小时
          （已过期不计入，复用 wo55-278 deadlineCounts.soon 口径：expires_at −
          现在 ≥0 且 <24 小时）的申请数；无 24 小时内到期的待办时不显示；
          点横幅跳到待办区并自动套用 wo55-278 的「24 小时内到期」分档
          （setDeadlineBucket('soon') + 状态切到待审批，与分档 chips 同款联动）。 */}
      {deadlineCounts.soon > 0 && (
        <button type="button" data-wo="wo55-333"
          onClick={() => { setDeadlineBucket('soon'); setFilter('pending'); todoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}
          style={{ display: 'block', width: '100%', textAlign: 'left', marginBottom: 12, padding: '10px 12px', borderRadius: 10, border: '1px solid #f5c044', background: '#fff7e0', color: '#7a4a00', fontSize: 13.5, cursor: 'pointer', fontFamily: 'inherit' }}>
          {`有 ${deadlineCounts.soon} 项待审批申请将在 24 小时内到期，请尽快处理。点按查看 24 小时内到期的待办。`}
        </button>
      )}

      <section ref={todoSectionRef} className="admin-pro-panel" style={{ marginBottom: 12 }}>
        {/* wo55-185：按申请人筛选（OptionSheet，从当前 rows 派生选项）；
            与上方状态卡的状态筛选叠加生效。 */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }} data-wo="wo55-185">
          <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>按申请人筛选：</span>
          <OptionSheet title="按申请人筛选" value={applicantFilter} options={applicantOptions}
            onChange={setApplicantFilter}
            buttonText={applicantOptions.find(o => o.value === applicantFilter)?.label ?? '全部申请人'}
            buttonStyle={{ minHeight: 36 }} />
          {applicantFilter !== '' && (
            <button type="button" className="mini ghost" onClick={() => setApplicantFilter('')}>恢复全部申请人</button>
          )}
        </div>
        {/* wo55-198：按目标类型筛选（chips，计数从全部审批记录派生）；
            与申请人筛选、状态卡的状态筛选叠加生效。 */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }} data-wo="wo55-198">
          <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>按目标类型筛选：</span>
          <button type="button" className={'mini' + (actionTypeFilter === 'all' ? '' : ' ghost')} onClick={() => setActionTypeFilter('all')}>
            {`全部类型（${rows.length}）`}
          </button>
          <button type="button" className={'mini' + (actionTypeFilter === 'delete_member_account' ? '' : ' ghost')} onClick={() => setActionTypeFilter('delete_member_account')}>
            {`永久删除成员账号（${actionTypeCounts.delete_member_account}）`}
          </button>
          <button type="button" className={'mini' + (actionTypeFilter === 'set_role' ? '' : ' ghost')} onClick={() => setActionTypeFilter('set_role')}>
            {`调整成员角色（${actionTypeCounts.set_role}）`}
          </button>
        </div>
        {/* wo55-249：按处理人筛选（站内 OptionSheet，从已加载记录去重）；
            与申请人筛选、状态卡的状态筛选、目标类型筛选叠加生效。 */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }} data-wo="wo55-249">
          <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>按处理人筛选：</span>
          <OptionSheet title="按处理人筛选" value={handlerFilter} options={handlerOptions.list}
            onChange={setHandlerFilter}
            buttonText={handlerOptions.list.find(o => o.value === handlerFilter)?.label ?? '全部处理人'}
            buttonStyle={{ minHeight: 36 }} />
          {handlerFilter !== '' && (
            <button type="button" className="mini ghost" onClick={() => setHandlerFilter('')}>恢复全部处理人</button>
          )}
        </div>
        {/* wo55-304：按「是否我处理」筛选 chips：全部 / 我处理的 / 他人处理
            的，附条数；未处理的记录（无处理人）两边都不进；「我」以当前登录
            用户 id（me）锚定本人（wo55-168 口径），处理人比对走显示名
            （决定记录里只有 decided_by_name）；与申请人/状态/目标类型/
            处理人（wo55-249）/剩余期限分档/只看待我审批筛选叠加生效。 */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }} data-wo="wo55-304">
          <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>是否我处理：</span>
          <button type="button" className={'mini' + (handlerSelfFilter === 'all' ? '' : ' ghost')} onClick={() => setHandlerSelfFilter('all')}>
            {`全部（${handlerSelfCounts.all}）`}
          </button>
          <button type="button" className={'mini' + (handlerSelfFilter === 'mine' ? '' : ' ghost')} onClick={() => setHandlerSelfFilter('mine')}>
            {`我处理的（${handlerSelfCounts.mine}）`}
          </button>
          <button type="button" className={'mini' + (handlerSelfFilter === 'others' ? '' : ' ghost')} onClick={() => setHandlerSelfFilter('others')}>
            {`他人处理的（${handlerSelfCounts.others}）`}
          </button>
          {rows.length > 0 && !myDisplayName && <span style={{ fontSize: 12.5, color: 'rgba(0,0,0,0.65)' }}>未取到当前登录人姓名，「我处理的 / 他人处理的」暂无结果。</span>}
        </div>
        {/* wo55-267 审批记录按处理结果分组计数 chips：全部 / 已通过 / 已驳回 /
            待审批，附条数；复用已有状态筛选 state（filter）与状态计数
            （statusCounts），与上方状态卡同一口径（按记录已有 status 字段）；
            点选只改 filter，与申请人/目标类型/处理人筛选叠加生效。已过期不在
            这组 chips 里，仍可点上方「已过期」状态卡切换。 */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }} data-wo="wo55-267">
          <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>处理结果：</span>
          <button type="button" className={'mini' + (filter === 'all' ? '' : ' ghost')} onClick={() => setFilter('all')}>
            {`全部（${rows.length}）`}
          </button>
          <button type="button" className={'mini' + (filter === 'approved' ? '' : ' ghost')} onClick={() => setFilter('approved')}>
            {`已通过（${statusCounts.approved}）`}
          </button>
          <button type="button" className={'mini' + (filter === 'rejected' ? '' : ' ghost')} onClick={() => setFilter('rejected')}>
            {`已驳回（${statusCounts.rejected}）`}
          </button>
          <button type="button" className={'mini' + (filter === 'pending' ? '' : ' ghost')} onClick={() => setFilter('pending')}>
            {`待审批（${statusCounts.pending}）`}
          </button>
        </div>
        {/* wo55-278 审批待办按剩余期限分档筛选 chips：24 小时内到期 / 24 小时
            以上 / 已过期，附条数；只对待审批项分档，点分档时自动把状态切到
            「待审批」；「全部待办」只清分档、不改状态。 */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }} data-wo="wo55-278">
          <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>剩余期限：</span>
          <button type="button" className={'mini' + (deadlineBucket === 'all' ? '' : ' ghost')} onClick={() => setDeadlineBucket('all')}>
            {`全部待办（${deadlineCounts.all}）`}
          </button>
          <button type="button" className={'mini' + (deadlineBucket === 'soon' ? '' : ' ghost')} onClick={() => { setDeadlineBucket('soon'); setFilter('pending'); }}>
            {`24 小时内到期（${deadlineCounts.soon}）`}
          </button>
          <button type="button" className={'mini' + (deadlineBucket === 'later' ? '' : ' ghost')} onClick={() => { setDeadlineBucket('later'); setFilter('pending'); }}>
            {`24 小时以上（${deadlineCounts.later}）`}
          </button>
          <button type="button" className={'mini' + (deadlineBucket === 'overdue' ? '' : ' ghost')} onClick={() => { setDeadlineBucket('overdue'); setFilter('pending'); }}>
            {`已过期（${deadlineCounts.overdue}）`}
          </button>
        </div>
        {/* wo55-290 只看待我审批开关：只显示待审批且不是我发起的申请
            （wo55-168 口径）；打开时自动把状态切到「待审批」，再点一次恢复
            全部；与 wo55-168 置顶不同（那是排序置顶，这里是筛选只看）。
            wo55-291 审批待办按剩余期限排序切换：剩余最少在前 / 剩余最多在前；
            点按切换时自动把状态切到「待审批」并把提交时间排序切回默认。 */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }} data-wo="wo55-290">
          <button type="button" className={'mini' + (onlyMine ? '' : ' ghost')} onClick={() => { if (onlyMine) setOnlyMine(false); else { setOnlyMine(true); setFilter('pending'); } }}>
            {onlyMine ? `✓ 只看待我审批（${onlyMineCount}）` : `只看待我审批（${onlyMineCount}）`}
          </button>
          <button type="button" className="mini ghost" data-wo="wo55-291" title="点击切换待审批的剩余期限排序" onClick={() => { setRemainingSort(v => v === 'asc' ? 'desc' : 'asc'); setFilter('pending'); setApprovalSort('default'); }}>
            {remainingSort === 'asc' ? '剩余最少在前' : '剩余最多在前'}
          </button>
          {onlyMine && <span style={{ fontSize: 12.5, color: 'rgba(0,0,0,0.65)' }}>仅显示待你审批的申请（本人发起的除外）。</span>}
        </div>
        {/* wo55-197 审批按提交时间排序切换：默认走原规则（待办按到期升序、
            已办按提交降序），点按切到最新在前、再点最早在前、再点回默认；
            待我审批置顶不受影响。wo55-196 导出当前筛选下的审批记录。 */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>审批排序：</span>
          <button type="button" className="mini ghost" title="点击切换提交时间排序" onClick={() => setApprovalSort(v => v === 'default' ? 'newest' : v === 'newest' ? 'oldest' : 'default')}>
            {approvalSort === 'default' ? '默认排序' : approvalSort === 'newest' ? '提交最新在前' : '提交最早在前'}
          </button>
          <button type="button" className="mini ghost" data-wo="wo55-196" disabled={visible.length === 0} onClick={exportApprovalsCsv}>
            {`导出审批记录 CSV（${visible.length} 条）`}
          </button>
        </div>
        {/* wo55-250 待我审批批量驳回的统一理由框：勾选表格里的待审批申请后
            点表格上方出现的「批量驳回」；理由会应用到本次批量驳回的全部条目，
            可留空（留空时批量驳回会站内二次确认），填了不足 3 个字会拦下。 */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }} data-wo="wo55-250">
          <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>批量驳回理由：</span>
          <input
            value={batchRejectReason}
            onChange={e => setBatchRejectReason(e.target.value.slice(0, 500))}
            maxLength={500}
            disabled={batchRejectBusy}
            placeholder="统一驳回理由，可留空；留空时批量驳回会二次确认"
            aria-label="批量驳回理由"
            style={{ flex: '1 1 260px', minHeight: 36, padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(0,0,0,.15)', background: '#fff', fontSize: 13.5 }}
          />
          <span style={{ fontSize: 12.5, color: 'rgba(0,0,0,0.65)' }}>勾选待我审批的申请后，点表格上方的「批量驳回」。</span>
        </div>
        {loading && rows.length === 0 ? <p style={mut}>正在读取审批记录…</p> : (
          <AdminProTable<ApprovalRequest>
            columns={[
              {
                key: 'action', label: '申请',
                render: item => (
                  <span>
                    <strong>{actionLabel(item)}</strong>
                    {/* wo55-168 待我审批徽标：待审批且不是我发起的，只标展示。 */}
                    {isActionableForMe(item) && <span className="admin-pro-status-pill is-healthy" style={{ marginLeft: 6 }}>待我审批</span>}
                    {expiringSoon(item) && <span className="admin-pro-cell-sub">24 小时内过期，请尽快处理；超时后申请自动作废。</span>}
                    {item.requester_id === me && item.status === 'pending' && <span className="admin-pro-cell-sub">这是你发起的申请，需要由另一位超级管理员处理。</span>}
                  </span>
                ),
              },
              { key: 'target', label: '目标', render: item => <span>{item.target_name}</span> },
              { key: 'requester', label: '申请人', render: item => <span>{item.requester_name}</span> },
              {
                key: 'history', label: '同申请人历史',
                render: item => {
                  // wo55-319 同申请人历史展开：按钮文案「同申请人历史（N）」，
                  // N 为除本条外的同申请人记录数（当前已加载 rows 内存过滤）；
                  // 0 条时不显示按钮；点开后在行内（本单元格内）展开简表：
                  // 目标、状态、提交时间、处理结果；同一时间只展开一条。
                  const history = sameApplicantHistory(item);
                  if (history.length === 0) return <span style={mut}>—</span>;
                  const expanded = expandedHistoryId === item.id;
                  const applicantName = item.requester_name?.trim() || item.requester_id.slice(0, 8);
                  return (
                    <span data-wo="wo55-319">
                      <button type="button" className="mini ghost" onClick={() => setExpandedHistoryId(expanded ? null : item.id)}>
                        {expanded ? '收起同申请人历史' : `同申请人历史（${history.length}）`}
                      </button>
                      {expanded && (
                        <span style={{ display: 'block', marginTop: 6, fontSize: 12.5 }}>
                          <span style={{ color: 'rgba(0,0,0,0.65)' }}>{applicantName} 的其他 {history.length} 条审批记录：</span>
                          {history.map(h => (
                            <span key={h.id} style={{ display: 'block', marginTop: 4, paddingTop: 4, borderTop: '1px solid rgba(0,0,0,0.08)' }}>
                              <span><strong>{actionLabel(h)}</strong> · {h.target_name}</span>
                              <span className="admin-pro-cell-sub">{statusLabel[h.status]} · 提交于 {new Date(h.created_at).toLocaleString()}</span>
                              <span className="admin-pro-cell-sub">处理结果：{historyDecisionText(h)}</span>
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                  );
                },
              },
              {
                key: 'status', label: '状态',
                render: item => <span className={['admin-pro-status-pill', STATUS_PILL[item.status]].join(' ')}>{statusLabel[item.status]}</span>,
              },
              {
                key: 'reason', label: '原因',
                render: item => <span className="admin-pro-cell-text">{item.reason}</span>,
              },
              {
                key: 'time', label: '提交 / 到期',
                render: item => (
                  <span>
                    <span style={{ whiteSpace: 'nowrap' }}>{timeAgo(item.created_at)}</span>
                    <span className="admin-pro-cell-sub">{new Date(item.created_at).toLocaleString()}</span>
                    {item.status === 'pending'
                      ? <span className="admin-pro-cell-sub">到期：{new Date(item.expires_at).toLocaleString()}</span>
                      : <span className="admin-pro-cell-sub">处理：{item.decided_by_name || '管理员'} · {item.decided_at ? new Date(item.decided_at).toLocaleString() : '—'}{item.decision_note ? ' · ' + item.decision_note : ''}</span>}
                  </span>
                ),
              },
              {
                key: 'actions', label: '操作',
                render: item => item.status === 'pending' ? (
                  <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                    <button className="mini" disabled={busy === item.id || item.requester_id === me} onClick={() => void decide(item, true)}>
                      {busy === item.id ? '处理中…' : '批准并执行'}
                    </button>
                    <button className="mini danger" disabled={busy === item.id || item.requester_id === me} onClick={() => void decide(item, false)}>拒绝申请</button>
                  </span>
                ) : <span style={mut}>—</span>,
              },
            ]}
            rows={visible}
            rowKey={item => item.id}
            searchKeys={item => `${actionLabel(item)} ${item.target_name} ${item.requester_name} ${item.reason} ${statusLabel[item.status]}`}
            searchPlaceholder="搜索申请、目标、申请人、原因…"
            emptyText={onlyMine ? '没有待你审批的申请。' : deadlineBucket !== 'all' ? '该剩余期限分档下没有待审批申请。' : handlerSelfFilter === 'mine' ? '没有你处理的审批记录。' : handlerSelfFilter === 'others' ? '没有他人处理的审批记录。' : handlerFilter !== '' ? '该处理人没有符合筛选的审批记录。' : applicantFilter !== '' ? '该申请人没有符合状态筛选的申请。' : actionTypeFilter !== 'all' ? '该类型下没有符合筛选的申请。' : filter === 'pending' ? '目前没有待审批申请。' : '这个状态下暂无审批记录。'}
            ariaLabel="审批申请列表"
            batchActions={[
              // wo55-266：批量通过（与 wo55-250 批量驳回并列，勾选后出现在表格上方）。
              { label: '批量通过', run: selected => { void batchApprove(selected); } },
              { label: '批量驳回', run: selected => { void batchReject(selected); } },
            ]}
          />
        )}
      </section>

      <section className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">当前审批范围</h3>
        <p className="admin-pro-panel-note">本阶段强制覆盖永久删除普通成员账号和成员角色调整。禁用/恢复仍按现有可逆权限流程执行；其他高风险模块会在逐项接入审批前保持原有权限边界，不会显示虚假的“已审批保护”。</p>
      </section>
    </div>
  );
}
