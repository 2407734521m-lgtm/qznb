// 工单 #55 第 12 批（516 + 518）：个人中心 / 成员详情页「我的信用分」区。
// 数据全部走后端契约 docs/wo55-big12-credit-contract.md，不自拟接口：
//   * get_my_credit()：自己的完整信用形状（懒建行，初始 100 分）；
//   * member_credit_allows(p_profile_id, p_scope)：发图 / 发链接需等级 >= 1，
//     举报恒 true；硬拦截在后端触发器，前端只做提示、不靠前端拦；
//   * 申诉复用现有 AppealButton（member_create_appeal('discipline')，
//     target_id 为本人 id；自动限制行本身就是 interaction_suspend 纪律处理，
//     满足申诉前置条件，申诉通过后限制解除）。
// 契约 §8.1：读他人等级无公开 RPC——本组件只渲染本人区；
// 看他人成员详情时不挂本组件（Member.tsx 只在 selfView 时渲染）。
// 视觉跟个人中心现有卡片走同一套：白底卡片、浅灰面板、#526b8c 点缀；
// 受限状态用文字说明，不只靠颜色区分。
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth';
import AppealButton from './AppealButton';
import {
  CREDIT_DAILY_RECOVERY_CLEAN_DAYS,
  CREDIT_DAILY_RECOVERY_POINTS,
  CREDIT_MUTE_POINTS,
  CREDIT_REPORT_UPHELD_POINTS,
  CREDIT_RESTORE_THRESHOLD,
  CREDIT_RESTRICT_THRESHOLD,
  creditEventLabel,
  creditLevelName,
  formatCreditDelta,
  parseMyCredit,
  type CreditEventRow,
  type MyCredit,
} from '../lib/credit';

const dateTimeLabel = (value?: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString('zh-CN') : '—';
};

