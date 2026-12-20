import { describe, expect, it } from 'vitest';
import {
  CREDIT_DAILY_RECOVERY_CLEAN_DAYS,
  CREDIT_DAILY_RECOVERY_POINTS,
  CREDIT_INITIAL_SCORE,
  CREDIT_MUTE_POINTS,
  CREDIT_REPORT_UPHELD_POINTS,
  CREDIT_RESTORE_THRESHOLD,
  CREDIT_RESTRICT_THRESHOLD,
  creditEventLabel,
  creditLevelName,
  formatCreditDelta,
  parseCreditEventRow,
  parseMyCredit,
} from './credit';

describe('credit lib（工单 #55 第 12 批，契约 §3/§4）', () => {
  it('阈值与分值与契约 §3 一致', () => {
    expect(CREDIT_INITIAL_SCORE).toBe(100);
    expect(CREDIT_REPORT_UPHELD_POINTS).toBe(-10);
    expect(CREDIT_MUTE_POINTS).toBe(-15);
    expect(CREDIT_DAILY_RECOVERY_POINTS).toBe(2);
    expect(CREDIT_DAILY_RECOVERY_CLEAN_DAYS).toBe(7);
    expect(CREDIT_RESTRICT_THRESHOLD).toBe(60);
    expect(CREDIT_RESTORE_THRESHOLD).toBe(70);
  });

  it('等级名：服务端名字为准，缺失时按数字兜底', () => {
    expect(creditLevelName(0, '新手')).toBe('新手');
    expect(creditLevelName(3, '活跃')).toBe('活跃');
    expect(creditLevelName(2, null)).toBe('成员');
    expect(creditLevelName(4, '')).toBe('领袖');
    expect(creditLevelName(9, null)).toBe('新手');
  });

  it('事件文案：四种类型都有中文名，未知类型原样返回', () => {
    expect(creditEventLabel('report_upheld')).toBe('举报成立');
    expect(creditEventLabel('mute')).toBe('禁言');
    expect(creditEventLabel('manual_adjust')).toBe('手动调整');
    expect(creditEventLabel('daily_recovery')).toBe('每日回分');
    expect(creditEventLabel('something_else')).toBe('something_else');
  });

  it('分值带符号：正数加 +，负数原样', () => {
    expect(formatCreditDelta(2)).toBe('+2');
    expect(formatCreditDelta(-10)).toBe('-10');
    expect(formatCreditDelta(0)).toBe('0');
  });

  it('parseCreditEventRow：完整行能解析，history 快照（无 id）记 null', () => {
    expect(parseCreditEventRow({
      id: 1, event_type: 'report_upheld', points: -10,
      ref_type: 'report', ref_id: '123', reason: '举报成立', created_at: '2026-12-20T10:00:00Z',
    })).toEqual({
      id: 1, event_type: 'report_upheld', points: -10,
      ref_type: 'report', ref_id: '123', reason: '举报成立', created_at: '2026-12-20T10:00:00Z',
    });
    expect(parseCreditEventRow({
      event_type: 'daily_recovery', points: 2, ref_type: null, ref_id: null,
      reason: null, created_at: '2026-12-20T03:05:00Z',
    })).toEqual({
      id: null, event_type: 'daily_recovery', points: 2,
      ref_type: null, ref_id: null, reason: null, created_at: '2026-12-20T03:05:00Z',
    });
    expect(parseCreditEventRow({ event_type: 'unknown', points: 1, created_at: '2026-12-20T10:00:00Z' })).toBeNull();
    expect(parseCreditEventRow({ event_type: 'mute', points: -15 })).toBeNull();
    expect(parseCreditEventRow(null)).toBeNull();
  });

  it('parseMyCredit：契约 §4 完整形状能解析，坏形状返回 null', () => {
    const parsed = parseMyCredit({
      profile_id: 'u1', username: 'qianzhi', display_name: '千栀', avatar_path: null,
      score: 90, level: 2, level_name: '成员', manual_level: null,
      last_violation_at: '2026-12-10T08:00:00Z', consecutive_clean_days: 10, report_weight: 3,
      allows: { post_image: true, post_link: true },
      history: [{ event_type: 'report_upheld', points: -10, ref_type: 'report', ref_id: '123', reason: '举报成立', created_at: '2026-12-10T08:00:00Z' }],
      recent_events: [{ id: 5, event_type: 'report_upheld', points: -10, ref_type: 'report', ref_id: '123', reason: '举报成立', created_at: '2026-12-10T08:00:00Z' }],
    });
    expect(parsed?.score).toBe(90);
    expect(parsed?.level_name).toBe('成员');
    expect(parsed?.consecutive_clean_days).toBe(10);
    expect(parsed?.report_weight).toBe(3);
    expect(parsed?.allows).toEqual({ post_image: true, post_link: true });
    expect(parsed?.history).toHaveLength(1);
    expect(parsed?.history[0].id).toBeNull();
    expect(parsed?.recent_events[0].id).toBe(5);
    expect(parseMyCredit(null)).toBeNull();
    expect(parseMyCredit({ score: 100, level: 1 })).toBeNull();
    expect(parseMyCredit({ profile_id: 'u1', score: 'x', level: 1 })).toBeNull();
  });
});
