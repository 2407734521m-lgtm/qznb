import { describe, expect, it } from 'vitest';
import { buildTeamRoster } from './recruitHelpers';

describe('现任团队名单（从职位 holder_names 实时拼）', () => {
  it('按职位顺序出任职人，同一职位多人按 holder_names 顺序', () => {
    expect(
      buildTeamRoster([
        { title: '董事长', holder_names: ['王瑞'] },
        { title: '保安', holder_names: ['李柯', '严浩溢'] },
        { title: '会计', holder_names: [] },
        { title: '男优', holder_names: ['李炫宇'] },
      ]),
    ).toEqual([
      { role: '董事长', name: '王瑞' },
      { role: '保安', name: '李柯' },
      { role: '保安', name: '严浩溢' },
      { role: '男优', name: '李炫宇' },
    ]);
  });

  it('没有任职人的职位跳过；holder_names 为空或缺失都按没人处理', () => {
    expect(
      buildTeamRoster([
        { title: '会计', holder_names: [] },
        { title: '技术总监', holder_names: null },
        { title: '前端工程师' },
      ]),
    ).toEqual([]);
  });

  it('职位名以库为准（静态名单写错的“女优”不会再出现）', () => {
    const roster = buildTeamRoster([{ title: '男优', holder_names: ['李炫宇'] }]);
    expect(roster).toEqual([{ role: '男优', name: '李炫宇' }]);
    expect(roster.some(m => m.role === '女优')).toBe(false);
  });
});
