// 工单 #55 第 9 批（481~490）问卷调查 / 投票系统——主站前端。
// 唯一依据是后端契约 docs/wo55-big9-survey-contract.md：RPC 名、参数名、
// 返回值形状与错误码一律照契约写，不自拟。本文件只放纯逻辑（类型、跳转
// 引擎、校验、错误文案），不碰网络，方便单测。
// 唯一例外是 blockSubmitOnMissing 的入参类型：只 import type，不碰运行时。

import type { Model } from 'survey-core';

export type SurveyKind = 'survey' | 'vote';
export type SurveyStatus = 'draft' | 'open' | 'closed';
export type SurveyQuestionType = 'single' | 'multiple' | 'text' | 'rating' | 'ranking';

export interface SurveyJump {
  answer: string;
  target: string;
}

export interface SurveyQuestion {
  id: string;
  type: SurveyQuestionType;
  prompt: string;
  options?: string[];
  max?: number;
  max_length?: number;
  jumps?: SurveyJump[];
}

/** 单选/填空：字符串；多选/排序：字符串数组；评分：整数。 */
export type SurveyAnswer = string | string[] | number;
export type SurveyAnswers = Record<string, SurveyAnswer>;

export interface SurveySummary {
  id: number;
  title: string;
  description: string;
  kind: SurveyKind;
  is_anonymous: boolean;
  status: SurveyStatus;
  ends_at: string | null;
  created_at: string;
  /** 定向人数：0 = 全体成员；>0 = 只发给这么多位成员（名单 id 不对外返回）。 */
  target_count: number;
  response_count: number;
  mine_submitted: boolean;
}

export interface SurveyDetail extends SurveySummary {
  questions: SurveyQuestion[];
}

export interface SurveyResultDistributionItem {
  option?: string;
  value?: number;
  count?: number;
  average_rank?: number;
  first_place_count?: number;
}

export interface SurveyResultQuestion {
  id: string;
  prompt: string;
  type: SurveyQuestionType;
  total: number;
  distribution?: SurveyResultDistributionItem[];
  average?: number;
  answered_count?: number;
}

export interface SurveyResults {
  survey_id: number;
  title: string;
  kind: SurveyKind;
  status: SurveyStatus;
  total_responses: number;
  questions: SurveyResultQuestion[];
}

export function kindLabel(kind: SurveyKind): string {
  return kind === 'vote' ? '投票' : '问卷';
}

export function statusLabel(status: SurveyStatus): string {
  if (status === 'open') return '进行中';
  if (status === 'closed') return '已截止';
  return '草稿';
}

/** ISO 时间按 Asia/Shanghai 展示（契约通则）。 */
export function formatSurveyTime(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ratingMax(question: SurveyQuestion): number {
  return question.max ?? 5;
}

export function textMaxLength(question: SurveyQuestion): number {
  return question.max_length ?? 2000;
}

// ---------------------------------------------------------------------------
// 错误分流（契约：错误一律 Postgres 错误码 + message；用 error.code 分流）
// ---------------------------------------------------------------------------

export interface RpcErrorShape {
  code?: string;
  message?: string;
}

export function rpcErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
    if (typeof code === 'number') return String(code);
  }
  return '';
}

export function rpcErrorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return '';
}

/** 42501 + 'not logged in' 才是登录失效；'results not published' 不是。 */
export function isNotLoggedInError(error: unknown): boolean {
  return rpcErrorCode(error) === '42501' && rpcErrorMessage(error).includes('not logged in');
}

/** 进行中的问卷，普通成员调 survey_results 报这个：只显示“结果将于截止后公示”。 */
export function isResultsNotPublishedError(error: unknown): boolean {
  return rpcErrorCode(error) === '42501' && rpcErrorMessage(error).includes('results not published');
}

// ---------------------------------------------------------------------------
// 跳转引擎：后端只校验格式、不执行跳转；跳转由前端按 jumps 就地执行。
// ---------------------------------------------------------------------------

