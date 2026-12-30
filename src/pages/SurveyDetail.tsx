import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import BackButton from '../components/BackButton';
import PeekRating from '../components/fx4/PeekRating';
import { useDelayedLoading } from '../components/fx/Skeleton';
import {
  firstMissingQuestion,
  formatSurveyTime,
  friendlySubmitError,
  isAnswerComplete,
  isNotLoggedInError,
  isResultsNotPublishedError,
  kindLabel,
  nextQuestionId,
  ratingMax,
  rpcErrorMessage,
  statusLabel,
  textMaxLength,
  validateAnswerMessage,
  type SurveyAnswer,
  type SurveyAnswers,
  type SurveyDetail,
  type SurveyQuestion,
  type SurveyResults,
} from '../lib/surveys';
import './Surveys.css';

type Tab = 'fill' | 'results';

// ---------------------------------------------------------------------------
// 单题作答控件（向导页与补答区共用；只用站内按钮/输入，不用原生弹窗与
// 原生选择）。排序用上移/下移按钮，不引入拖拽库。
// ---------------------------------------------------------------------------

function QuestionField({
  question,
  value,
  onChange,
}: {
  question: SurveyQuestion;
  value: SurveyAnswer | undefined;
  onChange: (value: SurveyAnswer) => void;
}) {
  if (question.type === 'single') {
    const options = question.options ?? [];
    return (
      <div className="survey-options" role="group" aria-label={question.prompt}>
        {options.map((option) => (
          <button
            key={option}
            type="button"
            className={'survey-opt' + (value === option ? ' is-selected' : '')}
            aria-pressed={value === option}
            onClick={() => onChange(option)}
          >
            {option}
          </button>
        ))}
      </div>
    );
  }

  if (question.type === 'multiple') {
    const options = question.options ?? [];
    const selected = Array.isArray(value) ? value : [];
    return (
      <div className="survey-options" role="group" aria-label={question.prompt}>
        {options.map((option) => {
          const on = selected.includes(option);
          return (
            <button
              key={option}
              type="button"
              className={'survey-opt' + (on ? ' is-selected' : '')}
              aria-pressed={on}
              onClick={() =>
                onChange(on ? selected.filter((item) => item !== option) : [...selected, option])
              }
            >
              {option}
            </button>
          );
        })}
      </div>
    );
  }

  if (question.type === 'text') {
    const max = textMaxLength(question);
    const text = typeof value === 'string' ? value : '';
    return (
      <div>
        <textarea
          className="survey-text"
          value={text}
          maxLength={max}
          rows={4}
          placeholder="在这里填写"
          aria-label={question.prompt}
          onChange={(event) => onChange(event.target.value)}
        />
        <div className="survey-count">
          {text.length} / {max} 字
        </div>
      </div>
    );
  }

  // 275 PeekRating 偷看评分：问卷评分题的作答控件。分值仍是 1..max 的整数，
  // 与原来数字按钮同一份答案契约（后端只收 1..max 整数）；allowClear 关掉，
  // 点过的星不能再点回 0 分——原来数字按钮也没有“取消选择”，语义不变。
  // max 3~10（契约，默认 5）：星多时星体缩小，10 星时再放宽触屏最小宽，
  // 见 Surveys.css .survey-rating--wide。
  if (question.type === 'rating') {
    const max = ratingMax(question);
    const current = typeof value === 'number' ? value : 0;
    return (
      <div
        className={'survey-rating' + (max > 5 ? ' survey-rating--wide' : '')}
        role="group"
        aria-label={`${question.prompt}（1 到 ${max} 分）`}
      >
        <PeekRating
          count={max}
          value={current}
          onChange={(next) => onChange(next)}
          allowClear={false}
          size={max <= 5 ? 28 : max <= 7 ? 24 : 20}
          labels={Array.from({ length: max }, (_, i) => `${i + 1} 分`)}
          ariaLabel={`${question.prompt}（1 到 ${max} 分）`}
        />
      </div>
    );
  }

  return <RankingField question={question} value={value} onChange={onChange} />;
}

