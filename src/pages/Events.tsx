import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import BackButton from '../components/BackButton';
import { confirmDialog, alertDialog } from '../lib/dialog';
import { useDelayedLoading } from '../components/fx/Skeleton';
import FreeFxLoader from '../components/fx6/loaders/FreeFxLoaders';
import BoxReveal from '../components/fx3/BoxReveal';
import ScrollFloat from '../components/fx3/ScrollFloat';
import CountUp from '../components/fx3/CountUp';
import AnimatedSubscribeButton from '../components/fx4/AnimatedSubscribeButton';
import TearTicket from '../components/fx4/TearTicket';
import ScrollExpand from '../components/fx4/ScrollExpand';
import { pickEventCoverUrl } from '../components/fx4/fx4FlowHelpers';
import { ticketStatusLabel } from '../components/fx4/fx4CardHelpers';
import MovingBorder from '../components/fx/MovingBorder';
import { GlowingBorderLayer } from '../components/fx/GlowingEffect';
import { useSpotlight } from '../components/fx/Spotlight';
import AnimatedBeam, { nextUpcomingLabel } from '../components/fx/AnimatedBeam';
import ProgressRingPro from '../components/fx5/ProgressRingPro';
import { pickEventCapacity, isEventFull } from '../components/fx5/fx5ProHelpers';
import GlassCard from '../components/glass/GlassCard';

