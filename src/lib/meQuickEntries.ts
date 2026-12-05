import type { SettingIconName } from '../components/SettingIcon';

/**
 * 个人中心快捷入口：把设置页里最常用的 6 个入口直接放到 /me，
 * 不用先进设置再找。其余入口（账号与安全、隐私、灵动岛、通知、
 * 字体大小等）仍在设置页里。
 * 「我的主页」经身份卡头像/个人主页按钮进入、「我的相册」经数据格
 * 「照片」进入，不再重复占快捷入口位置（功能不删）。
 */
export type MeQuickEntry = {
  label: string;
  icon: SettingIconName;
  /** 入口目标路径（当前 6 个均为固定路径）。 */
  href: (me: string) => string;
};

export const ME_QUICK_ENTRIES: MeQuickEntry[] = [
  { label: '编辑资料', icon: 'settings', href: () => '/me/edit?sec=base' },
  { label: '内容日历', icon: 'calendar', href: () => '/calendar' },
  { label: '热门特效', icon: 'palette', href: () => '/hot' },
  { label: '我的留言', icon: 'chat', href: () => '/me/greetings' },
  { label: '活动', icon: 'play', href: () => '/events' },
  { label: '我的内容管理', icon: 'content', href: () => '/me/content' },
];
