import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useReducedMotion } from 'framer-motion';
import OptionSheet from '../components/OptionSheet';
import ScrollReveal from '../components/fx/ScrollReveal';
import SplitText from '../components/fx/SplitText';
import { SpotlightLayer, useSpotlight } from '../components/fx/Spotlight';
import { toast } from 'sonner'; // 提示收口到全站 Sonner（第 3 批）
import {
  RECRUIT_COMPANY,
  QQ_EMAIL_RE,
  buildTeamRoster,
  departmentColor,
  describePositionRequestError,
  formatCloseDeadline,
  getPositionCounts,
  getRecruitCloseAt,
  isPositionFull,
  isRecruitClosed,
  listOpenPositions,
  loadFavoritePositionIds,
  parseSalaryRange,
  qqAvatarUrl,
  salaryText,
  sharePosition,
  submitPositionRequest,
  toggleFavoritePositionId,
  type RecruitPosition,
} from '../lib/recruit';
import './Jobs.css';

function StarIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
      <path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 16.9l-5.3 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5z" />
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="M8.6 10.7l6.8-4M8.6 13.3l6.8 4" />
    </svg>
  );
}

const DOT_DIGITS: Record<string, readonly string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '10000', '11110', '00001', '00001', '11110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
};

/** 5×7 圆点字形：只用于招聘概览数字，不改变真实数值或统计逻辑。 */
function DotMatrixNumber({ value }: { value: number }) {
  const digits = String(Math.max(0, Math.trunc(value)));
  const circles = Array.from(digits).flatMap((digit: string, digitIndex: number) => {
    const glyph = DOT_DIGITS[digit] ?? DOT_DIGITS['0'];
    return glyph.flatMap((row, rowIndex) =>
      Array.from(row).map((cell, columnIndex) => (
        cell === '1'
          ? <circle
              key={`${digitIndex}-${rowIndex}-${columnIndex}`}
              cx={digitIndex * 6 + columnIndex + 0.5}
              cy={rowIndex + 0.5}
              r={0.36}
            />
          : null
      )),
    );
  });

  return (
    <span className="rj-dot-metric" role="img" aria-label={String(value)}>
      <svg className="rj-dot-matrix" viewBox={`0 0 ${digits.length * 6 - 1} 7`} aria-hidden="true" focusable="false">
        {circles}
      </svg>
    </span>
  );
}

/** 概览数字入场滚动：从 0 滚动到真实值（工单 #58），只改显示动画、不改数值来源。 */
function AnimatedDotStat({ value }: { value: number }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (reduce) { setShown(value); return undefined; }
    let raf = 0;
    const start = performance.now();
    const duration = 750;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      setShown(Math.round(value * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, reduce]);
  return <DotMatrixNumber value={shown} />;
}

