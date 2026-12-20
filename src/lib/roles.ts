/**
 * 角色类型唯一来源（一致性整改 P1-2，2026-12-20）。
 *
 * 站点角色与群聊角色是两个互不相交的权限域，共用字符串 'admin' 是历史
 * 遗留的命名冲突根源：站点 admin 是内容管理员，群聊 admin 只是群管理员，
 * 绝不能互相推导权限。所有新代码必须用这里的类型与守卫，禁止直接写
 * `role === 'admin'` 之类的跨域字符串比较。
 */

export type SiteRole = 'member' | 'admin' | 'super_admin';
export type GroupRole = 'member' | 'admin' | 'owner';

/** my_role() / profiles.role 返回的值；未知/空值一律按普通成员处理。 */
export function parseSiteRole(value: unknown): SiteRole {
  return value === 'admin' || value === 'super_admin' ? value : 'member';
}

/** 群聊成员表 / group.my_role 返回的值；未知/空值一律按群成员处理。 */
export function parseGroupRole(value: unknown): GroupRole {
  return value === 'admin' || value === 'owner' ? value : 'member';
}

/** 站点管理员（含超管）：能进管理后台、能做站点级管理操作。 */
export function isSiteAdmin(role: unknown): boolean {
  const r = parseSiteRole(role);
  return r === 'admin' || r === 'super_admin';
}

export function isSuperAdmin(role: unknown): boolean {
  return parseSiteRole(role) === 'super_admin';
}

/** 群管理员（含群主）：只能管本群，不能因此获得任何站点权限。 */
export function isGroupAdmin(role: unknown): boolean {
  const r = parseGroupRole(role);
  return r === 'admin' || r === 'owner';
}

export function isGroupOwner(role: unknown): boolean {
  return parseGroupRole(role) === 'owner';
}

export function siteRoleLabel(role: unknown): string {
  switch (parseSiteRole(role)) {
    case 'super_admin':
      return '超级管理员';
    case 'admin':
      return '内容管理员';
    default:
      return '普通成员';
  }
}

export function groupRoleLabel(role: unknown): string {
  switch (parseGroupRole(role)) {
    case 'owner':
      return '群主';
    case 'admin':
      return '群管理员';
    default:
      return '群成员';
  }
}