/** 当前题答完后命中哪条跳转规则（无命中返回 null）。多选题：按 jumps 顺序，
// 命中第一个被选中的选项；单选/填空/评分：答案字符串本身去匹配。 */
export function findJumpTarget(question: SurveyQuestion, answer: SurveyAnswer | undefined): string | null {
  if (!question.jumps || question.jumps.length === 0 || answer === undefined) return null;
  if (Array.isArray(answer)) {
    for (const jump of question.jumps) {
      if (answer.includes(jump.answer)) return jump.target;
    }
    return null;
  }
  const text = String(answer);
  if (text === '') return null;
  for (const jump of question.jumps) {
    if (jump.answer === text) return jump.target;
  }
  return null;
}

/** 答完当前题后下一题的 id：命中跳转取 target（'end' 表示结束），否则取数组下一题。 */
export function nextQuestionId(
  questions: SurveyQuestion[],
  currentId: string,
  answer: SurveyAnswer | undefined,
): string | null {
  const current = questions.find((q) => q.id === currentId);
  if (!current) return null;
  const target = findJumpTarget(current, answer);
  if (target !== null) return target === 'end' ? null : target;
  const index = questions.findIndex((q) => q.id === currentId);
  if (index < 0 || index + 1 >= questions.length) return null;
  return questions[index + 1].id;
}

// ---------------------------------------------------------------------------
// 校验：与后端 internal_survey_validate_answers 同口径（客户端先拦，
// 后端仍是最终防线；后端报 22023 时前端再按文案逐条提示）。
// ---------------------------------------------------------------------------

export function isAnswerComplete(question: SurveyQuestion, answer: SurveyAnswer | undefined): boolean {
  if (answer === undefined || answer === null) return false;
  if (question.type === 'single') {
    return typeof answer === 'string' && (question.options ?? []).includes(answer);
  }
  if (question.type === 'multiple') {
    return (
      Array.isArray(answer) &&
      answer.length >= 1 &&
      answer.every((item) => (question.options ?? []).includes(item)) &&
      new Set(answer).size === answer.length
    );
  }
  if (question.type === 'text') {
    return typeof answer === 'string' && answer.length >= 1 && answer.length <= textMaxLength(question);
  }
  if (question.type === 'rating') {
    return (
      typeof answer === 'number' &&
      Number.isInteger(answer) &&
      answer >= 1 &&
      answer <= ratingMax(question)
    );
  }
  // ranking：options 的全排列。
  const options = question.options ?? [];
  return (
    Array.isArray(answer) &&
    answer.length === options.length &&
    options.every((option) => answer.includes(option)) &&
    new Set(answer).size === answer.length
  );
}

/** 校验失败时的中文提示（null = 通过）；与后端 22023 文案一一对应。 */
export function validateAnswerMessage(question: SurveyQuestion, answer: SurveyAnswer | undefined): string | null {
  if (answer === undefined) return '这道题还没有作答';
  if (question.type === 'single' && (typeof answer !== 'string' || !(question.options ?? []).includes(answer))) {
    return '单选题答案无效，请重新选择';
  }
  if (question.type === 'multiple') {
    if (!Array.isArray(answer) || answer.length < 1) return '多选题至少选一项';
    if (new Set(answer).size !== answer.length) return '多选题里有重复选项';
    if (!answer.every((item) => (question.options ?? []).includes(item))) return '多选题答案无效，请重新选择';
  }
  if (question.type === 'text') {
    if (typeof answer !== 'string' || answer.length < 1) return '填空题不能为空';
    if (answer.length > textMaxLength(question)) return `填空题不能超过 ${textMaxLength(question)} 字`;
  }
  if (question.type === 'rating') {
    if (typeof answer !== 'number' || !Number.isInteger(answer) || answer < 1 || answer > ratingMax(question)) {
      return '评分答案无效';
    }
  }
  if (question.type === 'ranking') {
    const options = question.options ?? [];
    if (!Array.isArray(answer) || answer.length !== options.length) return '排序题需要把全部选项排好序';
    if (new Set(answer).size !== answer.length) return '排序题里有重复选项';
    if (!options.every((option) => answer.includes(option))) return '排序题答案无效';
  }
  return null;
}

