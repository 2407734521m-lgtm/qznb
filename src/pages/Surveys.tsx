import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import BackButton from '../components/BackButton';
import { useDelayedLoading } from '../components/fx/Skeleton';
import {
  formatSurveyTime,
  isNotLoggedInError,
  kindLabel,
  statusLabel,
  type SurveySummary,
} from '../lib/surveys';
import './Surveys.css';

/** 问卷调查列表：调 list_surveys（契约 487）。只返 open / closed，不返草稿；
// 进行中在前、按创建时间倒序是后端行为，前端不重排、不再过滤。 */
export default function Surveys() {
  const [list, setList] = useState<SurveySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const showSkeleton = useDelayedLoading(loading);
  const [loadError, setLoadError] = useState('');
  const [notLoggedIn, setNotLoggedIn] = useState(false);

  async function load() {
    setLoading(true);
    setLoadError('');
    setNotLoggedIn(false);
    // 注：database.types.ts 尚未收录本批 7 个 RPC（后端 PR #1176 未重新生成，
    // 本机也无 supabase CLI 可跑 types:gen），照仓内既有惯例（PostList /
    // KaiboxDialog 等）用 (supabase as any).rpc 调用，参数与返回值形状以契约为准。
    const { data, error } = await (supabase as any).rpc('list_surveys');
    if (error) {
      if (isNotLoggedInError(error)) {
        setNotLoggedIn(true);
      } else {
        setLoadError('问卷暂时无法加载：' + error.message);
      }
      setList([]);
      setLoading(false);
      return;
    }
    const surveys = (data as { surveys?: unknown } | null)?.surveys;
    setList(Array.isArray(surveys) ? (surveys as SurveySummary[]) : []);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <main className="page survey-page" style={{ paddingBottom: 16 }}>
      <BackButton fallback="/explore" />
      <div className="survey-head">
        <h1>问卷调查</h1>
        <p>参与班级问卷与投票；每人每份限答一次。</p>
      </div>

      {showSkeleton && (
        <div role="status" aria-label="问卷加载中" className="survey-loading">
          问卷加载中…
        </div>
      )}

      {!loading && notLoggedIn && (
        <div className="survey-card survey-empty">
          <strong>问卷调查需要登录后参与</strong>
          <p>登录后可以填写问卷、参与投票，查看已截止问卷的结果公示。</p>
          <Link className="survey-btn survey-btn-primary" to="/home">
            回首页登录
          </Link>
        </div>
      )}

      {!loading && loadError && (
        <div className="survey-card survey-empty">
          <strong>{loadError}</strong>
          <button type="button" className="survey-btn" onClick={() => void load()}>
            重试
          </button>
        </div>
      )}

      {!loading && !loadError && !notLoggedIn && list.length === 0 && (
        <div className="survey-card survey-empty">
          <strong>暂无问卷</strong>
          <p>现在没有进行中或已截止的问卷，管理员发布后会显示在这里。</p>
        </div>
      )}

      {!loading && !loadError && !notLoggedIn && list.length > 0 && (
        <ul className="survey-list">
          {list.map((survey) => (
            <li key={survey.id}>
              <Link className="survey-card survey-item" to={`/surveys/${survey.id}`}>
                <span className="survey-badges">
                  <span className="survey-badge">{kindLabel(survey.kind)}</span>
                  {survey.is_anonymous && <span className="survey-badge">匿名</span>}
                  <span
                    className={
                      'survey-badge' + (survey.status === 'closed' ? ' survey-badge--muted' : ' survey-badge--open')
                    }
                  >
                    {statusLabel(survey.status)}
                  </span>
                  {survey.mine_submitted && <span className="survey-badge survey-badge--done">已提交</span>}
                  {survey.target_count > 0 && (
                    <span className="survey-badge">定向 · {survey.target_count} 人</span>
                  )}
                </span>
                <strong className="survey-item-title">{survey.title}</strong>
                {survey.description && <span className="survey-item-desc">{survey.description}</span>}
                <span className="survey-item-meta">
                  已收到 {survey.response_count} 份
                  {survey.ends_at ? ` · 截止 ${formatSurveyTime(survey.ends_at)}` : ' · 不限截止时间'}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
