import { describe, expect, it } from 'vitest';
import { extractQqNumbers, qqFromEmail } from '../qq';

describe('qqFromEmail', () => {
  it('数字 + @qq.com 返回 QQ 号', () => {
    expect(qqFromEmail('123456@qq.com')).toBe('123456');
  });

  it('大小写域名与首尾空格都认', () => {
    expect(qqFromEmail('  123456@QQ.COM  ')).toBe('123456');
  });

  it('非 QQ 邮箱返回空串，不把邮箱原样当 QQ 号', () => {
    expect(qqFromEmail('someone@gmail.com')).toBe('');
    expect(qqFromEmail('123456@163.com')).toBe('');
    expect(qqFromEmail('123456@vip.qq.com')).toBe('');
  });

  it('非数字前缀与空值返回空串', () => {
    expect(qqFromEmail('abc123@qq.com')).toBe('');
    expect(qqFromEmail('')).toBe('');
    expect(qqFromEmail(null)).toBe('');
    expect(qqFromEmail(undefined)).toBe('');
  });
});

describe('extractQqNumbers', () => {
  it('只收 QQ 邮箱，其余跳过并计数', () => {
    expect(extractQqNumbers(['111@qq.com', 'a@gmail.com', '222@qq.com', null, ''])).toEqual({
      qq: ['111', '222'],
      skipped: 3,
    });
  });

  it('同一 QQ 号只留一次', () => {
    expect(extractQqNumbers(['111@qq.com', '111@QQ.com', '111@qq.com'])).toEqual({
      qq: ['111'],
      skipped: 0,
    });
  });

  it('全是非 QQ 邮箱时返回空列表与全部跳过数', () => {
    expect(extractQqNumbers(['a@gmail.com', 'b@163.com'])).toEqual({ qq: [], skipped: 2 });
  });

  it('空输入返回空列表', () => {
    expect(extractQqNumbers([])).toEqual({ qq: [], skipped: 0 });
  });
});