/** 第一个未作答的题目（提交时全部题目必填，见契约）。 */
export function firstMissingQuestion(
  questions: SurveyQuestion[],
  answers: SurveyAnswers,
): SurveyQuestion | null {
  for (const question of questions) {
    if (!isAnswerComplete(question, answers[question.id])) return question;
  }
  return null;
}

/** 提交拦截（SurveyDetail 的 onCompleting 里用）：有缺题时返回第一道缺题。
 * questionPerPage 下非当前题不可见，直接 validate 不会把错误显示在缺题上，
 * 点提交看起来毫无反应——必须先 focusQuestion 跳过去再校验，错误才会
 * 标在缺题上、页面才会跳过去。预览页里所有题都不可见，focusQuestion 会
 * 直接返回 false：必须先 cancelPreview 退出预览回到答题态，再跳过去校验。
 * 没有缺题返回 null，调用方继续提交。 */
export function blockSubmitOnMissing(
  model: Model,
  questions: SurveyQuestion[],
  answers: SurveyAnswers,
): SurveyQuestion | null {
  const missing = firstMissingQuestion(questions, answers);
  if (!missing) return null;
  if (model.state === 'preview') {
    model.cancelPreview();
  }
  model.focusQuestion(missing.id);
  model.validate(true, true);
  return missing;
}

/** 提交失败 22023 文案 → 中文提示（契约校验顺序与文案）。 */
export function friendlySubmitError(message: string): string {
  if (message.includes('already submitted')) return '你已提交过';
  if (message.includes('survey closed') || message.includes('survey expired')) return '问卷已截止';
  if (message.includes('survey not found')) return '这份问卷不存在或已撤回';
  if (message.includes('missing answer for question')) return '还有题目没有作答';
  if (message.includes('answers must be an object')) return '答案格式不正确，请重新填写';
  if (message.includes('invalid single choice answer')) return '有单选题答案无效，请重新选择';
  if (message.includes('invalid multiple choice answer')) return '有多选题答案无效，请重新选择';
  if (message.includes('duplicate option in answer')) return '多选题里有重复选项';
  if (message.includes('invalid text answer')) return '有填空题答案无效，请检查字数';
  if (message.includes('invalid rating answer')) return '有评分题答案无效';
  if (message.includes('ranking must list all options once')) return '排序题需要把全部选项排好序';
  if (message.includes('duplicate option in ranking')) return '排序题里有重复选项';
  if (message.includes('invalid ranking answer')) return '有排序题答案无效';
  if (message.includes('survey id is required')) return '这份问卷不存在或已撤回';
  return message ? `提交失败：${message}` : '提交失败，请稍后重试';
}

// ---------------------------------------------------------------------------
// SurveyJS 换装（工单 #72）：本站问题 JSON → SurveyJS Form Library
//（surveyjs/survey-library，MIT）模型 JSON，再把填完的数据转回本站答案格式。
// 题型对照：single→radiogroup、multiple→checkbox、text→comment、
// rating→rating、ranking→ranking；jumps→triggers（skip / complete）。
// 注意：SurveyJS 里跳题触发器的类型名是 'skip'（Serializer 注册名
// skiptrigger），写成 'skipTo' 会被静默丢掉、下一页永远顺序走题——
// 工单 #72 上线后实查翻车根因，回归单测直接跑真实 Model 防再犯。
// ---------------------------------------------------------------------------

export interface SurveyJsElement {
  type: string;
  name: string;
  title: string;
  isRequired: boolean;
  choices?: string[];
  maxLength?: number;
  rateMin?: number;
  rateMax?: number;
}

export interface SurveyJsTrigger {
  type: 'skip' | 'complete';
  expression: string;
  gotoName?: string;
}

export interface SurveyJsJson {
  questionsOnPageMode: string;
  showPreviewBeforeComplete: string;
  showProgressBar: string;
  elements: SurveyJsElement[];
  triggers: SurveyJsTrigger[];
}

