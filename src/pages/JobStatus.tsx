import { useState, type FormEvent } from 'react';
import { NavLink } from 'react-router-dom';
import {
  QQ_EMAIL_RE,
  RECRUIT_COMPANY,
  STATUS_LABEL,
  applicationTimelineSteps,
  formatDate,
  formatDateTime,
  myApplications,
  requestRecruitProgressCode,
  type RecruitMyApplication,
} from '../lib/recruit';
import './Jobs.css';

function Timeline({ app }: { app: RecruitMyApplication }) {
  const steps = applicationTimelineSteps(app);
  return (
    <ol className="rj-timeline" aria-label={`${app.position_title}申请进度`}>
      {steps.map(step => (
        <li key={step.key} className={`rj-timeline-step rj-timeline-step--${step.state}`}>
          <span className="rj-timeline-dot" aria-hidden="true" />
          <div className="rj-timeline-body">
            <b>{step.label}</b>
            {step.time ? <small>{step.key === 'interview' ? formatDateTime(step.time) : formatDate(step.time)}</small> : null}
            {step.note ? <small className="rj-status-reason">{step.key === 'interview' ? `说明：${step.note}` : `原因：${step.note}`}</small> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function JobStatus() {
  const [qqEmail, setQqEmail] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [codeRequested, setCodeRequested] = useState(false);
  const [rows, setRows] = useState<RecruitMyApplication[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [searched, setSearched] = useState(false);

  async function onSearch(e: FormEvent) {
    e.preventDefault();
    const trimmed = qqEmail.trim();
    if (!QQ_EMAIL_RE.test(trimmed)) { setErr('QQ 邮箱格式不对，请检查一下。'); return; }
    setErr('');
    setLoading(true);
    try {
      if (!codeRequested) {
        await requestRecruitProgressCode(trimmed);
        setCodeRequested(true);
        setVerificationCode('');
        setRows([]);
        setSearched(false);
        setNotice('如果这个邮箱存在申请记录，验证码已发送至该邮箱；验证码 10 分钟内有效。');
      } else {
        if (!/^\d{8}$/.test(verificationCode.trim())) {
          setErr('请输入邮件中的 8 位数字验证码。');
          return;
        }
        const data = await myApplications(trimmed, verificationCode.trim());
        setRows(data);
        setSearched(true);
        setNotice('');
      }
    } catch {
      setErr(codeRequested ? '验证码错误、已过期或暂时无法查询，请检查后重试。' : '验证码请求失败，请稍后重试。');
    } finally {
      setLoading(false);
    }
  }

  function changeEmail() {
    setCodeRequested(false);
    setVerificationCode('');
    setRows([]);
    setSearched(false);
    setNotice('');
    setErr('');
  }

  return (
    <div className="rj-page rj-status-page">
      <header className="rj-hero rj-hero--compact">
        <p className="rj-hero-kicker">{RECRUIT_COMPANY} · 招聘中心</p>
        <h1>查询申请进度</h1>
        <p className="rj-hero-sub">输入应聘时使用的 QQ 邮箱，完成邮箱验证码验证后即可查看进度。</p>
        <nav className="rj-nav" aria-label="招聘导航">
          <NavLink to="/jobs" end>职位列表</NavLink>
          <NavLink to="/jobs/status" aria-current="page">查询申请进度</NavLink>
        </nav>
      </header>

      <form className="rj-form rj-status-search" onSubmit={onSearch}>
        {err ? <div className="rj-error" role="alert">{err}</div> : null}
        <div className="rj-field">
          <label htmlFor="rj-status-email">QQ 邮箱</label>
          <input
            id="rj-status-email"
            type="email"
            value={qqEmail}
            maxLength={254}
            disabled={codeRequested || loading}
            onChange={e => setQqEmail(e.target.value)}
            placeholder="例如：123456@qq.com"
            autoComplete="email"
          />
        </div>
        {codeRequested ? (
          <>
            <div className="rj-field">
              <label htmlFor="rj-status-code">邮箱验证码</label>
              <input
                id="rj-status-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={verificationCode}
                maxLength={8}
                onChange={e => setVerificationCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 8))}
                placeholder="输入 8 位数字验证码"
              />
            </div>
            {notice ? <p className="rj-field-hint" role="status">{notice}</p> : null}
            <button type="button" className="rj-icon-btn" onClick={changeEmail}>更换邮箱</button>
          </>
        ) : null}
        <button className="rj-submit" type="submit" disabled={loading}>
          {loading ? (codeRequested ? '正在验证…' : '正在发送…') : codeRequested ? '验证并查询' : '发送验证码'}
        </button>
      </form>

      {searched && !loading && (
        <section className="rj-status-results" aria-live="polite">
          <div className="rj-status-results-head">
            <div>
              <h2>查询结果</h2>
              <p>已通过邮箱验证码验证的申请记录与当前进度</p>
            </div>
            <span>{rows.length} 条记录</span>
          </div>
          {rows.length === 0 ? (
            <div className="rj-empty rj-status-empty">
              <strong>暂时没有申请记录</strong>
              <span>请确认邮箱是否与应聘时填写的一致。</span>
            </div>
          ) : (
            rows.map(r => (
              <div className="rj-status-card" key={r.id}>
                <div className="rj-status-head">
                  <div>
                    <span className="rj-status-card-kicker">应聘职位</span>
                    <b>{r.position_title}</b>
                  </div>
                  <span className={`rj-badge rj-badge--${r.status}`}>{STATUS_LABEL[r.status]}</span>
                </div>
                <Timeline app={r} />
                {r.status === 'approved' && (
                  <p className="rj-status-hint">审核已通过，录用通知已发到你的 QQ 邮箱，请留意查收。</p>
                )}
              </div>
            ))
          )}
        </section>
      )}
    </div>
  );
}
