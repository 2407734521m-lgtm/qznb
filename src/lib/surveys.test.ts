import { describe, expect, it } from 'vitest';
import {
  findJumpTarget,
  firstMissingQuestion,
  friendlySubmitError,
  isAnswerComplete,
  isNotLoggedInError,
  isResultsNotPublishedError,
  nextQuestionId,
  pickSurveyPrompt,
  surveyJsDataToAnswers,
  surveyPromptDismissKey,
  surveyJsStringLiteral,
  toSurveyJsJson,
  validateAnswerMessage,
  type SurveyQuestion,
  type SurveySummary,
} from './surveys';

const questions: SurveyQuestion[] = [
  {
    id: 'q1',
    type: 'single',
    prompt: '最喜欢的颜色？',
    options: ['红', '蓝', '绿'],
    jumps: [{ answer: '红', target: 'q3' }],
  },
  { id: 'q2', type: 'multiple', prompt: '喜欢的水果？', options: ['苹果', '香蕉', '橙子'] },
  { id: 'q3', type: 'text', prompt: '说点什么', max_length: 500 },
  { id: 'q4', type: 'rating', prompt: '打个分', max: 5 },
  { id: 'q5', type: 'ranking', prompt: '排个序', options: ['甲', '乙', '丙'] },
];

describe('survey jumps', () => {
  it('命中跳转规则时跳到指定题', () => {
    expect(findJumpTarget(questions[0], '红')).toBe('q3');
    expect(nextQuestionId(questions, 'q1', '红')).toBe('q3');
  });

  it('未命中跳转时按顺序走下一题', () => {
    expect(findJumpTarget(questions[0], '蓝')).toBeNull();
    expect(nextQuestionId(questions, 'q1', '蓝')).toBe('q2');
    expect(nextQuestionId(questions, 'q2', ['苹果'])).toBe('q3');
  });

  it('target 为 end 时结束（下一题为空）', () => {
    const endJump: SurveyQuestion = {
      id: 'q1',
      type: 'single',
      prompt: '结束吗？',
      options: ['是', '否'],
      jumps: [{ answer: '是', target: 'end' }],
    };
    expect(nextQuestionId([endJump], 'q1', '是')).toBeNull();
    expect(nextQuestionId([endJump], 'q1', '否')).toBeNull();
  });

  it('多选题按 jumps 顺序命中第一个被选中的选项', () => {
    const q: SurveyQuestion = {
      id: 'q2',
      type: 'multiple',
      prompt: '选',
      options: ['苹果', '香蕉'],
      jumps: [
        { answer: '香蕉', target: 'q9' },
        { answer: '苹果', target: 'q8' },
      ],
    };
    expect(findJumpTarget(q, ['苹果', '香蕉'])).toBe('q9');
    expect(findJumpTarget(q, ['苹果'])).toBe('q8');
    expect(findJumpTarget(q, [])).toBeNull();
  });

  it('最后一题答完后没有下一题', () => {
    expect(nextQuestionId(questions, 'q5', ['甲', '乙', '丙'])).toBeNull();
  });
});

describe('survey validation', () => {
  it('五种题型的通过与不通过', () => {
    expect(isAnswerComplete(questions[0], '蓝')).toBe(true);
    expect(isAnswerComplete(questions[0], '紫')).toBe(false);
    expect(isAnswerComplete(questions[1], ['苹果'])).toBe(true);
    expect(isAnswerComplete(questions[1], [])).toBe(false);
    expect(isAnswerComplete(questions[1], ['苹果', '苹果'])).toBe(false);
    expect(isAnswerComplete(questions[2], '很好')).toBe(true);
    expect(isAnswerComplete(questions[2], '')).toBe(false);
    expect(isAnswerComplete(questions[3], 4)).toBe(true);
    expect(isAnswerComplete(questions[3], 6)).toBe(false);
    expect(isAnswerComplete(questions[3], 2.5)).toBe(false);
    expect(isAnswerComplete(questions[4], ['乙', '甲', '丙'])).toBe(true);
    expect(isAnswerComplete(questions[4], ['甲', '乙'])).toBe(false);
    expect(isAnswerComplete(questions[4], ['甲', '甲', '丙'])).toBe(false);
  });

  it('firstMissingQuestion 找到第一个未作答的题', () => {
    expect(firstMissingQuestion(questions, { q1: '蓝', q2: ['苹果'] })?.id).toBe('q3');
    expect(
      firstMissingQuestion(questions, {
        q1: '蓝',
        q2: ['苹果'],
        q3: '好',
        q4: 4,
        q5: ['甲', '乙', '丙'],
      }),
    ).toBeNull();
  });

  it('validateAnswerMessage 给出中文提示', () => {
    expect(validateAnswerMessage(questions[0], undefined)).toBe('这道题还没有作答');
    expect(validateAnswerMessage(questions[1], [])).toBe('多选题至少选一项');
    expect(validateAnswerMessage(questions[4], ['甲', '乙'])).toBe('排序题需要把全部选项排好序');
    expect(validateAnswerMessage(questions[3], 4)).toBeNull();
  });
});

