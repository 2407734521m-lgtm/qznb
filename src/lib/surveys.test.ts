import { describe, expect, it } from 'vitest';
import {
  findJumpTarget,
  firstMissingQuestion,
  friendlySubmitError,
  isAnswerComplete,
  isNotLoggedInError,
  isResultsNotPublishedError,
  nextQuestionId,
  validateAnswerMessage,
  type SurveyQuestion,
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
