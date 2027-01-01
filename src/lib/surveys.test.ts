import { describe, expect, it } from 'vitest';
import { Model } from 'survey-core';
import {
  blockSubmitOnMissing,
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
  it('五种题型一一对照，全部必填，一题一页，提交前预览已答的题，顶部进度条', () => {
    const json = toSurveyJsJson(questions);
    expect(json.questionsOnPageMode).toBe('questionPerPage');
    expect(json.showPreviewBeforeComplete).toBe('showAnsweredQuestions');
    expect(json.showProgressBar).toBe('top');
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
    expect(json.triggers).toEqual([{ type: 'skip', expression: "{q1} = '红'", gotoName: 'q3' }]);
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
      { type: 'skip', expression: "{q2} contains '香蕉'", gotoName: 'q9' },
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

describe('SurveyJS 换装：真实 Model 回归（工单 #72 修补）', () => {
  // 只断言 JSON 形状抓不住触发器类型名写错：'skipTo' 不是 SurveyJS 的
  // 触发器类型，Serializer 会静默丢掉，下一页永远顺序走题——这就是
  // #72 上线后实查“喜欢不跳第 5 题”的根因。以下直接跑真实 Model。
  const jumpQuestions: SurveyQuestion[] = [
    { id: 'q1', type: 'single', prompt: '喜欢吗', options: ['红', '蓝'], jumps: [{ answer: '红', target: 'q3' }] },
    { id: 'q2', type: 'single', prompt: '第二题', options: ['甲', '乙'] },
    { id: 'q3', type: 'single', prompt: '第三题', options: ['甲', '乙'] },
  ];

  function currentName(model: Model): string | undefined {
    return (model as unknown as { currentSingleElement?: { name?: string } }).currentSingleElement?.name;
  }

  it('生成的 triggers 全是 SurveyJS 认的类型，skip 跳题真生效', () => {
    const model = new Model(toSurveyJsJson(jumpQuestions));
    expect(model.triggers.map((t) => t.getType())).toEqual(['skiptrigger']);
    expect(currentName(model)).toBe('q1');
    model.setValue('q1', '红');
    model.nextPage();
    expect(currentName(model)).toBe('q3');
  });

  it('不命中跳转时顺序走题', () => {
    const model = new Model(toSurveyJsJson(jumpQuestions));
    model.setValue('q1', '蓝');
    model.nextPage();
    expect(currentName(model)).toBe('q2');
  });

  it('complete 触发器 + 缺题拦截：跳到第一道缺题并标出必填错误', () => {
    const endQuestions: SurveyQuestion[] = [
      { id: 'q1', type: 'single', prompt: '结束吗', options: ['是', '否'], jumps: [{ answer: '是', target: 'end' }] },
      { id: 'q2', type: 'single', prompt: '第二题', options: ['甲', '乙'] },
    ];
    const model = new Model(toSurveyJsJson(endQuestions));
    model.onCompleting.add((sender, options) => {
      const answers = surveyJsDataToAnswers(sender.data, endQuestions);
      if (blockSubmitOnMissing(sender, endQuestions, answers)) {
        options.allowComplete = false;
      }
    });
    model.setValue('q1', '是');
    model.tryComplete();
    expect(model.state).not.toBe('completed');
    expect(currentName(model)).toBe('q2');
    expect(model.getQuestionByName('q2')?.errors.length).toBeGreaterThan(0);
  });

  it('缺题补完后能正常完成', () => {
    const endQuestions: SurveyQuestion[] = [
      { id: 'q1', type: 'single', prompt: '结束吗', options: ['是', '否'], jumps: [{ answer: '是', target: 'end' }] },
      { id: 'q2', type: 'single', prompt: '第二题', options: ['甲', '乙'] },
    ];
    const model = new Model(toSurveyJsJson(endQuestions));
    model.onCompleting.add((sender, options) => {
      const answers = surveyJsDataToAnswers(sender.data, endQuestions);
      if (blockSubmitOnMissing(sender, endQuestions, answers)) {
        options.allowComplete = false;
      }
    });
    model.setValue('q1', '是');
    model.tryComplete();
    expect(model.state).not.toBe('completed');
    model.setValue('q2', '甲');
    model.tryComplete();
    expect(model.state).toBe('completed');
  });

  it('预览页点提交、缺题被跳过：先退预览再跳到缺题并标错', () => {
    // 问卷 #1 的真实结构：q2 喜欢跳 q5，q3/q4 被跳过；预览页里所有题
    // 都不可见，focusQuestion 会直接返回 false，必须先 cancelPreview。
    const previewQuestions: SurveyQuestion[] = [
      { id: 'q2', type: 'single', prompt: '喜不喜欢王瑞', options: ['喜欢', '不喜欢'], jumps: [{ answer: '喜欢', target: 'q5' }, { answer: '不喜欢', target: 'q3' }] },
      { id: 'q3', type: 'single', prompt: '喜不喜欢！', options: ['喜欢', '不喜欢'], jumps: [{ answer: '喜欢', target: 'end' }, { answer: '不喜欢', target: 'q4' }] },
      { id: 'q4', type: 'single', prompt: '？？？喜不喜欢？', options: ['喜欢！', '喜欢！！'], jumps: [{ answer: '喜欢！！', target: 'q5' }, { answer: '喜欢！', target: 'q5' }] },
      { id: 'q5', type: 'rating', prompt: '有多喜欢', max: 5 },
      { id: 'q6', type: 'text', prompt: '王瑞的优点～', max_length: 2000 },
      { id: 'q7', type: 'single', prompt: '谁是世界上最好的人0', options: ['王瑞', '王淼', '千栀'] },
      { id: 'q8', type: 'single', prompt: '王瑞是不是最喜欢王曼芝', options: ['是', '不是'], jumps: [{ answer: '是', target: 'end' }, { answer: '不是', target: 'q9' }] },
      { id: 'q9', type: 'single', prompt: '？啥意思呀？', options: ['是！', '是！！'] },
    ];
    const model = new Model(toSurveyJsJson(previewQuestions));
    model.onCompleting.add((sender, options) => {
      const answers = surveyJsDataToAnswers(sender.data, previewQuestions);
      if (blockSubmitOnMissing(sender, previewQuestions, answers)) {
        options.allowComplete = false;
      }
    });
    model.setValue('q2', '喜欢');
    model.nextPage();
    expect(currentName(model)).toBe('q5');
    model.setValue('q5', 5);
    model.nextPage();
    model.setValue('q6', '测试');
    model.nextPage();
    model.setValue('q7', '王瑞');
    model.nextPage();
    model.setValue('q8', '不是');
    model.nextPage();
    expect(currentName(model)).toBe('q9');
    model.setValue('q9', '是！');
    expect(model.showPreview()).toBe(true);
    expect(model.state).toBe('preview');
    model.tryComplete();
    expect(model.state).toBe('running');
    expect(currentName(model)).toBe('q3');
    expect(model.getQuestionByName('q3')?.errors.length).toBeGreaterThan(0);
  });
});
