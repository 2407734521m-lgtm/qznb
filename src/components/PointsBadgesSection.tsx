// 工单 #55 第 11 批（509 + 505 前端部分）：个人中心“我的积分 / 徽章”区。
// 数据全部走后端契约 docs/wo55-big11-points-contract.md，不自拟接口：
//   * get_my_ledger(p_limit, p_offset)：自己的账本 + 累计总分；
//   * list_badges()：全部徽章 + 本人解锁状态（徽章会收回，以接口返回为准，不缓存“已解锁即永久”）；
//   * member_level 视图：等级（level / level_name，成员等级 = 已解锁徽章最高 level，默认 1）；
//   * get_points_leaderboard(p_limit)：积分榜（仅 total > 0）。
// 不调 award_points（超管手动发分，主站前端不做入口）。
// 视觉跟个人中心现有卡片走同一套：白底卡片、浅灰面板、#526b8c 点缀；徽章详情用站内展开面板，不用原生弹窗。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth';
import {
  badgeDisplayName,
  badgeRuleText,
  formatPointsDelta,
  ledgerReasonText,
  levelNameZh,
  nextBadgeProgress,
  parseBadgeRow,
  parseLeaderboardRow,
  parseLedgerRow,
  shortNumber,
  type LeaderboardEntry,
  type LedgerRow,
  type MemberLevel,
  type PointsBadge,
} from '../lib/points';

const dateLabel = (value?: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString('zh-CN') : '—';
};

const dateTimeLabel = (value?: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString('zh-CN') : '—';
};

function readLedgerPayload(data: unknown): { total: number | null; rows: LedgerRow[] } {
  if (!data || typeof data !== 'object') return { total: null, rows: [] };
  const payload = data as Record<string, unknown>;
  const total = typeof payload.total_points === 'number' ? payload.total_points : null;
  const rows = Array.isArray(payload.rows)
    ? payload.rows.map(parseLedgerRow).filter((row): row is LedgerRow => row !== null)
    : [];
  return { total, rows };
}

function readBadgesPayload(data: unknown): PointsBadge[] | null {
  if (!data || typeof data !== 'object') return null;
  const payload = data as Record<string, unknown>;
  if (!Array.isArray(payload.badges)) return null;
  return payload.badges.map(parseBadgeRow).filter((row): row is PointsBadge => row !== null);
}

function readBoardPayload(data: unknown): LeaderboardEntry[] {
  if (!data || typeof data !== 'object') return [];
  const payload = data as Record<string, unknown>;
  if (!Array.isArray(payload.leaderboard)) return [];
  return payload.leaderboard.map(parseLeaderboardRow).filter((row): row is LeaderboardEntry => row !== null);
}

type Props = {
  /** 个人中心已算好的动态数 / 收到点赞数，供“距下一枚徽章”进度条用（与后端 post_count / like_count 同口径）。 */
  postCount: number;
  likeCount: number;
};