describe('survey error copy', () => {
  it('42501 要分清登录失效与结果未公示', () => {
    expect(isNotLoggedInError({ code: '42501', message: 'not logged in' })).toBe(true);
    expect(isNotLoggedInError({ code: '42501', message: 'results not published' })).toBe(false);
    expect(isResultsNotPublishedError({ code: '42501', message: 'results not published' })).toBe(true);
    expect(isResultsNotPublishedError({ code: '42501', message: 'not logged in' })).toBe(false);
  });

  it('22023 文案逐条转中文', () => {
    expect(friendlySubmitError('already submitted')).toBe('你已提交过');
    expect(friendlySubmitError('survey closed')).toBe('问卷已截止');
    expect(friendlySubmitError('survey expired')).toBe('问卷已截止');
    expect(friendlySubmitError('survey not found')).toBe('这份问卷不存在或已撤回');
    expect(friendlySubmitError('missing answer for question')).toBe('还有题目没有作答');
    expect(friendlySubmitError('ranking must list all options once')).toBe('排序题需要把全部选项排好序');
  });
});

describe('SurveyJS 换装（工单 #72）', () => {
  it('五种题型一一对照，全部必填，一题一页，提交前预览已答的题', () => {
    const json = toSurveyJsJson(questions);
    expect(json.questionsOnPageMode).toBe('questionPerPage');
    expect(json.showPreviewBeforeComplete).toBe('showAnsweredQuestions');
    expect(json.elements.map((e) => [e.name, e.type])).toEqual([
      ['q1', 'radiogroup'],
      ['q2', 'checkbox'],
      ['q3', 'comment'],
      ['q4', 'rating'],
      ['q5', 'ranking'],
    ]);
    expect(json.elements.every((e) => e.isRequired)).toBe(true);
    expect(json.elements[2].maxLength).toBe(500);
    expect(json.elements[3].rateMin).toBe(1);
    expect(json.elements[3].rateMax).toBe(5);
    expect(json.elements[0].choices).toEqual(['红', '蓝', '绿']);
  });

  it('jumps 转成 triggers：命中跳题，end 用 complete', () => {
    const json = toSurveyJsJson(questions);
    expect(json.triggers).toEqual([{ type: 'skipTo', expression: "{q1} = '红'", gotoName: 'q3' }]);
    const endJson = toSurveyJsJson([
      {
        id: 'q1',
        type: 'single',
        prompt: '结束吗？',
        options: ['是', '否'],
        jumps: [{ answer: '是', target: 'end' }],
      },
    ]);
    expect(endJson.triggers).toEqual([{ type: 'complete', expression: "{q1} = '是'" }]);
  });

  it('多选题跳转用 contains，选项里的单引号与反斜杠要转义', () => {
    expect(surveyJsStringLiteral("it's")).toBe("'it\\'s'");
    expect(surveyJsStringLiteral('a\\b')).toBe("'a\\\\b'");
    const json = toSurveyJsJson([
      {
        id: 'q2',
        type: 'multiple',
        prompt: '选',
        options: ['苹果', '香蕉'],
        jumps: [{ answer: '香蕉', target: 'q9' }],
      },
    ]);
    expect(json.triggers).toEqual([
      { type: 'skipTo', expression: "{q2} contains '香蕉'", gotoName: 'q9' },
    ]);
  });

  it('SurveyJS 的 data 转回本站答案：只取本站问题 id，类型不对的丢掉', () => {
    expect(
      surveyJsDataToAnswers(
        { q1: '蓝', q2: ['苹果'], q3: '好', q4: 4, q5: ['甲', '乙', '丙'], extra: 'x' },
        questions,
      ),
    ).toEqual({ q1: '蓝', q2: ['苹果'], q3: '好', q4: 4, q5: ['甲', '乙', '丙'] });
    expect(surveyJsDataToAnswers({ q1: 3, q4: '4' }, questions)).toEqual({});
    expect(surveyJsDataToAnswers({ q2: ['苹果', 9] }, questions)).toEqual({ q2: ['苹果'] });
  });
});

describe('survey prompt on open (工单 #70)', () => {
  const summary = (over: Partial<SurveySummary>): SurveySummary => ({
    id: 1,
    title: '问卷调查',
    description: '',
    kind: 'survey',
    is_anonymous: false,
    status: 'open',
    ends_at: null,
    created_at: '2027-01-01T07:00:31.718188+00:00',
    target_count: 0,
    response_count: 0,
    mine_submitted: false,
    ...over,
  });

  it('进行中、未提交、没点过以后再说 → 挑中第一条', () => {
    const list = [summary({ id: 1 }), summary({ id: 2 })];
    expect(pickSurveyPrompt(list, new Set())?.id).toBe(1);
  });

  it('已提交的跳过，挑下一条未提交的', () => {
    const list = [summary({ id: 1, mine_submitted: true }), summary({ id: 2 })];
    expect(pickSurveyPrompt(list, new Set())?.id).toBe(2);
  });

  it('已截止的跳过', () => {
    const list = [summary({ id: 1, status: 'closed' }), summary({ id: 2 })];
    expect(pickSurveyPrompt(list, new Set())?.id).toBe(2);
  });

  it('点过以后再说的跳过，下一条顶上', () => {
    const list = [summary({ id: 1 }), summary({ id: 2 })];
    expect(pickSurveyPrompt(list, new Set([1]))?.id).toBe(2);
  });

  it('没有候选时返回 null', () => {
    expect(pickSurveyPrompt([], new Set())).toBeNull();
    expect(pickSurveyPrompt([summary({ mine_submitted: true })], new Set())).toBeNull();
    expect(pickSurveyPrompt([summary({ status: 'draft' })], new Set())).toBeNull();
  });

  it('dismiss key 按问卷 id 分', () => {
    expect(surveyPromptDismissKey(1)).toBe('qz_survey_prompt_dismissed_1');
    expect(surveyPromptDismissKey(2)).not.toBe(surveyPromptDismissKey(1));
  });
});