export default function CreditSection() {
  const me = useAuth().session!.user.id;
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [credit, setCredit] = useState<MyCredit | null>(null);
  const [error, setError] = useState('');
  const [eventsOpen, setEventsOpen] = useState(false);

  const load = useCallback(async () => {
    const [creditResult, imageResult, linkResult] = await Promise.all([
      supabase.rpc('get_my_credit'),
      supabase.rpc('member_credit_allows', { p_profile_id: me, p_scope: 'post_image' }),
      supabase.rpc('member_credit_allows', { p_profile_id: me, p_scope: 'post_link' }),
    ]);
    if (creditResult.error) return { credit: null, allows: null };
    const parsed = parseMyCredit(creditResult.data);
    if (!parsed) return { credit: null, allows: null };
    // 权限说明以 member_credit_allows 现算为准（契约 §8.1）；任一调用失败时
    // 用 get_my_credit 形状里同款的 allows 兜底。
    const allows = {
      post_image: imageResult.error ? parsed.allows.post_image : imageResult.data === true,
      post_link: linkResult.error ? parsed.allows.post_link : linkResult.data === true,
    };
    return { credit: { ...parsed, allows }, allows };
  }, [me]);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const { credit: loaded } = await load();
        if (!alive) return;
        if (loaded) {
          setCredit(loaded);
        } else {
          setError('信用分暂时无法读取，请检查网络后重试。');
        }
      } catch {
        if (alive) setError('信用分暂时无法读取，请检查网络后重试。');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [load, refreshKey]);

  const events: CreditEventRow[] = credit?.recent_events ?? [];
  const shownEvents = eventsOpen ? events : events.slice(0, 5);
  const restricted = credit !== null && credit.score < CREDIT_RESTRICT_THRESHOLD;
  const maybeRestricted = credit !== null && credit.score < CREDIT_RESTORE_THRESHOLD;

  return (
    <section className="card" style={{ marginBottom: 12 }} aria-label="我的信用分">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 }}>
        <h2 style={{ fontSize: 15, margin: 0 }}>我的信用分</h2>
        <button type="button" className="mini ghost" disabled={loading} onClick={() => setRefreshKey(value => value + 1)}>
          {loading ? '刷新中…' : '刷新'}
        </button>
      </div>

      {loading ? (
        <p style={{ color: 'var(--mut)', fontSize: 12, margin: 0 }}>正在加载信用分…</p>
      ) : credit ? (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 12, borderRadius: 13, background: '#f6f7f9' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 11, color: 'var(--mut)' }}>当前信用分</div>
              <div style={{ fontSize: 26, fontWeight: 800, color: '#526b8c', marginTop: 2 }}>{credit.score}</div>
              <div style={{ fontSize: 11, color: 'var(--mut)', marginTop: 2 }}>初始 100 分 · 满分 100 分</div>
            </div>
            <div style={{ textAlign: 'right', flex: 'none' }}>
              <div style={{ fontSize: 11, color: 'var(--mut)' }}>信任等级</div>
              <div style={{ fontSize: 18, fontWeight: 800, marginTop: 4 }}>Lv{credit.level} · {creditLevelName(credit.level, credit.level_name)}</div>
              <div style={{ fontSize: 11, color: 'var(--mut)', marginTop: 2 }}>连续无违规 {credit.consecutive_clean_days} 天</div>
            </div>
          </div>

          {credit.manual_level !== null && (
            <p style={{ fontSize: 12, color: 'var(--mut)', margin: '10px 0 0' }}>
              等级已由管理员锁定为 Lv{credit.manual_level} · {creditLevelName(credit.manual_level)}。
            </p>
          )}

          <p style={{ fontSize: 12, lineHeight: 1.7, margin: '10px 0 0' }}>
            {credit.allows.post_image && credit.allows.post_link
              ? '当前等级可以发图、发链接。'
              : '当前等级暂时不能发图、发链接（需 1 级及以上）；纯文字动态不受影响，举报不受限制。'}
            {' '}我的举报权重为 {credit.report_weight}（等级越高权重越大）。
          </p>

          {maybeRestricted && (
            <div style={{ marginTop: 12, padding: 12, borderRadius: 12, background: '#fdf3e7', border: '1px solid #f0dfc2' }} role="status">
              <strong style={{ fontSize: 13 }}>
                {restricted ? '互动已被限制' : '信用分偏低，请注意'}
              </strong>
              <p style={{ fontSize: 12, lineHeight: 1.7, color: '#606673', margin: '6px 0 0' }}>
                {restricted
                  ? `信用分低于 ${CREDIT_RESTRICT_THRESHOLD}，全站互动已被自动限制。分数回到 ${CREDIT_RESTORE_THRESHOLD} 会自动解除；连续 ${CREDIT_DAILY_RECOVERY_CLEAN_DAYS} 天无违规每天回 ${CREDIT_DAILY_RECOVERY_POINTS} 分。`
                  : `信用分低于 ${CREDIT_RESTORE_THRESHOLD}，仍可能处于限制恢复期，回到 ${CREDIT_RESTORE_THRESHOLD} 会自动解除。`}
                如果你认为这次处理不合适，可以申诉，管理员会重新核对；申诉通过后限制会解除。
              </p>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
                <AppealButton targetType="discipline" targetId={me} />
                <Link to="/me/content?tab=overview" style={{ fontSize: 12 }}>查看我的申诉 ›</Link>
              </div>
            </div>
          )}

          <div style={{ marginTop: 14 }}>
            <h3 style={{ fontSize: 13, margin: '0 0 6px' }}>最近信用分变动</h3>
            {events.length === 0 ? (
              <p style={{ color: 'var(--mut)', fontSize: 12, margin: 0 }}>
                还没有信用分变动记录。举报成立扣 {Math.abs(CREDIT_REPORT_UPHELD_POINTS)} 分、禁言扣 {Math.abs(CREDIT_MUTE_POINTS)} 分，
                连续 {CREDIT_DAILY_RECOVERY_CLEAN_DAYS} 天无违规每天回 {CREDIT_DAILY_RECOVERY_POINTS} 分。
              </p>
            ) : (
              <>
                {shownEvents.map(row => (
                  <div key={row.id ?? `${row.event_type}-${row.created_at}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '9px 0', borderBottom: '1px solid #edf1f3' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 12, fontWeight: 750 }}>{creditEventLabel(row.event_type)}{row.reason ? ` · ${row.reason}` : ''}</div>
                      <div style={{ fontSize: 10, color: 'var(--mut)', marginTop: 2 }}>{dateTimeLabel(row.created_at)}</div>
                    </div>
                    <strong style={{ fontSize: 13, color: row.points > 0 ? '#278b91' : '#b3543f', flex: 'none' }}>
                      {formatCreditDelta(row.points)}
                    </strong>
                  </div>
                ))}
                {events.length > 5 && (
                  <button type="button" className="mini ghost" style={{ marginTop: 10 }} aria-expanded={eventsOpen}
                    onClick={() => setEventsOpen(value => !value)}>
                    {eventsOpen ? '收起' : `查看全部 ${events.length} 条 ›`}
                  </button>
                )}
              </>
            )}
          </div>
        </>
      ) : null}
      {error && <p className="err" role="alert" style={{ fontSize: 12, margin: loading ? 0 : '10px 0 0' }}>{error}</p>}
    </section>
  );
}