export default function PointsBadgesSection({ postCount, likeCount }: Props) {
  const me = useAuth().session!.user.id;
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [totalPoints, setTotalPoints] = useState<number | null>(null);
  const [level, setLevel] = useState<MemberLevel | null>(null);
  const [badges, setBadges] = useState<PointsBadge[] | null>(null);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [error, setError] = useState('');
  const [selectedBadgeId, setSelectedBadgeId] = useState<string | null>(null);
  const [boardOpen, setBoardOpen] = useState(false);
  const [board, setBoard] = useState<LeaderboardEntry[] | null>(null);
  const [boardLoading, setBoardLoading] = useState(false);
  const [boardError, setBoardError] = useState('');

  const load = useCallback(async () => {
    const [ledgerResult, badgesResult, levelResult] = await Promise.all([
      supabase.rpc('get_my_ledger', { p_limit: 5, p_offset: 0 }),
      supabase.rpc('list_badges'),
      // member_level 是视图：本仓库的 database.types.ts 里 Views 为空（supabase-js
      // 的辅助类型与非空 Views 冲突，见类型检查），与 get_my_growth_summary 同款走 as any。
      (supabase as any).from('member_level').select('profile_id,total_points,level,level_name').eq('profile_id', me).maybeSingle(),
    ]);
    const failures: string[] = [];
    const ledgerPayload = ledgerResult.error ? null : readLedgerPayload(ledgerResult.data);
    if (ledgerResult.error || !ledgerPayload) failures.push('账本');
    const badgeList = badgesResult.error ? null : readBadgesPayload(badgesResult.data);
    if (badgesResult.error || !badgeList) failures.push('徽章');
    const levelRow = levelResult.error || !levelResult.data
      ? null
      : {
          profile_id: String(levelResult.data.profile_id),
          total_points: Number(levelResult.data.total_points ?? 0),
          level: Number(levelResult.data.level ?? 1),
          level_name: String(levelResult.data.level_name ?? 'beginner'),
        };
    if (!levelRow) failures.push('等级');
    return { ledgerPayload, badgeList, levelRow, failures };
  }, [me]);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const { ledgerPayload, badgeList, levelRow, failures } = await load();
        if (!alive) return;
        if (ledgerPayload) {
          setTotalPoints(ledgerPayload.total);
          setLedger(ledgerPayload.rows);
        }
        if (badgeList) setBadges(badgeList);
        if (levelRow) setLevel(levelRow);
        // 账本总分与等级视图总分是同一口径（账本求和）；等级视图没读到时用账本总分兜底。
        if (!levelRow && ledgerPayload && ledgerPayload.total !== null) {
          setTotalPoints(ledgerPayload.total);
        }
        if (failures.length === 3) {
          setError('积分数据暂时无法读取，请检查网络后重试。');
        } else if (failures.length > 0) {
          setError(`「${failures.join('、')}」暂时无法读取，其他内容不受影响。`);
        }
      } catch {
        if (alive) setError('积分数据暂时无法读取，请检查网络后重试。');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [load, refreshKey]);

  const totals = useMemo(
    () => ({ totalPoints: totalPoints ?? level?.total_points ?? 0, postCount, likeCount }),
    [totalPoints, level, postCount, likeCount],
  );
  const earnedCount = badges?.filter(item => item.unlocked).length ?? 0;
  const next = badges ? nextBadgeProgress(badges, totals) : null;
  const selectedBadge = badges?.find(item => item.id === selectedBadgeId) ?? null;
  const displayTotal = totalPoints ?? level?.total_points ?? 0;
  const displayLevel = level?.level ?? 1;
  const displayLevelName = level?.level_name ?? 'beginner';

  async function toggleBoard() {
    const nextOpen = !boardOpen;
    setBoardOpen(nextOpen);
    if (!nextOpen || board !== null || boardLoading) return;
    setBoardLoading(true);
    setBoardError('');
    const { data, error: boardFetchError } = await supabase.rpc('get_points_leaderboard', { p_limit: 10 });
    setBoardLoading(false);
    if (boardFetchError) {
      setBoardError('积分榜暂时无法读取，请稍后重试。');
      return;
    }
    setBoard(readBoardPayload(data));
  }

  return (
    <section className="card" style={{ marginBottom: 12 }} aria-label="我的积分与徽章">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 }}>
        <h2 style={{ fontSize: 15, margin: 0 }}>我的积分与徽章</h2>
        <button type="button" className="mini ghost" disabled={loading} onClick={() => setRefreshKey(value => value + 1)}>
          {loading ? '刷新中…' : '刷新'}
        </button>
      </div>

      {loading ? (
        <p style={{ color: 'var(--mut)', fontSize: 12, margin: 0 }}>正在加载积分与徽章…</p>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 12, borderRadius: 13, background: '#f6f7f9' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 11, color: 'var(--mut)' }}>累计积分</div>
              <div style={{ fontSize: 26, fontWeight: 800, color: '#526b8c', marginTop: 2 }} title={`累计 ${displayTotal} 分`}>
                {shortNumber(displayTotal)}
              </div>
              <div style={{ fontSize: 11, color: 'var(--mut)', marginTop: 2 }}>累计 {displayTotal.toLocaleString('zh-CN')} 分</div>
            </div>
            <div style={{ textAlign: 'right', flex: 'none' }}>
              <div style={{ fontSize: 11, color: 'var(--mut)' }}>当前等级</div>
              <div style={{ fontSize: 18, fontWeight: 800, marginTop: 4 }}>Lv{displayLevel} · {levelNameZh(displayLevelName)}</div>
              <div style={{ fontSize: 11, color: 'var(--mut)', marginTop: 2 }}>已解锁 {earnedCount}/{badges?.length ?? 0} 枚徽章</div>
            </div>
          </div>

          <div style={{ marginTop: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 11, color: 'var(--mut)' }}>
              <span>下一枚徽章</span>
              {next && <span>{next.current}/{next.current + next.remaining}</span>}
            </div>
            {badges && badges.length > 0 && !next && earnedCount === badges.length ? (
              <p style={{ fontSize: 12, margin: '6px 0 0' }}>已集齐全部徽章，继续保持！</p>
            ) : next ? (
              <>
                <div role="progressbar" aria-label={`距离「${badgeDisplayName(next.badge.name)}」的进度`} aria-valuenow={Math.round(next.fraction * 100)} aria-valuemin={0} aria-valuemax={100}
                  style={{ height: 8, borderRadius: 99, background: '#e9eef0', marginTop: 6, overflow: 'hidden' }}>
                  <div style={{ width: `${Math.round(next.fraction * 100)}%`, height: '100%', borderRadius: 99, background: '#526b8c' }} />
                </div>
                <p style={{ fontSize: 12, margin: '6px 0 0' }}>
                  距离「{badgeDisplayName(next.badge.name)}」还差 {next.remaining} {next.badge.rule?.kind === 'total_points' ? '分' : next.badge.rule?.kind === 'post_count' ? '条动态' : '次'}
                </p>
              </>
            ) : (
              <p style={{ fontSize: 12, margin: '6px 0 0' }}>下一枚徽章的进度暂无法在此页计算，点徽章可看解锁条件。</p>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 9, marginTop: 12 }}>
            {badges?.map(item => {
              const selected = item.id === selectedBadgeId;
              return (
                <button key={item.id} type="button" onClick={() => setSelectedBadgeId(selected ? null : item.id)}
                  aria-pressed={selected}
                  aria-label={`${badgeDisplayName(item.name)}，${item.unlocked ? '已解锁' : '未解锁'}，点按查看解锁条件`}
                  style={{
                    padding: 12, borderRadius: 14, textAlign: 'left', cursor: 'pointer',
                    border: '1px solid ' + (selected ? '#526b8c' : item.unlocked ? '#d9dee5' : '#e9eef0'),
                    background: item.unlocked ? '#f6f7f9' : '#fafbfc',
                    opacity: item.unlocked ? 1 : 0.62, color: 'inherit',
                  }}>
                  <div style={{ fontSize: 15, fontWeight: 800, color: item.unlocked ? '#526b8c' : '#8a97a3' }}>
                    {badgeDisplayName(item.name).slice(0, 2)}
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 750, marginTop: 5 }}>{badgeDisplayName(item.name)}</div>
                  <div style={{ fontSize: 10.5, color: 'var(--mut)', marginTop: 3, lineHeight: 1.5 }}>{badgeRuleText(item.rule)}</div>
                  <div style={{ fontSize: 10, color: '#737d8b', marginTop: 6 }}>
                    {item.unlocked ? `已解锁 · ${dateLabel(item.unlocked_at)}` : '未解锁'}
                  </div>
                </button>
              );
            })}
          </div>
          {badges && badges.length === 0 && (
            <p style={{ color: 'var(--mut)', fontSize: 12 }}>还没有徽章，发动态、被点赞、活动签到都能赚积分解锁徽章。</p>
          )}

          {selectedBadge && (
            <div style={{ marginTop: 10, padding: 12, borderRadius: 12, background: '#f6f8fa' }} role="status">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                <strong style={{ fontSize: 13 }}>{badgeDisplayName(selectedBadge.name)}</strong>
                <button type="button" className="mini ghost" onClick={() => setSelectedBadgeId(null)}>收起</button>
              </div>
              <p style={{ fontSize: 12, color: 'var(--mut)', lineHeight: 1.6, margin: '6px 0' }}>
                {selectedBadge.description || selectedBadge.name}
              </p>
              <p style={{ fontSize: 12, margin: '4px 0' }}>解锁条件：{badgeRuleText(selectedBadge.rule)}</p>
              <p style={{ fontSize: 12, margin: '4px 0' }}>
                {selectedBadge.unlocked
                  ? `解锁时间：${dateTimeLabel(selectedBadge.unlocked_at)}`
                  : '尚未解锁'}
                {` · 徽章等级 Lv${selectedBadge.level}`}
              </p>
            </div>
          )}

          <div style={{ marginTop: 14 }}>
            <h3 style={{ fontSize: 13, margin: '0 0 6px' }}>最近积分记录</h3>
            {ledger.length === 0 ? (
              <p style={{ color: 'var(--mut)', fontSize: 12, margin: 0 }}>还没有积分记录，发动态（+20）、被点赞（+10）、活动签到（+10）都能赚积分。</p>
            ) : ledger.map(row => (
              <div key={row.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '9px 0', borderBottom: '1px solid #edf1f3' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 750 }}>{ledgerReasonText(row.reason)}</div>
                  <div style={{ fontSize: 10, color: 'var(--mut)', marginTop: 2 }}>{dateTimeLabel(row.created_at)}</div>
                </div>
                <strong style={{ fontSize: 13, color: row.points > 0 ? '#278b91' : '#b3543f', flex: 'none' }}>
                  {formatPointsDelta(row.points)}
                </strong>
              </div>
            ))}
          </div>

          <div style={{ marginTop: 12 }}>
            <button type="button" className="mini ghost" aria-expanded={boardOpen} onClick={() => void toggleBoard()}>
              {boardOpen ? '收起积分榜' : '查看积分榜 ›'}
            </button>
            {boardOpen && (
              <div style={{ marginTop: 8 }}>
                {boardLoading ? (
                  <p style={{ color: 'var(--mut)', fontSize: 12, margin: 0 }}>正在加载积分榜…</p>
                ) : boardError ? (
                  <p className="err" role="alert" style={{ fontSize: 12 }}>{boardError}</p>
                ) : board && board.length === 0 ? (
                  <p style={{ color: 'var(--mut)', fontSize: 12, margin: 0 }}>还没有人上榜。</p>
                ) : board?.map(entry => {
                  const isMe = entry.profile_id === me;
                  return (
                    <div key={entry.profile_id}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 0', borderBottom: '1px solid #edf1f3', background: isMe ? '#f6f8fa' : 'transparent' }}>
                      <span style={{ width: 22, textAlign: 'center', fontSize: 12, fontWeight: 800, color: '#526b8c', flex: 'none' }}>{entry.rank}</span>
                      <span style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 750, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {entry.display_name || entry.username || '成员'}{isMe ? '（我）' : ''}
                      </span>
                      <span style={{ fontSize: 11, color: 'var(--mut)', flex: 'none' }}>Lv{entry.level} · {levelNameZh(entry.level_name)}</span>
                      <strong style={{ fontSize: 13, color: '#526b8c', flex: 'none' }} title={`${entry.total_points} 分`}>{shortNumber(entry.total_points)}</strong>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
      {error && <p className="err" role="alert" style={{ fontSize: 12, margin: loading ? 0 : '10px 0 0' }}>{error}</p>}
    </section>
  );
}
