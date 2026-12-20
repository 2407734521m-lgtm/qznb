import { describe, expect, it } from 'vitest';
import { insertAtMention, parseAtQuery, roomSendErrorText } from '../groupChat';

describe('groupChat @ 提及解析', () => {
  it('光标紧跟 @ 后返回空查询', () => {
    expect(parseAtQuery('大家好 @', 5)).toEqual({ start: 4, query: '' });
  });
  it('取最后一个 @ 后的查询串', () => {
    expect(parseAtQuery('hi @千栀', 7)).toEqual({ start: 3, query: '千栀' });
  });
  it('@ 后有空格说明 @ 段已结束', () => {
    expect(parseAtQuery('@千栀 大家好', 9)).toBeNull();
  });
  it('邮箱里的 @ 不触发', () => {
    expect(parseAtQuery('a@b.com', 7)).toBeNull();
  });
  it('插入 @用户名 后补空格', () => {
    expect(insertAtMention('hi @千', 3, 5, '千栀')).toEqual({ text: 'hi @千栀 ', cursor: 7 });
  });
  it('插入 @全体成员 后补空格', () => {
    expect(insertAtMention('@全', 0, 2, '全体成员')).toEqual({ text: '@全体成员 ', cursor: 6 });
  });
});

describe('groupChat 发送失败文案', () => {
  it('群禁言报 42501 时给禁言文案', () => {
    expect(roomSendErrorText({ code: '42501', message: 'you are muted in this group' }))
      .toBe('你已被禁言，暂时无法在本群发言。');
  });
  it('已解散报 22023 时给解散文案', () => {
    expect(roomSendErrorText({ code: '22023', message: 'group is dissolved' }))
      .toBe('该群已解散，无法发送消息。');
  });
  it('认不出的错误返回 null', () => {
    expect(roomSendErrorText({ code: '500', message: 'boom' })).toBeNull();
    expect(roomSendErrorText(null)).toBeNull();
  });
});
