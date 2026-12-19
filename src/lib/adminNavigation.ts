export interface AdminNavGroup {
  label: string;
  description: string;
  ids: readonly string[];
}

/**
 * 后台唯一导航分组表：38 个页签各出现一次。
 * 整理原则：先按“现在要处理什么”找入口，再按业务对象细分；
 * 审核中心是统一待办入口，专项页只做细查；沟通中心负责发送，
 * 通知中心负责查记录，避免同名功能不知道去哪一页。
 */
export const ADMIN_NAV_GROUPS: readonly AdminNavGroup[] = [
  {
    label: '工作台',
    description: '先看全局、待办与趋势',
    ids: ['overview', 'opsStudio', 'analytics'],
  },
  {
    label: '待处理',
    description: '统一队列优先，表白/歌声/段位审核紧跟其后',
    ids: [
      'reviewCenter', 'loveWall', 'songWall', 'game',
      'moderate', 'feedback', 'approvals', 'authorizedRequests',
    ],
  },
  {
    label: '成员与权限',
    description: '账号、邀请与自己的安全设置',
    ids: ['accounts', 'invite', 'mySecurity'],
  },
  {
    label: '内容与活动',
    description: '班级内容、公告、活动与招聘',
    ids: ['contentManager', 'board', 'events', 'recruit', 'musicDownloads', 'musicShared', 'cardsAdmin'],
  },
  {
    label: '消息触达',
    description: '发送在沟通中心，记录在通知中心',
    ids: ['communication', 'broadcast', 'notifications', 'bulkEmail', 'zhiOrders', 'coupleQuiz'],
  },
  {
    label: '系统与发布',
    description: '应用、版本、备份、安全与设置',
    ids: [
      'appCenter', 'nativeAppCenter', 'appClickStats', 'release', 'backups', 'logs',
      'security', 'system', 'guestAccess', 'settings', 'test',
    ],
  },
] as const;

export const ADMIN_TAB_SHORT_LABELS: Record<string, string> = {
  overview: '总览',
  opsStudio: '指挥台',
  analytics: '数据',
  reviewCenter: '待处理',
  moderate: '审核',
  loveWall: '表白',
  songWall: '歌声',
  game: '段位',
  feedback: '反馈',
  approvals: '审批',
  authorizedRequests: '开盒',
  accounts: '账号',
  invite: '邀请码',
  mySecurity: '安全',
  contentManager: '内容',
  board: '公告',
  events: '活动',
  recruit: '招聘',
  musicDownloads: '下载',
  musicShared: '共享',
  cardsAdmin: '贺卡',
  communication: '沟通',
  broadcast: '广播',
  notifications: '通知',
  bulkEmail: '邮件',
  zhiOrders: '工单',
  coupleQuiz: '问答',
  appCenter: '应用',
  nativeAppCenter: '原生',
  appClickStats: '点击',
  release: '版本',
  backups: '备份',
  logs: '日志',
  security: '防护',
  system: '监控',
  guestAccess: '游客',
  settings: '设置',
  test: '测试',
};

export function adminGroupFor(id: string): string {
  return ADMIN_NAV_GROUPS.find(group => group.ids.includes(id))?.label ?? '管理功能';
}
