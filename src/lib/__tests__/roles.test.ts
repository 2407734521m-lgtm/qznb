import { describe, expect, it } from 'vitest';
import {
  groupRoleLabel,
  isGroupAdmin,
  isSiteAdmin,
  isSuperAdmin,
  parseGroupRole,
  parseSiteRole,
  siteRoleLabel,
} from '../roles';

describe('roles (P1-2)', () => {
  it('站点角色与群聊角色互不推导', () => {
    expect(isSiteAdmin('admin')).toBe(true);
    expect(isSiteAdmin('super_admin')).toBe(true);
    expect(isSiteAdmin('member')).toBe(false);
    expect(isSiteAdmin('owner')).toBe(false); // 群主不是站点管理员
    expect(isSiteAdmin(null)).toBe(false);
    expect(isSuperAdmin('admin')).toBe(false);
    expect(isGroupAdmin('admin')).toBe(true);
    expect(isGroupAdmin('owner')).toBe(true);
    expect(isGroupAdmin('super_admin')).toBe(false); // 超管不是群管理员
  });
  it('未知值回退到最弱角色', () => {
    expect(parseSiteRole('bogus')).toBe('member');
    expect(parseGroupRole(undefined)).toBe('member');
  });
  it('标签分开', () => {
    expect(siteRoleLabel('admin')).toBe('内容管理员');
    expect(siteRoleLabel('super_admin')).toBe('超级管理员');
    expect(siteRoleLabel('member')).toBe('普通成员');
    expect(groupRoleLabel('admin')).toBe('群管理员');
    expect(groupRoleLabel('owner')).toBe('群主');
    expect(groupRoleLabel('member')).toBe('群成员');
  });
});
