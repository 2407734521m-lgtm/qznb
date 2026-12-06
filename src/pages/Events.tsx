import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import BackButton from '../components/BackButton';
import { confirmDialog, alertDialog } from '../lib/dialog';
import { useDelayedLoading } from '../components/fx/Skeleton';
import FxLoader from '../components/fx3/FxLoader';
import BoxReveal from '../components/fx3/BoxReveal';
import ScrollFloat from '../components/fx3/ScrollFloat';
import CountUp from '../components/fx3/CountUp';
import PulsatingButton from '../components/fx/PulsatingButton';
import MovingBorder from '../components/fx/MovingBorder';
import { GlowingBorderLayer } from '../components/fx/GlowingEffect';
import { useSpotlight } from '../components/fx/Spotlight';

/** 班级活动：查看 + 报名（数据走 list_events_with_signups，只回人数与本人状态） */
export default function Events() {
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const showSkeleton = useDelayedLoading(loading);
  const [loadError, setLoadError] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const spotlight = useSpotlight();

  async function load() {
    const { data, error } = await supabase.rpc('list_events_with_signups');
    // 查询失败不要显示“暂无活动”空态，那会误导用户以为没有活动（审计 FIX-3-3）。
    if (error) { setLoadError('活动暂时无法加载：' + error.message); setLoading(false); return; }
    setLoadError('');
    setList(Array.isArray(data) ? data : []);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  function friendly(msg: string) {
    if (msg.includes('event already started')) return '活动已经开始，不能再报名了';
    if (msg.includes('event not found')) return '这个活动不存在了';
    if (msg.includes('forbidden')) return '你还没有入班权限，不能报名';
    return msg;
  }

  async function toggle(e: any) {
    const joined = e.my_status === 'registered';
    setBusyId(e.id);
    if (joined) {
      if (!(await confirmDialog('取消报名？', { confirmText: '确认取消报名' }))) { setBusyId(null); return; }
      const { error } = await supabase.rpc('member_event_cancel', { p_event_id: e.id });
      if (error) { setBusyId(null); return alertDialog('取消报名失败：' + friendly(error.message)); }
    } else {
      const { error } = await supabase.rpc('member_event_signup', { p_event_id: e.id });
      if (error) { setBusyId(null); return alertDialog('报名失败：' + friendly(error.message)); }
    }
    setBusyId(null);
    load();
  }

  return (
    <div className="page" style={{ paddingBottom: 16 }}>
      <BackButton fallback="/explore" />
      {/* fx3 批次1：128 BoxReveal 色块揭字作横幅标题（原 HyperText 换此，避免双效果叠加） */}
      <div className="hero"><h1><BoxReveal text="班级活动" /></h1><p>聚 会 · 出 游 · 纪 念 日</p></div>
      {list.map(e => {
        const joined = e.my_status === 'registered';
        const checkedIn = joined && !!e.my_checked_in_at;
        const ended = !!e.event_at && new Date(e.event_at).getTime() < Date.now();
        const busy = busyId === e.id;
        return (
          <div key={e.id} className="card" style={{ position: 'relative' }}
            onPointerMove={spotlight.onPointerMove}
            onPointerDown={spotlight.onPointerDown}
            onPointerUp={spotlight.onPointerUp}
            onPointerCancel={spotlight.onPointerCancel}
            onPointerLeave={spotlight.onPointerLeave}>
            {!ended && <MovingBorder duration={7} />}
            <GlowingBorderLayer tone="berry" />
            {/* fx3 批次1：114 ScrollFloat 活动标题随滚动轻微浮动 */}
            <ScrollFloat style={{ fontSize: 16, fontWeight: 700 }}>{e.title}</ScrollFloat>
            {e.description && <p style={{ fontSize: 13.5, color: 'var(--mut)', margin: '6px 0' }}>{e.description}</p>}
            <div style={{ fontSize: 12.5, color: 'var(--mut)' }}>
              {e.event_at ? new Date(e.event_at).toLocaleString() : '时间待定'}
              {e.location ? ` · ${e.location}` : ''}
              {ended ? ' · 已结束' : ''}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--mut)', marginTop: 4, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {/* fx3 批次1：110 CountUp 报名人数入视计数（本页此前未用 NumberTicker） */}
              <span>已报名 <CountUp value={e.signup_count ?? 0} suffix=" 人" /></span>
              {checkedIn && <span style={{ color: '#1c7c4d', fontWeight: 700 }}>已签到</span>}
              {joined && !checkedIn && <span style={{ color: '#2f6fed', fontWeight: 700 }}>已报名</span>}
              {e.my_status === 'cancelled' && <span>已取消报名</span>}
            </div>
            {ended && !joined ? (
              <button className="ghost" disabled style={{ width: 'auto', minHeight: 44, padding: '9px 20px', marginTop: 8, border: '1px solid #dbe2ea', background: '#f3f5f8', color: '#8a97a8' }}>
                已结束
              </button>
            ) : joined ? (
              <button
                className="ghost"
                disabled={busy}
                style={{ width: 'auto', minHeight: 44, padding: '9px 20px', marginTop: 8, border: '1px solid #dbe2ea', background: '#fff', color: '#43536a', display: 'inline-flex', alignItems: 'center', gap: 7 }}
                onClick={() => toggle(e)}>
                {busy ? <><FxLoader variant="ring" size="sm" decorative />处理中…</> : '取消报名'}
              </button>
            ) : (
              <PulsatingButton
                disabled={busy}
                style={{ width: 'auto', minHeight: 44, padding: '9px 20px', marginTop: 8 }}
                onClick={() => toggle(e)}>
                {busy ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><FxLoader variant="ring" size="sm" decorative />处理中…</span> : '报名参加'}
              </PulsatingButton>
            )}
          </div>
        );
      })}
      {showSkeleton && (
        <div role="status" aria-label="活动加载中" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '34px 0 26px', color: 'var(--mut)', fontSize: 13 }}>
          <FxLoader variant="bars" size="lg" decorative />
          <span aria-hidden="true">活动加载中…</span>
        </div>
      )}
      {!loading && loadError && <div className="center"><div className="card">{loadError}</div></div>}
      {!loading && !loadError && list.length === 0 && <div className="center"><div className="card">暂无活动，敬请期待</div></div>}
      <p style={{ textAlign: 'center', color: 'var(--mut)', fontSize: 12.5 }}>活动由管理员发布</p>
    </div>
  );
}
