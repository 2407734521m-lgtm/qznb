import { useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner'; // 提示收口到全站 Sonner（第 3 批）
import { Link, NavLink, useParams } from 'react-router-dom';
import OptionSheet from '../components/OptionSheet';
import {
  RECRUIT_COMPANY,
  QQ_EMAIL_RE,
  departmentColor,
  describeApplyResultError,
  describeQuotaRequestError,
  formatCloseDeadline,
  getOpenPosition,
  getPositionCounts,
  getRecruitCloseAt,
  isFavoritePositionId,
  isPositionFull,
  isRecruitClosed,
  positionOccupied,
  qqAvatarUrl,
  requestRecruitQuotaCode,
  salaryText,
  setApplicantPin,
  sharePosition,
  submitApplicationChecked,
  submitQuotaRequestChecked,
  toggleFavoritePositionId,
  validateRecruitPhotoFile,
  validateRecruitPin,
  describeApplicantAuthError,
  type RecruitPosition,
} from '../lib/recruit';
import { downscaleImage, makeThumbFile } from '../lib/media';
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

function paragraphs(text: string): string[] {
  return text.split(/\n+/).map(s => s.trim()).filter(Boolean);
}

const QUOTA_COUNT_OPTIONS = ['1', '2', '3', '4', '5'].map(n => ({
  value: n,
  label: `增加 ${n} 人`,
}));

/**
 * 满员职位的扩招申请表单：先向 QQ 邮箱发验证码（与应聘提交共用
 * recruit-verify），验过码才能提交；提交走服务端 recruit-quota，
 * 后台审核通过后该职位名额加上。这里不做应聘、不占名额、不校验 QQ 头像
 * （头像校验是应聘提交那条线的，扩招不碰它）。
 */
function QuotaRequestSection({ position }: { position: RecruitPosition }) {
  const [qqEmail, setQqEmail] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [codeBusy, setCodeBusy] = useState(false);
  const [count, setCount] = useState('1');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  async function onRequestCode() {
    const trimmedEmail = qqEmail.trim();
    if (!QQ_EMAIL_RE.test(trimmedEmail)) { setFormError('QQ 邮箱格式不对，请检查一下。'); return; }
    setFormError('');
    setCodeBusy(true);
    try {
      await requestRecruitQuotaCode(trimmedEmail);
      setCodeSent(true);
      setCode('');
      toast.success('验证码已发送至你的 QQ 邮箱，请留意查收。');
    } catch (err) {
      setFormError(describeQuotaRequestError(err instanceof Error ? err.message : ''));
    } finally {
      setCodeBusy(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const trimmedEmail = qqEmail.trim();
    if (!QQ_EMAIL_RE.test(trimmedEmail)) { setFormError('QQ 邮箱格式不对，请检查一下。'); return; }
    if (!/^\d{6,8}$/.test(code.trim())) { setFormError('请输入邮件中的数字验证码。'); return; }
    setFormError('');
    setSubmitting(true);
    try {
      const result = await submitQuotaRequestChecked({
        positionId: position.id,
        requestedAdditional: Number(count),
        reason: reason.trim(),
        qqEmail: trimmedEmail,
        code: code.trim(),
      });
      if (result.ok) {
        setSubmitted(true);
      } else {
        setFormError(describeQuotaRequestError(result.reason ?? ''));
      }
    } catch (err) {
      setFormError(describeQuotaRequestError(err instanceof Error ? err.message : ''));
    } finally {
      setSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <div className="rj-success" role="status" style={{ marginTop: 24 }}>
        <h2>扩招申请已提交，待审核</h2>
        <p>你的扩招申请已经收到，正在等待审核。审核通过后，「{position.title}」的名额会增加 {count} 人，可以回职位列表查看。</p>
        <p><Link to="/jobs">回职位列表 →</Link></p>
      </div>
    );
  }

  return (
    <form className="rj-form" onSubmit={onSubmit} style={{ marginTop: 24 }}>
      <h2>申请增加名额</h2>
      <p>这个职位已经招满了。如果你觉得这个职位应该多招几个人，可以申请增加名额；后台审核通过后，名额会加上。提交前需要验证你的 QQ 邮箱，防止别人冒用你的邮箱乱申请。</p>
      {formError ? <div className="rj-error" role="alert">{formError}</div> : null}
      <div className="rj-field">
        <label htmlFor="rj-quota-email">QQ 邮箱 <span>*</span></label>
        <input
          id="rj-quota-email"
          type="email"
          value={qqEmail}
          maxLength={254}
          onChange={e => setQqEmail(e.target.value)}
          placeholder="例如：123456@qq.com"
          autoComplete="email"
        />
      </div>
      <div className="rj-field">
        <label htmlFor="rj-quota-code">邮箱验证码 <span>*</span></label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            id="rj-quota-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            maxLength={8}
            onChange={e => setCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 8))}
            placeholder="输入邮件中的数字验证码"
            style={{ flex: 1, minWidth: 0 }}
          />
          <button type="button" className="rj-icon-btn" onClick={() => void onRequestCode()} disabled={codeBusy}>
            {codeBusy ? '发送中…' : codeSent ? '重新发送' : '获取验证码'}
          </button>
        </div>
        {codeSent ? <p className="rj-field-hint">验证码已发送至你的 QQ 邮箱，请留意查收。</p> : null}
      </div>
      <div className="rj-field">
        <label>增加名额 <span>*</span></label>
        <OptionSheet
          title="选择增加人数"
          value={count}
          options={QUOTA_COUNT_OPTIONS}
          onChange={setCount}
          buttonText={`增加 ${count} 人`}
          buttonClassName="rj-filter-btn"
        />
      </div>
      <div className="rj-field">
        <label htmlFor="rj-quota-reason">申请理由</label>
        <textarea
          id="rj-quota-reason"
          value={reason}
          maxLength={500}
          onChange={e => setReason(e.target.value)}
          placeholder="简单说说为什么这个职位需要多招人（可选，500 字以内）…"
        />
      </div>
      <button className="rj-submit" type="submit" disabled={submitting}>
        {submitting ? '正在提交…' : '提交扩招申请'}
      </button>
    </form>
  );
}

export default function JobDetail() {
  const { id } = useParams();
  const positionId = Number(id);
  const [position, setPosition] = useState<RecruitPosition | null>(null);
  const [filled, setFilled] = useState(0);
  const [closeAt, setCloseAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [name, setName] = useState('');
  const [qqEmail, setQqEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [intro, setIntro] = useState('');
  const [experience, setExperience] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [confirmationSent, setConfirmationSent] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [fav, setFav] = useState(false);
  // QQ 头像确认（2026-12-31 起替代邮箱验证码）：填 QQ 邮箱后点“查看头像”，
  // 站里拉取 QQ 头像问“这是你吗？”，点“是，这是我”才能提交；点“不是”重新填。
  // 后端 recruit-apply 的 QQ 头像检查才是 enforcement（没头像直接拒绝提交）。
  const [avatarUrl, setAvatarUrl] = useState('');
  const [avatarEmail, setAvatarEmail] = useState('');
  const [avatarConfirmed, setAvatarConfirmed] = useState(false);
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);
  // 为别人聘请（代填）：打开后多填推荐人 QQ 邮箱 + 名字；代填不用验证码，
  // 直接提交；候选人 QQ 邮箱选填（没有邮箱也可以提交）。
  const [isProxy, setIsProxy] = useState(false);
  const [recommenderEmail, setRecommenderEmail] = useState('');
  const [recommenderName, setRecommenderName] = useState('');
  // 专属代码弹窗（功能 C）：提交成功后弹一次，凭本次验码签发的 token 设代码。
  const [pinPopupOpen, setPinPopupOpen] = useState(false);
  const [pinToken, setPinToken] = useState('');
  const [pinValue, setPinValue] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinSaving, setPinSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!Number.isInteger(positionId) || positionId <= 0) {
        setNotFound(true);
        setLoading(false);
        return;
      }
      try {
        const [pos, counts, close] = await Promise.all([
          getOpenPosition(positionId),
          getPositionCounts(),
          // 关闭时间读不到也不影响详情，按未设置处理。
          getRecruitCloseAt().catch(() => null),
        ]);
        if (!alive) return;
        if (!pos) {
          setNotFound(true);
        } else {
          setPosition(pos);
          setFilled(counts[pos.id] ?? 0);
          setCloseAt(close);
          setFav(isFavoritePositionId(pos.id));
        }
      } catch {
        if (!alive) return;
        setNotFound(true);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [positionId]);


  const holders = position ? (position.holder_names ?? []) : [];
  const isFilled = holders.length > 0;
  // 新增视觉样式仅应用于普通岗位详情页。
  const isStandardPosition = position != null && !/(男优|女优)/.test(position.title);
  const occupied = positionOccupied(filled, holders);
  const full = position != null && isPositionFull(position.quota, filled, holders);
  const closed = isRecruitClosed(closeAt);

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

  function onRecommenderEmailChange(value: string) {
    setRecommenderEmail(value);
  }

  function onToggleProxy(checked: boolean) {
    setIsProxy(checked);
  }

  async function onSavePin() {
    const problem = validateRecruitPin(pinValue.trim());
    if (problem) { setPinError(problem); return; }
    if (!pinToken) { setPinError('验证已过期，请重新获取验证码。'); return; }
    setPinError('');
    setPinSaving(true);
    try {
      await setApplicantPin({ qqEmail: qqEmail.trim(), pin: pinValue.trim(), verifyToken: pinToken });
      setPinPopupOpen(false);
      toast.success('专属代码已保存，以后用 QQ 邮箱 + 代码登录就能查看申请进度。');
    } catch (err) {
      setPinError(describeApplicantAuthError(err instanceof Error ? err.message : ''));
    } finally {
      setPinSaving(false);
    }
  }

  function pickPhoto(f?: File) {
    if (!f) return;
    const problem = validateRecruitPhotoFile(f);
    if (problem) { setFormError(problem); return; }
    setFormError('');
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoFile(f);
    setPhotoPreview(URL.createObjectURL(f));
  }

  function removePhoto() {
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoFile(null);
    setPhotoPreview(null);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!position || submitting || closed || full) return;
    const trimmedName = name.trim();
    const trimmedEmail = qqEmail.trim();
    if (!trimmedName) { setFormError('请填写姓名。'); return; }
    const trimmedRecommenderEmail = recommenderEmail.trim();
    const trimmedRecommenderName = recommenderName.trim();
    if (isProxy) {
      // 代填：候选人邮箱选填，填了才验格式；推荐人邮箱与名字必填。
      if (trimmedEmail !== '' && !QQ_EMAIL_RE.test(trimmedEmail)) { setFormError('候选人 QQ 邮箱格式不对，请检查一下。'); return; }
      if (!QQ_EMAIL_RE.test(trimmedRecommenderEmail)) { setFormError('推荐人 QQ 邮箱格式不对，请检查一下。'); return; }
      if (!trimmedRecommenderName) { setFormError('请填写推荐人姓名。'); return; }
      if (trimmedEmail !== '' && trimmedRecommenderEmail === trimmedEmail) { setFormError('推荐人邮箱不能和候选人邮箱相同。'); return; }
    } else if (!QQ_EMAIL_RE.test(trimmedEmail)) {
      setFormError('QQ 邮箱格式不对，请检查一下。'); return;
    }
    // QQ 头像确认：自己应聘必须先点“查看头像”、确认头像是本人才能提交；
    // 确认只认当前这个邮箱，改了邮箱要重新确认。代填不用确认，直接提交。
    if (!isProxy && !(avatarConfirmed && avatarEmail === trimmedEmail)) {
      setFormError('请先点“查看头像”，确认头像是你本人再提交。');
      return;
    }
    setFormError('');
    setSubmitting(true);
    try {
      // 入职照片：按现有头像流程先压图（≤1280）再生成 128 小图，随申请一起发；
      // 服务端按魔数再验一次类型与大小。压图/小图失败也不拦提交，走无照片提交。
      let photo: File | null = null;
      let photoThumb: File | null = null;
      if (photoFile) {
        try {
          photo = await downscaleImage(photoFile);
          photoThumb = await makeThumbFile(photo, 128);
        } catch {
          // 压图极少失败：失败时用原图继续提交，小图由服务端缺省（列表回落原图）。
          photo = photoFile;
          photoThumb = null;
        }
      }
      const result = await submitApplicationChecked({
        positionId: position.id,
        name: trimmedName,
        qqEmail: trimmedEmail,
        phone: phone.trim(),
        intro: intro.trim(),
        experience: experience.trim(),
        ...(isProxy
          ? {
              isProxy: true,
              recommenderEmail: trimmedRecommenderEmail,
              recommenderName: trimmedRecommenderName,
            }
          : {}),
        photo,
        photoThumb,
      });
      if (result.ok) {
        setConfirmationSent(result.confirmationEmailSent === true);
        setSubmitted(true);
      } else {
        setFormError(describeApplyResultError(result.reason ?? ''));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setFormError(describeApplyResultError(message));
    } finally {
      setSubmitting(false);
    }
  }

  function onToggleFavorite() {
    if (!position) return;
    setFav(toggleFavoritePositionId(position.id));
    toast.success(fav ? '已取消收藏。' : '已收藏这个职位。');
  }

  async function onShare() {
    if (!position) return;
    const result = await sharePosition(position.title, position.id);
    if (result === 'shared') return;
    if (result === 'copied') toast.success('职位链接已复制，可以发给朋友。'); else toast.error('分享失败，请稍后重试。');
  }

  return (
    <div className={`rj-page${isStandardPosition ? " rj-standard-detail-page" : ""}`}>
      <Link className="rj-back" to="/jobs">← 返回职位列表</Link>
      <header className="rj-hero rj-hero--compact">
        <p className="rj-hero-kicker">{RECRUIT_COMPANY} · 招聘中心</p>
        <h1>加入瑞氏，和我们一起做事</h1>
        <nav className="rj-nav" aria-label="招聘导航">
          <NavLink to="/jobs" end>职位列表</NavLink>
          <NavLink to="/jobs/status">查询申请进度</NavLink>
        </nav>
      </header>


      {loading ? (
        <div className="rj-empty">正在加载职位…</div>
      ) : notFound || !position ? (
        <div className="rj-empty">这个职位不存在，或者已经关闭报名了。<br /><Link to="/jobs">回职位列表看看其他职位</Link></div>
      ) : (
        <>
          <section className="rj-detail-summary" aria-label="职位概况">
            <div className="rj-detail-titlebar">
              <div>
                <p className="rj-detail-eyebrow">岗位详情</p>
                <h2>{position.title}</h2>
              </div>
              <span className="rj-salary rj-salary--big">{salaryText(position)}</span>
            </div>
            <div className="rj-detail-meta">
              <span className="rj-chip">
                <span className="rj-dept-dot" style={{ background: departmentColor(position.department) }} aria-hidden="true" />
                {position.department}
              </span>
              {closed
                ? <span className="rj-badge rj-badge--rejected">已结束</span>
                : isFilled && full
                  ? <span className="rj-badge rj-badge--full">已入职</span>
                  : full
                    ? <span className="rj-badge rj-badge--full">已满</span>
                    : <span className="rj-badge rj-badge--open">招聘中</span>}
              {isFilled && full
                ? <span className="rj-quota">已入职：<b>{holders.join("、")}</b></span>
                : <span className="rj-quota">招 <b>{position.quota}</b> 人 · 已招 <b>{occupied}</b> 人</span>}
            </div>
            {!closed && closeAt ? (
              <p className="rj-deadline">报名截止：{formatCloseDeadline(closeAt)}（北京时间）</p>
            ) : null}
            <div className="rj-card-actions rj-detail-actions">
              <button
                type="button"
                className={`rj-icon-btn${fav ? " rj-icon-btn--on" : ""}`}
                aria-pressed={fav}
                onClick={onToggleFavorite}
              >
                <StarIcon filled={fav} />{fav ? "已收藏" : "收藏"}
              </button>
              <button type="button" className="rj-icon-btn" onClick={() => void onShare()}>
                <ShareIcon />分享
              </button>
            </div>
            <div className="rj-highlights" aria-label="职位要点">
              <span>薪资 {salaryText(position)}</span>
              <span>招 {position.quota} 人</span>
              <span>{position.department}</span>
              <span>{closed ? "已结束" : isFilled && full ? "已入职" : full ? "已招满" : "正在招聘"}</span>
            </div>
          </section>

          <section className="rj-section">
            <h2>职位描述</h2>
            {paragraphs(position.description).length > 0
              ? paragraphs(position.description).map((line, i) => <p key={i}>{line}</p>)
              : <p>暂无描述。</p>}
          </section>
          <section className="rj-section">
            <h2>任职要求</h2>
            {paragraphs(position.requirements).length > 0
              ? paragraphs(position.requirements).map((line, i) => <p key={i}>{line}</p>)
              : <p>暂无要求。</p>}
          </section>

          {full ? null : (
            <ol className="rj-steps" aria-label="应聘流程">
              <li className={submitted ? 'rj-step--done' : 'rj-step--current'}><span>1</span>填写资料</li>
              <li className={submitted ? 'rj-step--done' : ''}><span>2</span>提交申请</li>
              <li className={submitted ? 'rj-step--current' : ''}><span>3</span>等待审核</li>
            </ol>
          )}

          {submitted ? (
            <div className="rj-success" role="status" style={{ marginTop: 24 }}>
              <h2>已提交，待审核</h2>
              {isProxy ? (
                <p>已帮 {name.trim()} 提交应聘「{position.title}」的申请，正在等待审核。{qqEmail.trim() ? `审核结果会发到候选人的 QQ 邮箱（${qqEmail.trim()}）通知。` : '候选人没有留 QQ 邮箱，审核结果不会发邮件；需要时管理员会通过推荐人联系。'}</p>
              ) : (
                <p>你的申请已经收到，正在等待审核。审核通过后，我们会发邮件到你的 QQ 邮箱（{qqEmail.trim()}）通知你。</p>
              )}
              {photoPreview ? (
                <p className="rj-photo-done">
                  <img src={photoPreview} alt="已提交的入职照片" />
                  <span>入职照片已随申请提交，审核通过后会设为你的头像。</span>
                </p>
              ) : null}
              {qqEmail.trim() === '' ? null : confirmationSent
                ? <p>确认信已经发到你的 QQ 邮箱，请留意查收。</p>
                : <p>确认信发送失败也没关系，申请已经收到，审核结果仍会发到你的 QQ 邮箱。</p>}
              <p><Link to="/jobs/status">查询申请进度 →</Link></p>
            </div>
          ) : closed ? (
            <div className="rj-closed" role="status" style={{ marginTop: 24 }}>
              招聘已结束，不能再报名了。可以回职位列表看看其他职位，或者在“查询申请进度”里查看已提交申请的审核进度。
            </div>
          ) : isFilled && full ? (
            <>
              <div className="rj-closed" role="status" style={{ marginTop: 24 }}>
                该职位已有任职人员，不再接受应聘申请。
                <br />任职人员：{holders.join('、')}
                <br /><Link to="/jobs">回职位列表看看其他职位</Link>
              </div>
              <QuotaRequestSection position={position} />
            </>
          ) : full ? (
            <>
              <div className="rj-error" role="status" style={{ marginTop: 24 }}>
                这个职位已经招满了，暂时不能再报名。可以回职位列表看看其他正在招聘的职位。
              </div>
              <QuotaRequestSection position={position} />
            </>
          ) : (
            <form className="rj-form" onSubmit={onSubmit}>
              <h2>应聘这个职位</h2>
              <p>带 * 的是必填项。提交后请留意 QQ 邮箱，审核结果会发到你的邮箱。</p>
              {isFilled ? <p>已有任职人员：{holders.join('、')}，还剩 {position.quota - occupied} 个名额。</p> : null}
              {formError ? <div className="rj-error" role="alert">{formError}</div> : null}
              <div className="rj-field">
                <label htmlFor="rj-name">姓名 <span>*</span></label>
                <input id="rj-name" value={name} maxLength={20} onChange={e => setName(e.target.value)} placeholder="你的姓名" autoComplete="name" />
              </div>
              <div className="rj-field">
                <label htmlFor="rj-email">{isProxy ? 'QQ 邮箱（选填）' : <>QQ 邮箱 <span>*</span></>}</label>
                <input id="rj-email" type="email" value={qqEmail} maxLength={254} onChange={e => onEmailChange(e.target.value)} placeholder="例如：123456@qq.com" autoComplete="email" />
                {isProxy
                  ? <p className="rj-field-hint">选填，没有邮箱可以不填；填了邮箱，候选人会收到一封通知邮件（里面有退订链接）。</p>
                  : <p className="rj-field-hint">请使用已设置头像的 QQ 邮箱；没有头像的 QQ 邮箱会被系统自动拒绝。审核通过后，录用通知会发到这个邮箱，请务必填写正确。</p>}
              </div>
              <div className="rj-field">
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
                  <input type="checkbox" checked={isProxy} onChange={e => onToggleProxy(e.target.checked)} />
                  我是帮别人应聘
                </label>
                {isProxy ? <p className="rj-field-hint">帮别人应聘不用验证码，直接提交就行；候选人有邮箱会收到通知邮件（里面有退订链接），没有邮箱也可以直接提交。</p> : null}
              </div>
              {isProxy ? (
                <>
                  <div className="rj-field">
                    <label htmlFor="rj-recommender-email">推荐人 QQ 邮箱 <span>*</span></label>
                    <input id="rj-recommender-email" type="email" value={recommenderEmail} maxLength={254} onChange={e => onRecommenderEmailChange(e.target.value)} placeholder="例如：123456@qq.com" autoComplete="email" />
                    <p className="rj-field-hint">推荐人就是你。24 小时内最多帮别人应聘 3 次。</p>
                  </div>
                  <div className="rj-field">
                    <label htmlFor="rj-recommender-name">推荐人姓名 <span>*</span></label>
                    <input id="rj-recommender-name" value={recommenderName} maxLength={20} onChange={e => setRecommenderName(e.target.value)} placeholder="你的姓名" autoComplete="name" />
                  </div>
                </>
              ) : null}
              {isProxy ? null : (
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
              )}
              <div className="rj-field">
                <label htmlFor="rj-phone">手机号</label>
                <input id="rj-phone" type="tel" value={phone} maxLength={20} onChange={e => setPhone(e.target.value)} placeholder="方便联系你的电话" autoComplete="tel" />
              </div>
              <div className="rj-field">
                <label htmlFor="rj-intro">自我介绍</label>
                <textarea id="rj-intro" value={intro} maxLength={2000} onChange={e => setIntro(e.target.value)} placeholder="简单介绍一下自己…" />
              </div>
              <div className="rj-field">
                <label htmlFor="rj-exp">工作经历</label>
                <textarea id="rj-exp" value={experience} maxLength={2000} onChange={e => setExperience(e.target.value)} placeholder="以前做过什么工作，有什么经验…" />
              </div>
              <div className="rj-field">
                <span className="rj-field-label">入职照片（可选）</span>
                {photoPreview ? (
                  <div className="rj-photo-picked">
                    <img src={photoPreview} alt="入职照片预览" />
                    <button type="button" className="rj-photo-remove" onClick={removePhoto}>换一张</button>
                  </div>
                ) : (
                  <label className="rj-photo-pick" htmlFor="rj-photo">
                    选择照片
                    <input
                      id="rj-photo"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={e => { pickPhoto(e.target.files?.[0]); e.target.value = ''; }}
                    />
                  </label>
                )}
                <p className="rj-field-hint">审核通过后，这张照片会设为你的头像（如果你在站里已有头像，就不换）。仅支持 JPG / PNG / WebP，不超过 2MB。照片只是补充，不能代替 QQ 头像验证：QQ 没设头像仍无法通过。</p>
              </div>
              <button className="rj-submit" type="submit" disabled={submitting}>
                {submitting ? '正在提交…' : '提交应聘申请'}
              </button>
            </form>
          )}
        </>
      )}
      {pinPopupOpen ? (
        <div className="rj-modal-overlay" role="dialog" aria-modal="true" aria-label="设置专属代码" onClick={() => setPinPopupOpen(false)}>
          <div className="rj-modal-card" onClick={e => e.stopPropagation()}>
            <div className="rj-modal-head">
              <h2>给你的账号想一个专属代码</h2>
              <button type="button" className="rj-modal-close" aria-label="关闭" onClick={() => setPinPopupOpen(false)}>×</button>
            </div>
            <p>以后用 QQ 邮箱 + 这个代码就能登录，在“查询申请进度”里看自己的申请、换头像。别用 123456、生日这类好猜的。</p>
            <div className="rj-field">
              <label htmlFor="rj-pin">专属代码</label>
              <input
                id="rj-pin"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={pinValue}
                maxLength={12}
                onChange={e => setPinValue(e.target.value.replace(/[^0-9]/g, '').slice(0, 12))}
                placeholder="6 到 12 位纯数字"
              />
              <p className="rj-field-hint">6 到 12 位纯数字，不能是全相同的数字、连续的数字，也不能是 123456、111111 这类常见弱码。</p>
            </div>
            {pinError ? <div className="rj-error" role="alert">{pinError}</div> : null}
            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button type="button" className="rj-icon-btn" onClick={() => setPinPopupOpen(false)}>以后再说</button>
              <button type="button" className="rj-submit" style={{ flex: 1 }} onClick={() => void onSavePin()} disabled={pinSaving}>
                {pinSaving ? '正在保存…' : '保存代码'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
