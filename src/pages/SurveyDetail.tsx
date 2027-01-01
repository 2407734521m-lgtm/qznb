import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Model } from 'survey-core';
import { Survey } from 'survey-react-ui';
import 'survey-core/survey-core.css';
import 'survey-core/i18n/simplified-chinese';
import { supabase } from '../lib/supabase';
import BackButton from '../components/BackButton';
import { useDelayedLoading } from '../components/fx/Skeleton';
import {
  firstMissingQuestion,
  formatSurveyTime,
  friendlySubmitError,
  isNotLoggedInError,
  isResultsNotPublishedError,
  kindLabel,
  rpcErrorMessage,
  statusLabel,
  surveyJsDataToAnswers,
  toSurveyJsJson,
  type SurveyDetail,
  type SurveyResults,
} from '../lib/surveys';
import './Surveys.css';

type Tab = 'fill' | 'results';

// ---------------------------------------------------------------------------
// 填答：SurveyJS Form Library（surveyjs/survey-library，MIT）渲染。
// 本站问题 JSON 经 toSurveyJsJson 转模型 JSON（一题一页、跳转走 triggers、
// 提交前预览已答的题）；完成时在 onCompleting 里先补齐跳转跳过的题
// （后端要求全部题目必填），再调 submit_survey_response 提交。
// ---------------------------------------------------------------------------