/** 班级活动：查看 + 报名（数据走 list_events_with_signups，只回人数与本人状态） */
export default function Events() {
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const showSkeleton = useDelayedLoading(loading);
  const [loadError, setLoadError] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const spotlight = useSpotlight();
  // 工单 #55 第 9 批 488：活动页挂问卷入口——只有进行中的问卷时才显示，
  // 没有就不显示，不加假入口。只读 list_surveys 的聚合字段，不读提交人。
  const [openSurveyCount, setOpenSurveyCount] = useState(0);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const { data, error } = await (supabase as any).rpc('list_surveys');
        if (!alive || error) return;
        const surveys = (data as { surveys?: unknown } | null)?.surveys;
        const open = Array.isArray(surveys)
          ? (surveys as Array<{ status?: string }>).filter((s) => s.status === 'open').length
          : 0;
        setOpenSurveyCount(open);
      } catch {
        // 问卷读不到不影响活动页本身，入口静默不显示。
      }
    })();
    return () => { alive = false; };
  }, []);

  async function load() {
    // F4：重试入口复用 load()，开头先置 loading 以显示骨架、清掉旧报错卡。
    setLoading(true);
    const { data, error } = await supabase.rpc('list_events_with_signups');
    // 查询失败不要显示“暂无活动”空态，那会误导用户以为没有活动（审计 FIX-3-3）。
    if (error) { setLoadError('活动暂时无法加载：' + error.message); setLoading(false); return; }
    setLoadError('');
    setList(Array.isArray(data) ? data : []);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  function friendly(msg: string) {
    if (msg.includes('event full')) return '这个活动名额已满，不能再报名了';
    if (msg.includes('event ended')) return '活动已结束，不能再报名了';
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
    <div className="page kb2 kb2-events" style={{ paddingBottom: 16 }}>
      <BackButton fallback="/explore" />
      {/* fx3 批次1：128 BoxReveal 色块揭字作横幅标题（原 HyperText 换此，避免双效果叠加） */}
      <div className="hero"><h1><BoxReveal text="班级活动" /></h1><p>聚 会 · 出 游 · 纪 念 日</p></div>
      {/* 效果第二轮批次3 P5：光束连接流程条（纯信息不可点，第三节点下显示最近一期未结束活动日期） */}
      <AnimatedBeam upcomingLabel={nextUpcomingLabel(list, Date.now())} />
      {openSurveyCount > 0 && (
        <Link
          to="/surveys"
          className="card"
          style={{ display: 'block', textDecoration: 'none', color: 'inherit', marginBottom: 12 }}
        >
          <div style={{ fontSize: 15, fontWeight: 700 }}>问卷调查进行中（{openSurveyCount} 项）</div>
          <div style={{ fontSize: 13, color: 'var(--mut)', marginTop: 4 }}>
            有正在进行的班级问卷或投票，去参与 →
          </div>
        </Link>
      )}
      {list.map(e => {
        const joined = e.my_status === 'registered';
        const checkedIn = joined && !!e.my_checked_in_at;
        // 已结束按有效结束时间判定（ends_at 为空的旧活动回落到 event_at）；
        // ends_at 列随迁移上线，迁移前为 undefined。
        const endAt = e.ends_at ?? e.event_at;
        const ended = !!endAt && new Date(endAt).getTime() < Date.now();
        const busy = busyId === e.id;
        // fx5 456：名额来自活动 capacity 字段（list_events_with_signups 回字段，零新增请求）；
        // 为空/0 时回退原数字展示。满员且本人未报名时报名按钮置灰「已满员」。
        const capacity = pickEventCapacity(e);
        const full = !joined && isEventFull(e.signup_count ?? 0, capacity);
        // LiquidGlass 第二批：活动卡换成 GlassCard（只换卡片呈现，报名/计数/票券逻辑不动）。
        return (
          <GlassCard key={e.id} className="card" style={{ position: 'relative' }}
            onPointerMove={spotlight.onPointerMove}
            onPointerDown={spotlight.onPointerDown}
            onPointerUp={spotlight.onPointerUp}
            onPointerCancel={spotlight.onPointerCancel}
            onPointerLeave={spotlight.onPointerLeave}>
            {!ended && <MovingBorder duration={7} />}
            <GlowingBorderLayer tone="berry" />
            {/* fx4 批次4：221 ScrollExpand 卡图滚动展开（当前 RPC 无图字段走渐变占位，
                未来回 cover_url 等字段自动用图；128/110/280/312 与报名逻辑零改动） */}
            <ScrollExpand coverUrl={pickEventCoverUrl(e)} title={e.title} eventAt={e.event_at} seed={e.id} ended={ended} />
            {/* fx3 批次1：114 ScrollFloat 活动标题随滚动轻微浮动 */}
            <ScrollFloat style={{ fontSize: 16, fontWeight: 700 }}>{e.title}</ScrollFloat>
            {e.description && <p style={{ fontSize: 13.5, color: 'var(--mut)', margin: '6px 0' }}>{e.description}</p>}
            <div style={{ fontSize: 12.5, color: 'var(--mut)' }}>
              {e.event_at ? new Date(e.event_at).toLocaleString() : '时间待定'}
              {e.ends_at ? ` ～ ${new Date(e.ends_at).toLocaleString()}` : ''}
              {e.location ? ` · ${e.location}` : ''}
              {ended ? ' · 已结束' : ''}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--mut)', marginTop: 4, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {/* fx5 456 ProgressRingPro：有名额时高级进度环（渐变+光点+滚动数字+满员变色，
                  原数字信息保留在环侧文案）；无名额回退 fx3 110 CountUp 原展示 */}
              {capacity != null ? (
                <ProgressRingPro value={e.signup_count ?? 0} capacity={capacity} />
              ) : (
                <span>已报名 <CountUp value={e.signup_count ?? 0} suffix=" 人" /></span>
              )}
              {checkedIn && <span style={{ color: '#1c7c4d', fontWeight: 700 }}>已签到</span>}
              {joined && !checkedIn && <span style={{ color: '#2f6fed', fontWeight: 700 }}>已报名</span>}
              {e.my_status === 'cancelled' && <span>已取消报名</span>}
            </div>
            {ended && !joined ? (
              <button className="ghost" disabled style={{ width: 'auto', minHeight: 44, padding: '9px 20px', marginTop: 8, border: '1px solid #dbe2ea', background: '#f3f5f8', color: '#8a97a8' }}>
                已结束
              </button>
            ) : full ? (
              <button className="ghost" disabled style={{ width: 'auto', minHeight: 44, padding: '9px 20px', marginTop: 8, border: '1px solid #dbe2ea', background: '#f3f5f8', color: '#8a97a8' }}>
                已满员
              </button>
            ) : (
              /* fx4 批次1：280 订阅按钮 morph（报名/取消仍走原 toggle，RPC 零改动） */
              <AnimatedSubscribeButton joined={joined} busy={busy} checkedIn={checkedIn} onClick={() => toggle(e)} />
            )}
            {/* fx4 批次1：312 撕票——已报名才展示票券，只用活动已有数据 */}
            {joined && (
              <TearTicket
                title={e.title}
                timeLabel={e.event_at ? new Date(e.event_at).toLocaleString() : '时间待定'}
                locationLabel={e.location}
                holderLabel="我"
                statusLabel={ticketStatusLabel(checkedIn, ended)}
              />
            )}
          </GlassCard>
        );
      })}
      {showSkeleton && (
        <div role="status" aria-label="活动加载中" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '34px 0 26px', color: 'var(--mut)', fontSize: 13 }}>
          <FreeFxLoader variant="square-flip" size="lg" decorative />
          <span aria-hidden="true">活动加载中…</span>
        </div>
      )}
      {!loading && loadError && <div className="center"><div className="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}><span>{loadError}</span><button className="ghost" onClick={() => void load()}>重试</button></div></div>}
      {!loading && !loadError && list.length === 0 && <div className="center"><div className="card">暂无活动，敬请期待</div></div>}
      <p style={{ textAlign: 'center', color: 'var(--mut)', fontSize: 12.5 }}>活动由管理员发布</p>
    </div>
  );
}
