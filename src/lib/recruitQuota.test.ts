import { describe, expect, it } from 'vitest';
import {
  describeQuotaRequestError,
  isPositionFull,
  isValidQuotaIncreaseCount,
  positionOccupied,
} from './recruitHelpers';

describe('扩招申请纯函数', () => {
  it('已占名额直接取去重后的人数，满员判断与线上口径一致', () => {
    expect(positionOccupied(1)).toBe(1);
    expect(positionOccupied(2)).toBe(2);
    expect(isPositionFull(1, 1)).toBe(true);
    expect(isPositionFull(2, 1)).toBe(false);
    expect(isPositionFull(1, 0)).toBe(false);
    expect(isPositionFull(2, 0)).toBe(false);
  });

  it('增加名额只能是 1 到 10 人', () => {
    expect(isValidQuotaIncreaseCount(1)).toBe(true);
    expect(isValidQuotaIncreaseCount(10)).toBe(true);
    expect(isValidQuotaIncreaseCount(0)).toBe(false);
    expect(isValidQuotaIncreaseCount(11)).toBe(false);
    expect(isValidQuotaIncreaseCount(1.5)).toBe(false);
  });

  it('提交失败文案映射', () => {
    expect(describeQuotaRequestError('position not full')).toBe('这个职位还有名额，不用申请增加名额。');
    expect(describeQuotaRequestError('already requested')).toBe(
      '这个 QQ 邮箱已经提交过这个职位的扩招申请，正在审核中，请耐心等一下。',
    );
    expect(describeQuotaRequestError('bad count')).toBe('增加名额只能是 1 到 10 人。');
    expect(describeQuotaRequestError('邮箱验证服务尚未上线，请稍后再试。')).toBe('邮箱验证服务尚未上线，请稍后再试。');
    expect(describeQuotaRequestError('验证码错误或已过期，请重新申请验证码。')).toBe(
      '验证码错误或已过期，请重新申请验证码。',
    );
    expect(describeQuotaRequestError('')).toBe('提交失败，请稍后重试。');
  });
});