function RankingField({
  question,
  value,
  onChange,
}: {
  question: SurveyQuestion;
  value: SurveyAnswer | undefined;
  onChange: (value: SurveyAnswer) => void;
}) {
  const options = question.options ?? [];
  const [order, setOrder] = useState<string[]>(() => (Array.isArray(value) ? value : options));
  const [confirmed, setConfirmed] = useState(false);

  // 切到另一题时重置为该题的选项顺序。
  useEffect(() => {
    setOrder(Array.isArray(value) ? value : options);
    setConfirmed(Array.isArray(value) && value.length === options.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question.id]);

  function move(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setOrder(next);
    setConfirmed(false);
  }

  return (
    <div>
      <p className="survey-hint">按你心里的顺序排列，第 1 位是最靠前的。</p>
      <ol className="survey-rank">
        {order.map((option, index) => (
          <li key={option} className="survey-rank-row">
            <span className="survey-rank-num">{index + 1}</span>
            <span className="survey-rank-label">{option}</span>
            <span className="survey-rank-btns">
              <button type="button" disabled={index === 0} aria-label={`把${option}上移一位`} onClick={() => move(index, -1)}>
                ↑
              </button>
              <button
                type="button"
                disabled={index === order.length - 1}
                aria-label={`把${option}下移一位`}
                onClick={() => move(index, 1)}
              >
                ↓
              </button>
            </span>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className={'survey-btn' + (confirmed ? ' survey-btn--done' : '')}
        onClick={() => {
          onChange([...order]);
          setConfirmed(true);
        }}
      >
        {confirmed ? '已确认这个顺序' : '确认这个顺序'}
      </button>
    </div>
  );
}

function answerSummary(question: SurveyQuestion, value: SurveyAnswer | undefined): string {
  if (value === undefined) return '未作答';
  if (Array.isArray(value)) return value.join('、');
  if (question.type === 'rating') return `${value} 分`;
  return String(value);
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

  // 填答向导：path 是走过的题 id 栈，stepIndex 是当前步。
  const [answers, setAnswers] = useState<SurveyAnswers>({});
  const [path, setPath] = useState<string[]>([]);
  const [stepIndex, setStepIndex] = useState(0);
  const [review, setReview] = useState(false);
  const [fieldError, setFieldError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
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
      setPath(detail.questions.length > 0 ? [detail.questions[0].id] : []);
      setStepIndex(0);
      setReview(false);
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
  const currentId = path[stepIndex];
  const currentQuestion = questions.find((q) => q.id === currentId);
  const currentAnswer = currentQuestion ? answers[currentQuestion.id] : undefined;
  const kind = survey?.kind ?? 'survey';
  const closed = survey?.status === 'closed';
  const alreadySubmitted = submitted || survey?.mine_submitted === true;

  function goNext() {
    if (!survey || !currentQuestion) return;
    const problem = validateAnswerMessage(currentQuestion, currentAnswer);
    if (problem) {
      setFieldError(problem);
      return;
    }
    setFieldError('');
    // 回到前面改答案后，后面的旧路径作废，按新答案重新走。
    const basePath = path.slice(0, stepIndex + 1);
    const nextId = nextQuestionId(questions, currentQuestion.id, currentAnswer);
    if (nextId === null || basePath.includes(nextId)) {
      setPath(basePath);
      setReview(true);
      return;
    }
    setPath([...basePath, nextId]);
    setStepIndex(basePath.length);
  }

  function goBack() {
    if (stepIndex > 0) {
      setFieldError('');
      setStepIndex(stepIndex - 1);
    }
  }

  function editFromReview(questionId: string) {
    const index = path.indexOf(questionId);
    if (index >= 0) {
      setPath(path.slice(0, index + 1));
      setStepIndex(index);
    } else {
      setPath([...path, questionId]);
      setStepIndex(path.length);
    }
    setReview(false);
    setFieldError('');
  }

  async function submit() {
    if (!survey) return;
    const missing = firstMissingQuestion(questions, answers);
    if (missing) {
      setSubmitError(`还有题目没有作答：${missing.prompt}`);
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    const { error } = await (supabase as any).rpc('submit_survey_response', {
      p_survey_id: survey.id,
      p_answers: answers,
    });
    setSubmitting(false);
    if (error) {
      if (isNotLoggedInError(error)) {
        setNotLoggedIn(true);
        return;
      }
      setSubmitError(friendlySubmitError(rpcErrorMessage(error)));
      return;
    }
    setSubmitted(true);
    setJustSubmitted(true);
    setSurvey((prev) => (prev ? { ...prev, mine_submitted: true } : prev));
  }

  const missingInReview = firstMissingQuestion(questions, answers);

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

              {!alreadySubmitted && !closed && questions.length > 0 && submitted === false && !review && currentQuestion && (
                <section className="survey-card" aria-label={`第 ${stepIndex + 1} 题`}>
                  <p className="survey-progress">
                    第 {stepIndex + 1} 步 · 共 {questions.length} 题
                  </p>
                  <h2 className="survey-q-prompt">{currentQuestion.prompt}</h2>
                  <p className="survey-q-type">
                    {currentQuestion.type === 'single'
                      ? '单选'
                      : currentQuestion.type === 'multiple'
                        ? '多选'
                        : currentQuestion.type === 'text'
                          ? '填空'
                          : currentQuestion.type === 'rating'
                            ? `评分（1~${ratingMax(currentQuestion)} 分）`
                            : '排序'}
                  </p>
                  <QuestionField
                    question={currentQuestion}
                    value={currentAnswer}
                    onChange={(value) => {
                      setAnswers((prev) => ({ ...prev, [currentQuestion.id]: value }));
                      setFieldError('');
                    }}
                  />
                  {fieldError && <p className="survey-error" role="alert">{fieldError}</p>}
                  <div className="survey-row">
                    <button type="button" className="survey-btn" disabled={stepIndex === 0} onClick={goBack}>
                      上一题
                    </button>
                    <button type="button" className="survey-btn survey-btn-primary" onClick={goNext}>
                      {stepIndex + 1 >= questions.length || nextQuestionId(questions, currentQuestion.id, currentAnswer) === null
                        ? '检查并提交'
                        : '下一题'}
                    </button>
                  </div>
                </section>
              )}

              {!alreadySubmitted && !closed && questions.length > 0 && review && (
                <section className="survey-card" aria-label="检查并提交">
                  <h2 className="survey-q-prompt">检查并提交</h2>
                  <p className="survey-hint">
                    提交前请确认每道题的答案；提交后不能修改，每人限答一次。
                    {missingInReview
                      ? '下面标“未作答”的题目是刚才按跳转跳过的，提交前需要一并作答（后端要求全部题目必填）。'
                      : ''}
                  </p>
                  <ol className="survey-review-list">
                    {questions.map((question) => {
                      const value = answers[question.id];
                      const complete = isAnswerComplete(question, value);
                      return (
                        <li key={question.id} className="survey-review-item">
                          <div className="survey-review-head">
                            <strong>{question.prompt}</strong>
                            {complete ? (
                              <button type="button" className="survey-link" onClick={() => editFromReview(question.id)}>
                                修改
                              </button>
                            ) : (
                              <span className="survey-badge survey-badge--warn">未作答</span>
                            )}
                          </div>
                          {complete ? (
                            <p className="survey-review-answer">{answerSummary(question, value)}</p>
                          ) : (
                            <QuestionField
                              question={question}
                              value={value}
                              onChange={(next) => setAnswers((prev) => ({ ...prev, [question.id]: next }))}
                            />
                          )}
                        </li>
                      );
                    })}
                  </ol>
                  {submitError && <p className="survey-error" role="alert">{submitError}</p>}
                  <div className="survey-row">
                    <button
                      type="button"
                      className="survey-btn"
                      onClick={() => {
                        setReview(false);
                        setSubmitError('');
                      }}
                    >
                      返回修改
                    </button>
                    <button
                      type="button"
                      className="survey-btn survey-btn-primary"
                      disabled={submitting || missingInReview !== null}
                      onClick={() => void submit()}
                    >
                      {submitting ? '提交中…' : kind === 'vote' ? '提交投票' : '提交问卷'}
                    </button>
                  </div>
                </section>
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
                  <p>这份{kindLabel(kind)}还在进行中，结果只对管理员与创建人可见，截止后向全体成员公示。</p>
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
