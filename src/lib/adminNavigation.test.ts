import { describe, expect, it } from 'vitest';
import {
  ADMIN_NAV_GROUPS,
  ADMIN_TAB_SHORT_LABELS,
  adminGroupFor,
} from './adminNavigation';

const EXPECTED_TAB_IDS = [
  'overview', 'opsStudio', 'analytics', 'backups', 'release', 'appCenter',
  'nativeAppCenter', 'appClickStats', 'recruit', 'accounts', 'invite', 'moderate', 'reviewCenter',
  'contentManager', 'loveWall', 'authorizedRequests', 'songWall',
  'musicDownloads', 'musicShared', 'bulkEmail', 'communication', 'broadcast', 'notifications', 'feedback',
  'zhiOrders', 'coupleQuiz', 'cardsAdmin', 'game', 'board', 'events', 'logs',
  'mySecurity', 'security', 'approvals', 'system', 'guestAccess', 'settings',
  'test',
];

describe('admin navigation organization', () => {
  it('places every admin tab in exactly one group', () => {
    const ids = ADMIN_NAV_GROUPS.flatMap(group => [...group.ids]);
    expect(ids).toHaveLength(EXPECTED_TAB_IDS.length);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual([...EXPECTED_TAB_IDS].sort());
  });

  it('keeps unified queues before specialist pages', () => {
    const pending = ADMIN_NAV_GROUPS.find(group => group.label === '待处理');
    expect(pending?.ids[0]).toBe('reviewCenter');
    // 表白/歌声/段位三个墙的审核紧跟统一队列之后（2026-12-12 用户令
    // 「表白墙那些审核放一起」），举报/回收站的审核排在其后。
    expect(pending?.ids.slice(0, 4)).toEqual(['reviewCenter', 'loveWall', 'songWall', 'game']);
    expect(adminGroupFor('moderate')).toBe('待处理');
    expect(adminGroupFor('communication')).toBe('消息触达');
    expect(adminGroupFor('notifications')).toBe('消息触达');
  });

  it('has a short mobile label for every tab', () => {
    for (const id of EXPECTED_TAB_IDS) {
      expect(ADMIN_TAB_SHORT_LABELS[id]).toBeTruthy();
      expect(ADMIN_TAB_SHORT_LABELS[id].length).toBeLessThanOrEqual(4);
    }
  });
});
