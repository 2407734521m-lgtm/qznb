/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest';
import { ICON_PATHS } from './AdminWorkspace';
import { ADMIN_NAV_GROUPS } from '../lib/adminNavigation';

describe('AdminWorkspace 图标', () => {
  it('37 个后台页签都有图标', () => {
    const ids = ADMIN_NAV_GROUPS.flatMap(group => [...group.ids]);
    expect(ids).toHaveLength(37);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(ICON_PATHS[id], `缺少图标：${id}`).toBeTruthy();
    }
  });

  it('应用管理用手机外框加下载箭头图标', () => {
    expect(ICON_PATHS.appCenter).toBe(
      'M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z M11 18h2 M12 7v5 M9.5 10.5L12 13l2.5-2.5',
    );
  });
});