function SurveyJsFill({
  survey,
  onSubmitted,
  onNotLoggedIn,
}: {
  survey: SurveyDetail;
  onSubmitted: () => void;
  onNotLoggedIn: () => void;
}) {
  const [submitError, setSubmitError] = useState('');
  const model = useMemo(() => {
    const next = new Model(toSurveyJsJson(survey.questions));
    next.locale = 'zh-cn';
    next.onCompleting.add(async (sender, options) => {
      const answers = surveyJsDataToAnswers(sender.data, survey.questions);
      const missing = firstMissingQuestion(survey.questions, answers);
      if (missing) {
        // 跳转跳过的题后端仍要求必填：拦住提交，标出第一道缺题并跳过去。
        options.allowComplete = false;
        sender.validate(true, true);
        return;
      }
      const { error } = await (supabase as any).rpc('submit_survey_response', {
        p_survey_id: survey.id,
        p_answers: answers,
      });
      if (error) {
        options.allowComplete = false;
        if (isNotLoggedInError(error)) {
          onNotLoggedIn();
          return;
        }
        setSubmitError(friendlySubmitError(rpcErrorMessage(error)));
        return;
      }
      onSubmitted();
    });
    return next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [survey.id]);
  return (
    <div className="survey-fill">
      {submitError && (
        <p className="survey-error" role="alert">
          {submitError}
        </p>
      )}
      <Survey model={model} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 结果公示：只画聚合（计数 / 均分 / 平均名次 / 作答数），不显提交人、
// 不显填空原文（契约 490）。
// ---------------------------------------------------------------------------

function ResultsView({ results }: { results: SurveyResults }) {
  return (
    <div>
      <p className="survey-results-total">
        共收到 {results.total_responses} 份{results.kind === 'vote' ? '投票' : '问卷'}
        {results.status === 'closed' ? '（已截止）' : '（进行中）'}
      </p>
      {results.questions.map((question) => (
        <section key={question.id} className="survey-card survey-result-q" aria-label={question.prompt}>
          <h3>{question.prompt}</h3>
          {(question.type === 'single' || question.type === 'multiple') && (
            <ul className="survey-dist">
              {(question.distribution ?? []).map((item) => {
                const count = item.count ?? 0;
                const total = Math.max(question.total, 1);
                const percent = Math.round((count / total) * 100);
                return (
                  <li key={item.option ?? ''}>
                    <span className="survey-dist-label">{item.option}</span>
                    <span className="survey-dist-bar" aria-hidden="true">
                      <span style={{ width: `${percent}%` }} />
                    </span>
                    <span className="survey-dist-count">
                      {count} 票 · {percent}%
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {question.type === 'rating' && (
            <div>
              <p className="survey-average">
                平均分 {typeof question.average === 'number' ? question.average.toFixed(2) : '—'}
              </p>
              <ul className="survey-dist">
                {(question.distribution ?? [])
                  .slice()
                  .sort((a, b) => (a.value ?? 0) - (b.value ?? 0))
                  .map((item) => {
                    const count = item.count ?? 0;
                    const total = Math.max(question.total, 1);
                    const percent = Math.round((count / total) * 100);
                    return (
                      <li key={item.value ?? ''}>
                        <span className="survey-dist-label">{item.value} 分</span>
                        <span className="survey-dist-bar" aria-hidden="true">
                          <span style={{ width: `${percent}%` }} />
                        </span>
                        <span className="survey-dist-count">
                          {count} 人 · {percent}%
                        </span>
                      </li>
                    );
                  })}
              </ul>
            </div>
          )}
          {question.type === 'ranking' && (
            <ol className="survey-dist survey-dist--rank">
              {(question.distribution ?? [])
                .slice()
                .sort((a, b) => (a.average_rank ?? 99) - (b.average_rank ?? 99))
                .map((item) => (
                  <li key={item.option ?? ''}>
                    <span className="survey-dist-label">{item.option}</span>
                    <span className="survey-dist-count">
                      平均名次 {typeof item.average_rank === 'number' ? item.average_rank.toFixed(2) : '—'}
                      {' · '}
                      首位 {item.first_place_count ?? 0} 次
                    </span>
                  </li>
                ))}
            </ol>
          )}
          {question.type === 'text' && (
            <p className="survey-text-count">
              共 {question.answered_count ?? question.total} 人作答（填空内容不公示，只统计作答人数）
            </p>
          )}
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 详情页：填答（向导式，按 jumps 跳题）与结果公示在同一路由内切换。
// ---------------------------------------------------------------------------

export default function SurveyDetail() {
  const params = useParams();
  const surveyId = Number(params.id);
  const [survey, setSurvey] = useState<SurveyDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const showSkeleton = useDelayedLoading(loading);
  const [loadError, setLoadError] = useState('');
  const [notLoggedIn, setNotLoggedIn] = useState(false);
  const [tab, setTab] = useState<Tab>('fill');

  const [submitted, setSubmitted] = useState(false);
  const [justSubmitted, setJustSubmitted] = useState(false);

  // 结果公示。
  const [results, setResults] = useState<SurveyResults | null>(null);
  const [resultsLoading, setResultsLoading] = useState(false);
  const [resultsState, setResultsState] = useState<'' | 'not-published' | 'not-logged-in' | 'error'>('');
  const [resultsError, setResultsError] = useState('');

  const loadSurvey = useCallback(async () => {
    if (!Number.isInteger(surveyId) || surveyId <= 0) {
      setLoadError('这份问卷不存在或已撤回');
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError('');
    setNotLoggedIn(false);
    // 注：同 Surveys.tsx——database.types.ts 未收录本批 RPC，用 (supabase as any).rpc。
    const { data, error } = await (supabase as any).rpc('get_survey', { p_survey_id: surveyId });
    if (error) {
      if (isNotLoggedInError(error)) {
        setNotLoggedIn(true);
      } else {
        setLoadError(rpcErrorMessage(error).includes('survey not found') ? '这份问卷不存在或已撤回' : `问卷暂时无法加载：${rpcErrorMessage(error)}`);
      }
      setSurvey(null);
      setLoading(false);
      return;
    }
    const detail = data as SurveyDetail | null;
    setSurvey(detail);
    if (detail) {
      setTab(detail.status === 'closed' ? 'results' : 'fill');
      setSubmitted(Boolean(detail.mine_submitted));
      setJustSubmitted(false);
    }
    setLoading(false);
  }, [surveyId]);

  useEffect(() => {
    void loadSurvey();
  }, [loadSurvey]);

  const loadResults = useCallback(async () => {
    if (!Number.isInteger(surveyId) || surveyId <= 0) return;
    setResultsLoading(true);
    setResultsState('');
    setResultsError('');
    const { data, error } = await (supabase as any).rpc('survey_results', { p_survey_id: surveyId });
    if (error) {
      if (isResultsNotPublishedError(error)) {
        setResultsState('not-published');
      } else if (isNotLoggedInError(error)) {
        setResultsState('not-logged-in');
      } else {
        setResultsState('error');
        setResultsError(rpcErrorMessage(error).includes('survey not found') ? '这份问卷不存在或已撤回' : `结果暂时无法加载：${rpcErrorMessage(error)}`);
      }
      setResults(null);
      setResultsLoading(false);
      return;
    }
    setResults(data as SurveyResults | null);
    setResultsLoading(false);
  }, [surveyId]);

  useEffect(() => {
    if (tab === 'results' && survey) void loadResults();
  }, [tab, survey, loadResults]);

  const questions = survey?.questions ?? [];
  const kind = survey?.kind ?? 'survey';
  const closed = survey?.status === 'closed';
  const alreadySubmitted = submitted || survey?.mine_submitted === true;

  function handleSubmitted() {
    setSubmitted(true);
    setJustSubmitted(true);
    setSurvey((prev) => (prev ? { ...prev, mine_submitted: true } : prev));
  }

  return (
    <main className="page survey-page" style={{ paddingBottom: 16 }}>
      <BackButton fallback="/surveys" />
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
          <div className="survey-row">
            <button type="button" className="survey-btn" onClick={() => void loadSurvey()}>
              重试
            </button>
            <Link className="survey-btn" to="/surveys">
              回问卷列表
            </Link>
          </div>
        </div>
      )}

      {!loading && !loadError && !notLoggedIn && survey && (
        <>
          <div className="survey-head">
            <span className="survey-badges">
              <span className="survey-badge">{kindLabel(kind)}</span>
              {survey.is_anonymous && <span className="survey-badge">匿名</span>}
              <span className={'survey-badge' + (closed ? ' survey-badge--muted' : ' survey-badge--open')}>
                {statusLabel(survey.status)}
              </span>
              {alreadySubmitted && <span className="survey-badge survey-badge--done">已提交</span>}
            </span>
            <h1>{survey.title}</h1>
            {survey.description && <p>{survey.description}</p>}
            <p className="survey-item-meta">
              已收到 {survey.response_count} 份
              {survey.ends_at ? ` · 截止 ${formatSurveyTime(survey.ends_at)}` : ' · 不限截止时间'}
              {survey.target_count > 0 ? ` · 只发给 ${survey.target_count} 位成员` : ''}
            </p>
          </div>

          <div className="survey-tabs" role="tablist" aria-label="问卷视图">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'fill'}
              className={tab === 'fill' ? 'is-active' : ''}
              onClick={() => setTab('fill')}
            >
              填写
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'results'}
              className={tab === 'results' ? 'is-active' : ''}
              onClick={() => setTab('results')}
            >
              结果公示
            </button>
          </div>

          {tab === 'fill' && (
            <div>
              {alreadySubmitted && !justSubmitted && (
                <div className="survey-card survey-empty">
                  <strong>你已提交过</strong>
                  <p>每人每份{kindLabel(kind)}限答一次，不能重复提交。</p>
                  <button type="button" className="survey-btn" onClick={() => setTab('results')}>
                    查看结果公示
                  </button>
                </div>
              )}

              {!alreadySubmitted && closed && (
                <div className="survey-card survey-empty">
                  <strong>这份{kindLabel(kind)}已截止</strong>
                  <p>截止后不再接受新的提交，可以去结果公示看看大家的选择。</p>
                  <button type="button" className="survey-btn" onClick={() => setTab('results')}>
                    查看结果公示
                  </button>
                </div>
              )}

              {!alreadySubmitted && !closed && questions.length === 0 && (
                <div className="survey-card survey-empty">
                  <strong>这份{kindLabel(kind)}没有题目</strong>
                </div>
              )}

              {!alreadySubmitted && !closed && questions.length > 0 && submitted === false && (
                <SurveyJsFill
                  survey={survey}
                  onSubmitted={handleSubmitted}
                  onNotLoggedIn={() => setNotLoggedIn(true)}
                />
              )}

              {justSubmitted && (
                <div className="survey-card survey-empty">
                  <strong>{kind === 'vote' ? '投票成功' : '提交成功'}，感谢参与！</strong>
                  <p>{survey.is_anonymous ? '这份问卷是匿名的，不会记录你的身份。' : ''}</p>
                  <button type="button" className="survey-btn" onClick={() => setTab('results')}>
                    查看结果公示
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'results' && (
            <div>
              {resultsLoading && (
                <div role="status" aria-label="结果加载中" className="survey-loading">
                  结果加载中…
                </div>
              )}
              {!resultsLoading && resultsState === 'not-published' && (
                <div className="survey-card survey-empty">
                  <strong>结果将于截止后公示</strong>
                  <p>
                    这份{kindLabel(kind)}还在进行中，结果只对管理员与创建人可见，
                    {survey.target_count > 0 ? '截止后只向这份问卷的成员公示。' : '截止后向全体成员公示。'}
                  </p>
                </div>
              )}
              {!resultsLoading && resultsState === 'not-logged-in' && (
                <div className="survey-card survey-empty">
                  <strong>结果公示需要登录后查看</strong>
                  <Link className="survey-btn survey-btn-primary" to="/home">
                    回首页登录
                  </Link>
                </div>
              )}
              {!resultsLoading && resultsState === 'error' && (
                <div className="survey-card survey-empty">
                  <strong>{resultsError}</strong>
                  <button type="button" className="survey-btn" onClick={() => void loadResults()}>
                    重试
                  </button>
                </div>
              )}
              {!resultsLoading && resultsState === '' && results && <ResultsView results={results} />}
            </div>
          )}
        </>
      )}
    </main>
  );
}
