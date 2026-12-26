// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { clearGuestEndedReason, readGuestEndedReason, writeGuestEndedReason } from '../guestSession';

// 游客会话结束原因：一次性 sessionStorage 标志（P1-4）。
// 读后清除，只提示一次；非法值不认。
describe('guestSession ended reason', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it('无标志时读到 null', () => {
    expect(readGuestEndedReason()).toBeNull();
  });

  it('过期原因写入后可读一次，第二次读为 null（一次性清除）', () => {
    writeGuestEndedReason('expired');
    expect(readGuestEndedReason()).toBe('expired');
    expect(readGuestEndedReason()).toBeNull();
    expect(sessionStorage.getItem('qz_guest_ended_reason')).toBeNull();
  });

  it('撤销原因同款一次性', () => {
    writeGuestEndedReason('revoked');
    expect(readGuestEndedReason()).toBe('revoked');
    expect(readGuestEndedReason()).toBeNull();
  });

  it('后写的值覆盖先写的值', () => {
    writeGuestEndedReason('expired');
    writeGuestEndedReason('revoked');
    expect(readGuestEndedReason()).toBe('revoked');
  });

  it('clear 直接清除标志', () => {
    writeGuestEndedReason('expired');
    clearGuestEndedReason();
    expect(readGuestEndedReason()).toBeNull();
    expect(sessionStorage.getItem('qz_guest_ended_reason')).toBeNull();
  });

  it('非法值不认且同样清除', () => {
    sessionStorage.setItem('qz_guest_ended_reason', 'something-else');
    expect(readGuestEndedReason()).toBeNull();
    expect(sessionStorage.getItem('qz_guest_ended_reason')).toBeNull();
  });
});