/** SurveyJS 表达式里的字符串字面量：转义反斜杠与单引号。 */
export function surveyJsStringLiteral(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function jumpExpression(question: SurveyQuestion, answer: string): string {
  const name = `{${question.id}}`;
  if (question.type === 'multiple' || question.type === 'ranking') {
    return `${name} contains ${surveyJsStringLiteral(answer)}`;
  }
  if (question.type === 'rating' && /^-?\d+$/.test(answer)) {
    return `${name} = ${answer}`;
  }
  return `${name} = ${surveyJsStringLiteral(answer)}`;
}

export function toSurveyJsJson(questions: SurveyQuestion[]): SurveyJsJson {
  const elements: SurveyJsElement[] = questions.map((question) => {
    const base = { name: question.id, title: question.prompt, isRequired: true };
    if (question.type === 'single') {
      return { ...base, type: 'radiogroup', choices: question.options ?? [] };
    }
    if (question.type === 'multiple') {
      return { ...base, type: 'checkbox', choices: question.options ?? [] };
    }
    if (question.type === 'text') {
      return { ...base, type: 'comment', maxLength: textMaxLength(question) };
    }
    if (question.type === 'rating') {
      return { ...base, type: 'rating', rateMin: 1, rateMax: ratingMax(question) };
    }
    return { ...base, type: 'ranking', choices: question.options ?? [] };
  });
  const triggers: SurveyJsTrigger[] = [];
  for (const question of questions) {
    for (const jump of question.jumps ?? []) {
      const expression = jumpExpression(question, jump.answer);
      if (jump.target === 'end') {
        triggers.push({ type: 'complete', expression });
      } else {
        triggers.push({ type: 'skip', expression, gotoName: jump.target });
      }
    }
  }
  return {
    questionsOnPageMode: 'questionPerPage',
    showPreviewBeforeComplete: 'showAnsweredQuestions',
    showProgressBar: 'top',
    elements,
    triggers,
  };
}

/** SurveyJS 的 data（radiogroup 字符串 / checkbox 字符串数组 / comment
// 字符串 / rating 数字 / ranking 字符串数组）→ 本站 SurveyAnswers。
// 只取本站问题 id 的值，其余字段丢掉；类型不对的值丢掉（后端仍会再校验）。 */
export function surveyJsDataToAnswers(
  data: Record<string, unknown>,
  questions: SurveyQuestion[],
): SurveyAnswers {
  const answers: SurveyAnswers = {};
  for (const question of questions) {
    const value = data[question.id];
    if (value === undefined || value === null) continue;
    if (question.type === 'single' && typeof value === 'string') {
      answers[question.id] = value;
    } else if (question.type === 'multiple' && Array.isArray(value)) {
      answers[question.id] = value.filter((item): item is string => typeof item === 'string');
    } else if (question.type === 'text' && typeof value === 'string') {
      answers[question.id] = value;
    } else if (question.type === 'rating' && typeof value === 'number') {
      answers[question.id] = value;
    } else if (question.type === 'ranking' && Array.isArray(value)) {
      answers[question.id] = value.filter((item): item is string => typeof item === 'string');
    }
  }
  return answers;
}

// ---------------------------------------------------------------------------
// 开站问卷提示（工单 #70）：有未提交的进行中问卷时，打开网站弹一次提示。
// ---------------------------------------------------------------------------

/** 本设备上“以后再说”过的问卷 id 记在 localStorage，key 按问卷 id 分。 */
export function surveyPromptDismissKey(surveyId: number): string {
  return `qz_survey_prompt_dismissed_${surveyId}`;
}

/**
 * 从 list_surveys 返回的列表里挑一条要提示的问卷：进行中、本人未提交、
 * 且本设备上没点过“以后再说”。列表已按进行中优先、创建时间倒序排，
 * 第一位候选的就是最新的一条；没有候选返回 null。
 */
export function pickSurveyPrompt(
  surveys: SurveySummary[],
  dismissedIds: ReadonlySet<number>,
): SurveySummary | null {
  for (const survey of surveys) {
    if (survey.status !== 'open') continue;
    if (survey.mine_submitted) continue;
    if (dismissedIds.has(survey.id)) continue;
    return survey;
  }
  return null;
}