/** 申请新增岗位的站内弹窗表单：游客不用登录就能提交，后台审核通过后建岗。 */
function PositionRequestDialog({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [department, setDepartment] = useState('');
  const [salary, setSalary] = useState('');
  const [description, setDescription] = useState('');
  const [qqEmail, setQqEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  // QQ 头像确认（2026-12-31 起替代邮箱验证码，JobDetail 应聘表单同款）：
  // 填 QQ 邮箱后点“查看头像”，站里拉取 QQ 头像问“这是你吗？”，
  // 点“是，这是我”才能提交；点“不是”重新填。
  // 后端 recruit-position-request 的 QQ 头像检查才是 enforcement（没头像直接拒绝提交）。
  const [avatarUrl, setAvatarUrl] = useState('');
  const [avatarEmail, setAvatarEmail] = useState('');
  const [avatarConfirmed, setAvatarConfirmed] = useState(false);
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function onShowAvatar() {
    const targetEmail = qqEmail.trim();
    if (!QQ_EMAIL_RE.test(targetEmail)) {
      setFormError('QQ 邮箱格式不对，请检查一下。');
      return;
    }
    setFormError('');
    setAvatarUrl(qqAvatarUrl(targetEmail));
    setAvatarEmail(targetEmail);
    setAvatarConfirmed(false);
    setAvatarLoadFailed(false);
  }

  function resetAvatarState() {
    setAvatarUrl('');
    setAvatarEmail('');
    setAvatarConfirmed(false);
    setAvatarLoadFailed(false);
  }

  function onEmailChange(value: string) {
    setQqEmail(value);
    // 邮箱改了，之前确认的头像就作废了：收回头像确认，让用户按新邮箱重新查看。
    if (value.trim() !== avatarEmail) resetAvatarState();
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const trimmedTitle = title.trim();
    const trimmedEmail = qqEmail.trim();
    if (!trimmedTitle) { setFormError('请填写岗位名称。'); return; }
    if (!QQ_EMAIL_RE.test(trimmedEmail)) { setFormError('QQ 邮箱格式不对，请检查一下。'); return; }
    const parsed = parseSalaryRange(salary);
    if (parsed === null) { setFormError('薪资范围格式不对，例如 6000–9000。'); return; }
    const dept = department.trim();
    if (dept.length > 20) { setFormError('部门名称不对（20 字以内）。'); return; }
    // QQ 头像确认：必须先点“查看头像”、确认头像是本人才能提交。
    if (!(avatarConfirmed && avatarEmail === trimmedEmail)) {
      setFormError('请先点“查看头像”，确认头像是你本人再提交。');
      return;
    }
    setFormError('');
    setSubmitting(true);
    try {
      await submitPositionRequest({
        title: trimmedTitle,
        department: dept === '' ? '综合' : dept,
        salaryMin: parsed.min,
        salaryMax: parsed.max,
        description: description.trim(),
        qqEmail: trimmedEmail,
      });
      setSubmitted(true);
    } catch (err) {
      setFormError(describePositionRequestError(err instanceof Error ? err.message : ''));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rj-modal-overlay" role="dialog" aria-modal="true" aria-label="申请新增岗位" onClick={onClose}>
      <div className="rj-modal-card" onClick={e => e.stopPropagation()}>
        <div className="rj-modal-head">
          <h2>申请新增岗位</h2>
          <button type="button" className="rj-modal-close" aria-label="关闭" onClick={onClose}>×</button>
        </div>
        {submitted ? (
          <div className="rj-success" role="status" style={{ marginTop: 12 }}>
            <h2>已提交，待审核</h2>
            <p>你的新增岗位申请已经收到，正在等待审核。审核通过后，这个岗位会出现在职位列表里。</p>
            <p><button type="button" className="rj-submit" onClick={onClose}>好的</button></p>
          </div>
        ) : (
          <>
            <p>没有你想应聘的职位？填一下想加的岗位，管理员审核通过后就会加到列表里。带 * 的是必填项。</p>
            <form className="rj-form" onSubmit={onSubmit}>
              {formError ? <div className="rj-error" role="alert">{formError}</div> : null}
              <div className="rj-field">
                <label htmlFor="rj-req-title">岗位名称 <span>*</span></label>
                <input id="rj-req-title" value={title} maxLength={30} onChange={e => setTitle(e.target.value)} placeholder="例如：摄影助理" autoComplete="off" />
              </div>
              <div className="rj-field">
                <label htmlFor="rj-req-dept">部门</label>
                <input id="rj-req-dept" value={department} maxLength={20} onChange={e => setDepartment(e.target.value)} placeholder="例如：技术，留空为综合" autoComplete="off" />
              </div>
              <div className="rj-field">
                <label htmlFor="rj-req-salary">薪资范围</label>
                <input id="rj-req-salary" value={salary} maxLength={30} onChange={e => setSalary(e.target.value)} placeholder="例如：6000–9000，留空为面议" autoComplete="off" />
              </div>
              <div className="rj-field">
                <label htmlFor="rj-req-desc">岗位描述</label>
                <textarea id="rj-req-desc" value={description} maxLength={2000} onChange={e => setDescription(e.target.value)} placeholder="这个岗位主要做什么…" />
              </div>
              <div className="rj-field">
                <label htmlFor="rj-req-email">QQ 邮箱 <span>*</span></label>
                <input id="rj-req-email" type="email" value={qqEmail} maxLength={254} onChange={e => onEmailChange(e.target.value)} placeholder="例如：123456@qq.com" autoComplete="email" />
                <p className="rj-field-hint">请使用已设置头像的 QQ 邮箱；没有头像的 QQ 邮箱会被系统自动拒绝。审核通过后，这个岗位会直接出现在列表里；有问题时管理员会通过这个邮箱联系你。</p>
              </div>
              <div className="rj-field">
                <span className="rj-field-label">确认头像 <span>*</span></span>
                <p className="rj-field-hint">不用收验证码，确认头像是你本人就能提交。</p>
                {!avatarUrl ? (
                  <button type="button" className="rj-icon-btn" onClick={onShowAvatar}>
                    查看头像
                  </button>
                ) : (
                  <>
                    <div className="rj-photo-picked">
                      <img
                        src={avatarUrl}
                        alt="QQ 头像"
                        onError={() => setAvatarLoadFailed(true)}
                      />
                      <span>这是你吗？</span>
                    </div>
                    {avatarLoadFailed ? (
                      <>
                        <p className="rj-field-hint">头像加载不出来，请检查 QQ 号是否正确，也可以重新填写邮箱再查看。</p>
                        <button type="button" className="rj-icon-btn" onClick={onShowAvatar}>重新查看头像</button>
                      </>
                    ) : avatarConfirmed && avatarEmail === qqEmail.trim() ? (
                      <>
                        <p className="rj-field-hint">已确认是本人，可以提交了。</p>
                        <button type="button" className="rj-icon-btn" onClick={resetAvatarState}>重新确认</button>
                      </>
                    ) : (
                      <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                        <button type="button" className="rj-submit" style={{ flex: 1 }} onClick={() => setAvatarConfirmed(true)}>是，这是我</button>
                        <button type="button" className="rj-icon-btn" onClick={resetAvatarState}>不是，重新填</button>
                      </div>
                    )}
                  </>
                )}
              </div>
              <button className="rj-submit" type="submit" disabled={submitting}>
                {submitting ? '正在提交…' : '提交申请'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

export default function Jobs() {
  const navigate = useNavigate();
  const [positions, setPositions] = useState<RecruitPosition[]>([]);
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [closeAt, setCloseAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [department, setDepartment] = useState('all');
  const [favorites, setFavorites] = useState<number[]>(() => loadFavoritePositionIds());
  const [favOnly, setFavOnly] = useState(false);
  const hasActiveFilters = query.trim().length > 0 || department !== 'all' || favOnly;
  function clearFilters() {
    setQuery('');
    setDepartment('all');
    setFavOnly(false);
  }
  // 现任团队：从页面已加载的职位 holder_names 实时拼，不再用静态名单。
  // 每个有任职人的职位按职位顺序出 {role: 职位名，name: 任职人}，同一职位
  // 多人按 holder_names 顺序。没人时整个栏目隐藏；重新招人后自动出现。
  // 以库为准：静态名单里没有对应职位的那几个人（苟龙翔、何皓然、米乔睿、
  // 袁梓航）只在被实际聘为某职位后才出现，不另建名单留住他们。
  const teamRoster = useMemo(
    () => buildTeamRoster(positions),
    [positions],
  );
  const [reqOpen, setReqOpen] = useState(false);
  // 职位卡光晕跟随（工单 #58，React Bits SpotlightCard 思路，站内 fx 已有组件）：
  // 一个绑定复用到全部卡片，rAF 节流直写 CSS 变量，不触发 React 重渲染。
  const spotlight = useSpotlight();

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [list, filled, close] = await Promise.all([
          listOpenPositions(),
          getPositionCounts(),
          // 关闭时间读不到也不影响列表，按未设置处理。
          getRecruitCloseAt().catch(() => null),
        ]);
        if (!alive) return;
        setPositions(list);
        setCounts(filled);
        setCloseAt(close);
        setErr('');
      } catch (e) {
        if (!alive) return;
        setErr(e instanceof Error ? e.message : '职位列表读取失败，请稍后重试。');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);


  const departments = useMemo(
    () => Array.from(new Set(positions.map(p => p.department))).sort((a, b) => a.localeCompare(b, 'zh-CN')),
    [positions],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return positions.filter(p => {
      if (department !== 'all' && p.department !== department) return false;
      if (favOnly && !favorites.includes(p.id)) return false;
      if (!q) return true;
      return [p.title, p.department, p.description, p.requirements].join(' ').toLowerCase().includes(q);
    });
  }, [positions, query, department, favOnly, favorites]);

  const fullIds = useMemo(() => {
    const set = new Set<number>();
    for (const p of positions) {
      if (isPositionFull(p.quota, counts[p.id] ?? 0)) set.add(p.id);
    }
    return set;
  }, [positions, counts]);

  const closed = isRecruitClosed(closeAt);

  // 只统计仍有名额的职位（已占 < 名额；已占是已通过与任职按人名去重后的人数）。
  const openCount = useMemo(
    () => closed ? 0 : positions.filter(p =>
      !isPositionFull(p.quota, counts[p.id] ?? 0)
    ).length,
    [positions, counts, closed],
  );
  const openVisibleCount = useMemo(
    () => closed ? 0 : visible.filter(p =>
      !isPositionFull(p.quota, counts[p.id] ?? 0)
    ).length,
    [visible, counts, closed],
  );
  const orderedVisible = useMemo(
    () => [...visible].sort((a, b) => {
      const aAvailable = !closed && !isPositionFull(a.quota, counts[a.id] ?? 0);
      const bAvailable = !closed && !isPositionFull(b.quota, counts[b.id] ?? 0);
      return Number(bAvailable) - Number(aAvailable);
    }),
    [visible, counts, closed],
  );


  function onToggleFavorite(id: number) {
    const nowFav = toggleFavoritePositionId(id);
    setFavorites(loadFavoritePositionIds());
    toast.success(nowFav ? '已收藏这个职位。' : '已取消收藏。');
  }

  async function onShare(p: RecruitPosition) {
    const result = await sharePosition(p.title, p.id);
    if (result === 'shared') return;
    if (result === 'copied') toast.success('职位链接已复制，可以发给朋友。'); else toast.error('分享失败，请稍后重试。');
  }

  return (
    <div className="rj-page rj-jobs-page">
      <header className="rj-hero rj-jobs-hero">
        <div className="rj-jobs-hero-top">
          <p className="rj-hero-kicker">{RECRUIT_COMPANY} · 招聘中心</p>
        </div>
        <div className="rj-jobs-hero-main">
          <h1><SplitText text="指尖相触，心意相通——瑞氏集团，职等你来" /></h1>
          <p className="rj-hero-sub">选一个适合你的职位，填好资料就能应聘。审核通过后，我们会发邮件到你的 QQ 邮箱通知你。</p>
        </div>
        {loading ? null : (
          <div className="rj-jobs-stats" aria-label="招聘概况">
            <div><strong><AnimatedDotStat value={openCount} /></strong><span>正在招聘</span></div>
            <div><strong><AnimatedDotStat value={departments.length} /></strong><span>招聘部门</span></div>
            <div><strong><AnimatedDotStat value={positions.length} /></strong><span>可查看岗位</span></div>
          </div>
        )}
        <nav className="rj-nav" aria-label="招聘导航">
          <NavLink to="/jobs" end aria-current="page">职位列表</NavLink>
          <NavLink to="/jobs/status">查询申请进度</NavLink>
        </nav>
        {closed ? null : (
          <div className="rj-hero-actions">
            <button type="button" className="rj-request-btn" onClick={() => setReqOpen(true)}>+ 申请新增岗位</button>
            <span className="rj-request-hint">没有你想应聘的职位？申请加一个，审核通过后就会出现在列表里。</span>
          </div>
        )}
        {/* 应聘流程条（工单 #58）：文案与详情页三步一致，只做列表页的视觉前置，不新增功能。 */}
        <ol className="rj-steps rj-jobs-steps" aria-label="应聘流程">
          <li><span>1</span>填写资料</li>
          <li><span>2</span>提交申请</li>
          <li><span>3</span>等待审核</li>
        </ol>
      </header>

      {err ? <div className="rj-error" role="alert">职位列表读取失败，请刷新重试。</div> : null}
      {loading ? null : closed ? (
        <div className="rj-closed" role="status">
          招聘已结束，不再接受新申请。已经提交的申请照常审核，可在“查询申请进度”里查看进度。
        </div>
      ) : closeAt ? (
        <p className="rj-deadline">报名截止：{formatCloseDeadline(closeAt)}（北京时间）</p>
      ) : null}

      <div className="rj-toolbar rj-jobs-toolbar">
        <input
          className="rj-search"
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="搜索职位、部门或要求…"
          aria-label="搜索职位"
        />
        <OptionSheet
          title="选择部门"
          value={department}
          options={[
            { value: 'all', label: '全部部门' },
            ...departments.map(d => ({ value: d, label: d })),
          ]}
          onChange={setDepartment}
          buttonText={department === 'all' ? '全部部门' : department}
          buttonClassName="rj-filter-btn"
        />
        <button
          type="button"
          className={`rj-filter-btn rj-fav-toggle${favOnly ? ' rj-fav-toggle--on' : ''}`}
          aria-pressed={favOnly}
          onClick={() => setFavOnly(v => !v)}
        >
          <StarIcon filled={favOnly} /> 只看收藏
        </button>
      </div>

      {hasActiveFilters ? (
        <div className="rj-active-filters" aria-label="当前筛选条件">
          <span className="rj-active-label">筛选中</span>
          {query.trim() ? <span className="rj-filter-chip">关键词：{query.trim()}</span> : null}
          {department !== 'all' ? <span className="rj-filter-chip">{department}</span> : null}
          {favOnly ? <span className="rj-filter-chip">只看收藏</span> : null}
          <button type="button" onClick={clearFilters}>清除全部</button>
        </div>
      ) : null}

      {loading ? (
        <div className="rj-empty">正在加载职位…</div>
      ) : visible.length === 0 ? (
        <div className="rj-empty">
          <span className="rj-empty-title">
            {positions.length === 0
              ? '目前没有正在招聘的职位'
              : favOnly && favorites.length === 0
                ? '你还没有收藏职位'
                : '没有找到符合条件的职位'}
          </span>
          <span className="rj-empty-description">
            {positions.length === 0
              ? '请过段时间再来看看。'
              : favOnly && favorites.length === 0
                ? '在岗位卡片上点星标，收藏后就能在这里集中查看。'
                : '试试调整关键词或部门筛选。'}
          </span>
          {hasActiveFilters ? (
            <button type="button" className="rj-empty-reset" onClick={clearFilters}>清除筛选条件</button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="rj-results-head">
            <div><h2>招聘职位</h2><p>{closed ? "本轮招聘已结束" : `当前筛选下有 ${openVisibleCount} 个岗位开放申请`}</p></div>
            <span>{visible.length} 个职位</span>
          </div>
          <div className="rj-list">
            {orderedVisible.map((p, i) => {
              const holders = p.holder_names ?? [];
              const taken = holders.length > 0;
              const occupied = counts[p.id] ?? 0;
              const full = fullIds.has(p.id);
              const fav = favorites.includes(p.id);
              return (
                <article
                  key={p.id}
                  className={`rj-card rj-card--enter rj-card--clickable${full || closed ? ' rj-card--full' : ''}`}
                  style={{ animationDelay: `${Math.min(i, 8) * 45}ms` }}
                  aria-label={`${p.title}，${closed ? '招聘已结束' : taken && full ? `已入职：${holders.join('、')}` : full ? '已招满' : `招${p.quota}人，已招${occupied}人`}`}
                  onPointerMove={spotlight.onPointerMove}
                  onPointerDown={spotlight.onPointerDown}
                  onPointerUp={spotlight.onPointerUp}
                  onPointerCancel={spotlight.onPointerCancel}
                  onPointerLeave={spotlight.onPointerLeave}
                  onClick={(e) => {
                    // 点卡片空白处直接进详情；收藏/分享/标题/按钮本身已有自己的行为，不重复触发。
                    if ((e.target as HTMLElement).closest('button, a')) return;
                    navigate(`/jobs/${p.id}`);
                  }}
                >
                  <SpotlightLayer tone="berry" />
                  <div className="rj-card-top">
                    <h2><Link to={`/jobs/${p.id}`}>{p.title}</Link></h2>
                    <span className="rj-salary">{salaryText(p)}</span>
                  </div>
                  <div className="rj-meta">
                    <span className="rj-chip">
                      <span className="rj-dept-dot" style={{ background: departmentColor(p.department) }} aria-hidden="true" />
                      {p.department}
                    </span>
                    {closed
                      ? <span className="rj-badge rj-badge--rejected">已结束</span>
                      : taken && full
                        ? <span className="rj-badge rj-badge--full">已入职</span>
                        : full
                          ? <span className="rj-badge rj-badge--full">已满</span>
                          : <span className="rj-badge rj-badge--open">招聘中</span>}
                  </div>
                  <p className="rj-desc">{p.description}</p>
                  {taken ? <p className="rj-filled">已入职：{holders.join('、')}</p> : null}
                  <div className="rj-card-foot">
                    {taken && full ? null : <span className="rj-quota">招 <b>{p.quota}</b> 人 · 已招 <b>{occupied}</b> 人</span>}
                    <span className="rj-card-actions">
                      <button
                        type="button"
                        className={`rj-icon-btn${fav ? ' rj-icon-btn--on' : ''}`}
                        aria-pressed={fav}
                        aria-label={fav ? `取消收藏${p.title}` : `收藏${p.title}`}
                        onClick={() => onToggleFavorite(p.id)}
                      >
                        <StarIcon filled={fav} />{fav ? '已收藏' : '收藏'}
                      </button>
                      <button
                        type="button"
                        className="rj-icon-btn"
                        aria-label={`分享${p.title}`}
                        onClick={() => void onShare(p)}
                      >
                        <ShareIcon />分享
                      </button>
                      {taken && full
                        ? <Link className="rj-cta--full" to={`/jobs/${p.id}`}>已满员，可申请扩招 →</Link>
                        : <Link className={closed || full ? 'rj-cta--full' : 'rj-cta'} to={`/jobs/${p.id}`}>
                          {closed ? '招聘已结束' : full ? '已招满，可申请扩招 →' : '查看并应聘 →'}
                        </Link>}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {teamRoster.length > 0 ? (
        <section className="rj-team" aria-label="现任团队">
          <h2>现任团队</h2>
          <p className="rj-team-sub">瑞氏集团的现任团队成员。</p>
          <div className="rj-team-grid">
            {teamRoster.map((m, i) => (
              <ScrollReveal key={`${m.role}-${m.name}`} delay={(i % 3) * 0.06} className="rj-team-reveal">
                <div className="rj-team-card">
                  <span className="rj-team-avatar" aria-hidden="true">{m.name.slice(0, 1)}</span>
                  <span className="rj-team-info">
                    <span className="rj-team-role">{m.role}</span>
                    <span className="rj-team-name">{m.name}</span>
                  </span>
                </div>
              </ScrollReveal>
            ))}
          </div>
        </section>
      ) : null}
      {reqOpen ? <PositionRequestDialog onClose={() => setReqOpen(false)} /> : null}
    </div>
  );
}
