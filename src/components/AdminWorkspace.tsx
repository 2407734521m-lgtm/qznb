import { BRAND_NAME } from '../lib/brand';
import BrandMark from './BrandMark';
import { supabase } from '../lib/supabase';
import {
  ADMIN_PREFERENCES_EVENT,
  loadAdminPreferences,
  updateAdminPreferences,
  type AdminPreferences,
} from '../lib/adminPreferences';
import { ADMIN_NAV_GROUPS, ADMIN_TAB_SHORT_LABELS, adminGroupFor } from '../lib/adminNavigation';
import AdminPageHeader from './admin-pro/AdminPageHeader';
import { applyFontSize, readFontSize, FONT_SIZES, type FontSize } from '../lib/fontSize';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { useScrollLock } from '../lib/useScrollLock';
import { alertDialog, confirmDialog } from '../lib/dialog';
import { ensureFxScrollPause } from './fx/scrollPause';
import './dg/dg.css';

type AdminTab = [string, string, boolean];

interface AdminWorkspaceProps {
  tabs: AdminTab[];
  activeTab: string;
  onSelect: (id: string) => void;
  onLogout: () => void;
  isSuper: boolean;
  memberSearch: string;
  onMemberSearchChange: (value: string) => void;
  onMemberSearchSubmit: () => void;
  onRefresh?: () => void;
  children: ReactNode;
}

// 外部入口：id 仍登记在 Admin.tsx 的 TABS_ALL（沿用同一套超管门控），
// 但点击不切页签，而是新窗口打开外部后台。Admin.tsx 的 switchTab 也读
// 这张表兜底，避免任何入口把外部 id 当页签切出空白页。
export const ADMIN_EXTERNAL_LINKS: Record<string, string> = {
  cardsAdmin: 'https://cards.qianzhi.pw/admin',
};

const NAV_GROUPS = ADMIN_NAV_GROUPS;

export const ICON_PATHS: Record<string, string> = {
  overview: 'M3 3h7v7H3z M14 3h7v5h-7z M14 12h7v9h-7z M3 14h7v7H3z',
  opsStudio: 'M4 4h16v16H4z M4 9h16 M9 9v11 M7 6.5h.01 M16 14l2 2 4-4',
  analytics: 'M4 19V5 M4 19h17 M8 15l3-4 3 2 5-7',
  accounts: 'M16 20v-1.5a4.5 4.5 0 0 0-4.5-4.5h-4A4.5 4.5 0 0 0 3 18.5V20 M9.5 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7 M17 4.2a3.5 3.5 0 0 1 0 6.6 M17 14h.5a4.5 4.5 0 0 1 4.5 4.5V20',
  invite: 'M12 5v14 M5 12h14 M4 4h16v16H4z',
  mySecurity: 'M6 11V7a6 6 0 1 1 12 0v4 M4 11h16v10H4z M12 15v3',
  approvals: 'M5 12l4 4L19 6 M3 3h18v18H3z',
  moderate: 'M4 5h16 M4 12h16 M4 19h10 M7 2v6 M17 9v6',
  reviewCenter: 'M9 11l3 3L22 4 M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
  contentManager: 'M12 2l9 5-9 5-9-5z M3 12l9 5 9-5 M3 17l9 5 9-5',
  musicDownloads: 'M12 3v10 M7 8l5 5 5-5 M4 21h16',
  musicShared: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h3v3h-3z M20 14v.01 M14 20v.01 M20 20v.01',
  notifications: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9 M13.7 21a2 2 0 0 1-3.4 0',
  loveWall: 'M20.8 8.7c0 5.2-8.8 10.3-8.8 10.3S3.2 13.9 3.2 8.7A4.7 4.7 0 0 1 12 6.2a4.7 4.7 0 0 1 8.8 2.5z',
  songWall: 'M9 18V5l12-2v13 M9 18a3 3 0 1 1-3-3c1.7 0 3 1.3 3 3z M21 16a3 3 0 1 1-3-3c1.7 0 3 1.3 3 3z',
  authorizedRequests: 'M12 3v18 M3 12h18 M5 5l14 14 M19 5L5 19',
  board: 'M4 4h16v12H7l-3 3z M8 8h8 M8 12h5',
  events: 'M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16',
  game: 'M6 8h12a4 4 0 0 1 3.7 5.5l-1.1 2.8a2.5 2.5 0 0 1-4.3.7L14.5 15h-5l-1.8 2a2.5 2.5 0 0 1-4.3-.7l-1.1-2.8A4 4 0 0 1 6 8z M7 11v4 M5 13h4 M16 12h.01 M18.5 14h.01',
  communication: 'M4 5h16v11H8l-4 4z M8 9h8 M8 12h5',
  bulkEmail: 'M3 5h18v14H3z M3 6l9 7 9-7',
  broadcast: 'M4 10v4h3l7 5V5l-7 5H4z M18 9a4 4 0 0 1 0 6 M20.5 6.5a8 8 0 0 1 0 11',
  feedback: 'M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z',
  zhiOrders: 'M9 11l3 3L22 4 M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
  coupleQuiz: 'M20.8 8.7c0 5.2-8.8 10.3-8.8 10.3S3.2 13.9 3.2 8.7A4.7 4.7 0 0 1 12 6.2a4.7 4.7 0 0 1 8.8 2.5z M8 12h3l1.5-3 2 5L16 12h1',
  backups: 'M4 7h16 M4 12h16 M4 17h16 M7 4v6 M17 14v6',
  appClickStats: 'M4 20V10 M10 20V4 M16 20v-7 M22 20H2',
  appCenter: 'M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z M11 18h2 M12 7v5 M9.5 10.5L12 13l2.5-2.5',
  nativeAppCenter: 'M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z M12 7v6 M9.5 10.5L12 13l2.5-2.5 M11 18h2',
  recruit: 'M3 7h18v13H3z M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2 M3 13h18 M9 3v4 M15 3v4',
  cardsAdmin: 'M12 7c-1.5 0-4-1-4-2.5C8 3 9.5 2.5 10.5 3.5c.8.8 1.5 3.5 1.5 3.5z M12 7c1.5 0 4-1 4-2.5C16 3 14.5 2.5 13.5 3.5c-.8.8-1.5 3.5-1.5 3.5z M3 7h18v4H3z M5 11v10h14V11 M12 7v14',
  external: 'M14 4h6v6 M20 4L11 13 M19 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h6',
  release: 'M12 3v12 M7 10l5 5 5-5 M4 20h16',
  logs: 'M5 4h14v16H5z M8 8h8 M8 12h8 M8 16h5',
  security: 'M12 3l8 3v5c0 5-3.5 8-8 10-4.5-2-8-5-8-10V6z M9 12l2 2 4-4',
  system: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.8 1.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5v.1h-2.6v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1-1.8-1.8.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H6.4v-2.6h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1 1.8-1.8.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.5v-.1H15v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1 1.8 1.8-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.5 1h.1V14h-.1a1.7 1.7 0 0 0-1.5 1z',
  guestAccess: 'M12 3v3 M12 18v3 M3 12h3 M18 12h3 M5.6 5.6l2.1 2.1 M16.3 16.3l2.1 2.1 M18.4 5.6l-2.1 2.1 M7.7 16.3l-2.1 2.1 M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M19 13.5a7.4 7.4 0 0 0 0-3l2-1.5-2-3.5-2.4 1a7.5 7.5 0 0 0-2.6-1.5L13.6 2h-4l-.4 3a7.5 7.5 0 0 0-2.6 1.5l-2.4-1-2 3.5 2 1.5a7.4 7.4 0 0 0 0 3l-2 1.5 2 3.5 2.4-1a7.5 7.5 0 0 0 2.6 1.5l.4 3h4l.4-3a7.5 7.5 0 0 0 2.6-1.5l2.4 1 2-3.5z',
  test: 'M8 3h8 M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6A2 2 0 0 0 19 18l-5-9V3 M8 15h8',
  menu: 'M3 6h18 M3 12h18 M3 18h18',
  star: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3',
  logout: 'M10 17l5-5-5-5 M15 12H3 M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7',
  chevron: 'M9 18l6-6-6-6',
  close: 'M18 6L6 18 M6 6l12 12',
  panel: 'M4 4h16v16H4z M9 4v16',
};

function AdminIcon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={ICON_PATHS[name] ?? ICON_PATHS.overview} />
    </svg>
  );
}

function groupFor(id: string) {
  return adminGroupFor(id);
}

function descriptionFor(id: string) {
  const descriptions: Record<string, string> = {
    overview: '先看今天要处理什么，再进对应队列。',
    opsStudio: '150 个运营工具：巡检、优先级、简报、导出、健康、安全与班级活动。',
    analytics: '看趋势和增长；即时待办去「待处理」或指挥台。',
    accounts: '管理成员账号、角色、状态与使用权限。',
    invite: '管理邀请入口与注册邀请码。',
    mySecurity: '只管你自己的账号：登录名、主站密码、后台独立密码与二级密码。',
    approvals: '集中处理需要超级管理员审批的申请。',
    moderate: '帖子、评论、举报与回收站的专项处理；统一队列先去「待处理」。',
    reviewCenter: '所有待审队列的统一入口；需要细查时再进表白、歌声等专项页。',
    contentManager: '管理相册照片、时间线、心愿与时光胶囊：隐藏、恢复、删除与撤销删除。',
    musicDownloads: '查看成员下载音乐的记录。',
    musicShared: '扫码绑定五平台共享账号，供未绑自己账号的用户搜歌试听；可启停、解绑并看用量。',
    notifications: '查看站内通知记录与已读状态；发送广播和弹窗去「沟通中心」。',
    loveWall: '管理表白墙内容与发布状态。',
    songWall: '管理匿名歌声投稿与审核状态。',
    authorizedRequests: '查看并处理经过授权的申请队列。',
    board: '发布和维护站点公告与首页内容。',
    events: '管理社区活动与活动参与情况。',
    game: '维护游戏段位资料和相关审核。',
    communication: '发送弹窗广播、定向消息与预约发布；通知记录查询在「通知中心」。',
    broadcast: '管理弹窗广播、预约发布与回执统计。',
    bulkEmail: '管理面向成员的邮件通知。',

    feedback: '查看成员反馈、建议与问题报告。',
    zhiOrders: '给栀提交改站工单：先提交、再确认，确认后才执行。',
    coupleQuiz: '查看「小陈想问」的答题记录：每道题的答案与停留时间，含未答完进度。',
    backups: '查看备份任务与恢复点。',
    release: '查看网站部署历史与当前构建；App 发版去「应用管理」。',
    appCenter: '发布 App 版本、强制更新与软件公告；点击数据在「软件点击统计」。',
    nativeAppCenter: '发布 Android 原生版：版本号、SHA-256 与文件大小校验，历史保留。',
    appClickStats: '只看软件点击数据；发布新版去「应用管理」。',
    recruit: '管理瑞氏集团招聘职位与应聘申请，审核通过后发送录用通知邮件。',
    cardsAdmin: '圣诞贺卡站后台：查看信件、打开记录与点击统计（新窗口打开）。',
    logs: '审查重要管理操作和系统日志。',
    security: '全站防护：敏感词、限流、命中记录与异常成员提醒。',
    system: '系统监控：数据库、在线连接、备份与邮件等运行状态。',
    guestAccess: '只管游客：入口、浏览时长、开放计划与公开范围。',
    settings: '全站开关与维护模式；游客细则在「游客管理」。',
    test: '执行管理端测试与回归检查。',
  };
  return descriptions[id] ?? `管理 ${BRAND_NAME} 站点的相关功能。`;
}

const TAB_ALIASES: Record<string, string> = {
  overview: 'zl zonglan home 首页',
  opsStudio: 'yy zht yunying zhihuitai 工具 巡检 简报 导出',
  analytics: 'sjfx shuju fenxi 数据 统计',
  accounts: 'zhgl zhanghao 成员 账号',
  invite: 'yqm yaoqingma 邀请',
  approvals: 'spzx shenpi 审批',
  moderate: 'sh jb shenhe jubao 举报 审核',
  reviewCenter: 'shzx jb shenhe zhongxin jubao 待办 队列 举报',
  contentManager: 'nrgl neirong 相册 内容',
  loveWall: 'bbq biaobai 表白',
  songWall: 'gsq gesheng 歌声',
  musicShared: 'gxzh gongxiang zhanghao 共享账号 扫码 试听 网易云 酷狗 QQ 汽水 波点',
  musicDownloads: 'yyzx yinyue xiazai 音乐 下载 记录',
  notifications: 'tz tongzhi 通知 记录 已读',
  authorizedRequests: 'kh sq shenqing kaihe 开盒 授权 申请',
  game: 'yxdw youxi duanwei 游戏 段位',
  coupleQuiz: 'qlwd qinglv wenda 问答 答题',
  cardsAdmin: 'sdhk shengdan heka 圣诞 贺卡 信件',
  appClickStats: 'rjdj dianji tongji 软件 点击 统计',
  mySecurity: 'wdaq wode anquan 我的 安全 密码',
  test: 'cs ceshi 测试 回归',
  board: 'gg gonggao 公告',
  events: 'hd huodong 活动',
  communication: 'gtzx goutong 广播 弹窗 消息',
  broadcast: 'gb guangbo 广播 弹窗 预约 回执',
  bulkEmail: 'plyj youjian 邮件',
  feedback: 'fk fankui 反馈',
  zhiOrders: 'gd gongdan 工单',
  backups: 'bf beifen 备份 恢复',
  release: 'bbfb banben 发布 部署',
  appCenter: 'yygl app 软件 应用',
  nativeAppCenter: 'ysb yuansheng 原生 native compose 安卓 android 发布',
  logs: 'rz rizhi 日志 审计',
  security: 'aqfh anquan 安全 敏感词',
  system: 'xtjk xitong 监控 健康',
  settings: 'sz shezhi 设置',
  recruit: 'zp zhaopin 招聘',
  guestAccess: 'ykgl youke 游客',
};

type CommandAction = {
  id: string;
  label: string;
  group: string;
  description: string;
  run: () => void;
};

type RecordResult = {
  id: string;
  label: string;
  group: string;
  description: string;
  tab: string;
  memberQuery?: string;
  // wo55-297：记录的创建时间（各表/RPC 返回的 created_at；16 类均已核对
  // 返回该字段），供「只搜最近 7 天」开关按创建时间过滤。
  createdAt?: string | null;
};

// wo55-145 命令面板搜索范围：16 类记录分类，与下方 Promise.allSettled 的 17 项
// 查询一一对应（招聘记录对应申请与职位两项 RPC）；禁用分类的查询不发请求。
const SEARCH_SCOPES = [
  { key: 'members', label: '成员记录' },
  { key: 'posts', label: '动态记录' },
  { key: 'feedbacks', label: '反馈记录' },
  { key: 'events', label: '活动记录' },
  { key: 'workOrders', label: '工单记录' },
  { key: 'love', label: '表白记录' },
  { key: 'song', label: '歌声记录' },
  { key: 'reports', label: '举报记录' },
  { key: 'board', label: '公告记录' },
  { key: 'invite', label: '邀请码记录' },
  { key: 'game', label: '段位记录' },
  { key: 'logs', label: '日志记录' },
  { key: 'musicDownloads', label: '音乐下载记录' },
  { key: 'recruit', label: '招聘记录' },
  { key: 'quiz', label: '问答记录' },
  { key: 'approvals', label: '审批记录' },
] as const;

export default function AdminWorkspace({
  tabs,
  activeTab,
  onSelect,
  onLogout,
  isSuper,
  memberSearch,
  onMemberSearchChange,
  onMemberSearchSubmit,
  onRefresh,
  children,
}: AdminWorkspaceProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem('qznb-admin-sidebar-collapsed') === '1'; } catch { return false; }
  });
  const [preferences, setPreferences] = useState<AdminPreferences>(loadAdminPreferences);
  const [recordResults, setRecordResults] = useState<RecordResult[]>([]);
  // wo55-162：搜索结果按类型分组计数，点类型只看该类（null = 全部类型）；
  // 换搜索词时自动恢复全部类型（见下方 query 的 useEffect）。
  const [recordGroupFilter, setRecordGroupFilter] = useState<string | null>(null);
  // wo55-233：搜索结果视图切换（全部 / 仅记录 / 仅快捷动作；默认全部）。
  const [resultView, setResultView] = useState<'all' | 'records' | 'actions'>('all');
  // wo55-297：只搜最近 7 天开关（默认关；打开时只显示创建时间在近 7 天内的
  // 记录）。与搜索范围开关一样跨查询保留，不随换词重置；分组计数、导出、
  // 键盘导航与渲染都以过滤后的结果为准。
  const [recentOnly, setRecentOnly] = useState(false);
  // wo55-328：全局搜索结果排序切换（相关度默认 / 最新在前 / 最早在前）。
  // 相关度默认 = 原有顺序（各类按搜索范围顺序、类内按创建时间倒序）；按时间
  // 排序时按每条记录的 createdAt（各表/RPC 返回的 created_at，16 类均有），
  // 无创建时间（createdAt 为空）的记录排最后，不编造时间。与搜索范围开关、
  // 仅记录/仅快捷动作视图、只搜最近 7 天叠加；换搜索词不重置（同 wo55-297）。
  const [searchSort, setSearchSort] = useState<'relevance' | 'newest' | 'oldest'>('relevance');
  const [recordSearching, setRecordSearching] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [showBackTop, setShowBackTop] = useState(false);
  const goSequenceAt = useRef(0);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('qznb-admin-collapsed-groups') || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch { return {}; }
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => {
    try { const value = JSON.parse(localStorage.getItem('qznb-admin-favorites') || '[]'); return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []; } catch { return []; }
  });
  const [recentIds, setRecentIds] = useState<string[]>(() => {
    try { const value = JSON.parse(localStorage.getItem('qznb-admin-recent') || '[]'); return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string').slice(0, 8) : []; } catch { return []; }
  });
  // wo55-112：最近搜索词（与 qznb-admin-recent 最近访问分开存，只存查询词）。
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try { const value = JSON.parse(localStorage.getItem('qznb-admin-recent-searches') || '[]'); return Array.isArray(value) ? value.filter((term): term is string => typeof term === 'string').slice(0, 8) : []; } catch { return []; }
  });
  // wo55-146：最近搜索词的搜索时间（词→ISO 时间，与最近搜索词分开存；老词没有时间时导出该列留空，不编造）。
  const [recentSearchTimes, setRecentSearchTimes] = useState<Record<string, string>>(() => {
    try { const value = JSON.parse(localStorage.getItem('qznb-admin-recent-search-times') || '{}'); return value && typeof value === 'object' ? value as Record<string, string> : {}; } catch { return {}; }
  });
  // wo55-234：置顶的最近搜索词（存 qznb-admin-pinned-searches，最多 3 条；
  // 只存词本身；展示时排在最近搜索区最前并带已置顶标记，词不在最近搜索
  // 里时不单独展示，重搜该词后会重新回到最前并带标记）。
  const [pinnedSearches, setPinnedSearches] = useState<string[]>(() => {
    try { const value = JSON.parse(localStorage.getItem('qznb-admin-pinned-searches') || '[]'); return Array.isArray(value) ? value.filter((term): term is string => typeof term === 'string').slice(0, 3) : []; } catch { return []; }
  });
  // wo55-145：搜索范围开关（默认全启用；存 qznb-admin-search-scopes，缺失的键按启用计）。
  const [searchScopes, setSearchScopes] = useState<Record<string, boolean>>(() => {
    let stored: Record<string, boolean> = {};
    try {
      const parsed = JSON.parse(localStorage.getItem('qznb-admin-search-scopes') || '{}');
      if (parsed && typeof parsed === 'object') stored = parsed as Record<string, boolean>;
    } catch { /* storage may be disabled */ }
    const next: Record<string, boolean> = {};
    SEARCH_SCOPES.forEach(scope => { next[scope.key] = stored[scope.key] !== false; });
    return next;
  });
  const enabledScopeCount = SEARCH_SCOPES.filter(scope => searchScopes[scope.key] !== false).length;
  // wo55-184：搜索范围一键全部启用/禁用（仍走已有 searchScopes 持久化
  // useEffect 存 qznb-admin-search-scopes；缺失的键按启用计，见初始化）。
  function setAllSearchScopes(enabled: boolean) {
    const next: Record<string, boolean> = {};
    SEARCH_SCOPES.forEach(scope => { next[scope.key] = enabled; });
    setSearchScopes(next);
  }
  // wo55-162：各类型命中数（按 recordResults 的 group 字段分组计数），
  // 按搜索范围开关的 16 类顺序排，只显示有命中的类型；招聘记录含申请与职位两项。
  // wo55-233：仅快捷动作视图下没有可见记录，分组计数为空（与导出同一口径）。
  // wo55-297：分组计数以「只搜最近 7 天」过滤后的结果为准（与导出同一口径）。
  const recentRecordResults = useMemo(() => {
    if (!recentOnly) return recordResults;
    const cutoff = Date.now() - 7 * 86400 * 1000;
    return recordResults.filter(item => item.createdAt && Date.parse(item.createdAt) >= cutoff);
  }, [recordResults, recentOnly]);
  const recordGroupCounts = useMemo(() => {
    const base = resultView === 'actions' ? [] : recentRecordResults;
    return SEARCH_SCOPES.map(scope => {
      const count = base.filter(item => item.group === scope.label).length;
      return { label: scope.label, count };
    }).filter(entry => entry.count > 0);
  }, [recentRecordResults, resultView]);
  // wo55-162：按类型过滤后的结果（键盘导航、渲染与导出都以这份为准）。
  const displayedRecordResults = useMemo(() => (
    recordGroupFilter ? recentRecordResults.filter(item => item.group === recordGroupFilter) : recentRecordResults
  ), [recentRecordResults, recordGroupFilter]);
  // wo55-233：视图切换后的可见记录（仅快捷动作视图下为空；导出、计数文案、
  // 渲染与键盘导航都以这份为准）。
  // wo55-328：再按排序切换重排——相关度默认保持原有顺序；最新/最早在前按
  // createdAt 排，无创建时间的记录排最后（不编造时间）。
  const visibleRecordResults = useMemo(() => {
    const base = resultView === 'actions' ? [] : displayedRecordResults;
    if (searchSort === 'relevance') return base;
    return [...base].sort((a, b) => {
      const ta = a.createdAt ? Date.parse(a.createdAt) : NaN;
      const tb = b.createdAt ? Date.parse(b.createdAt) : NaN;
      if (Number.isNaN(ta) && Number.isNaN(tb)) return 0;
      if (Number.isNaN(ta)) return 1;
      if (Number.isNaN(tb)) return -1;
      return searchSort === 'newest' ? tb - ta : ta - tb;
    });
  }, [resultView, displayedRecordResults, searchSort]);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [fontSize, setFontSize] = useState<FontSize>(readFontSize);
  const commandInput = useRef<HTMLInputElement>(null);
  const commandDialog = useRef<HTMLElement>(null);
  const commandTrigger = useRef<HTMLButtonElement>(null);
  const [todoCounts, setTodoCounts] = useState<Record<string, number> | null>(null);

  const groups = useMemo(() => NAV_GROUPS.map(group => ({
    label: group.label,
    description: group.description,
    items: group.ids
      .map(id => tabs.find(item => item[0] === id))
      .filter((item): item is AdminTab => Boolean(item))
      .map(item => ({ id: item[0], label: item[1], href: ADMIN_EXTERNAL_LINKS[item[0]] as string | undefined })),
  })).filter(group => group.items.length > 0), [tabs]);

  const flatItems = useMemo(() => groups.flatMap(group => group.items.map(item => ({
    ...item, group: group.label,
  }))), [groups]);

  const availableItems = useMemo(() => groups.flatMap(group => group.items)
    .filter((item, index, all) => all.findIndex(candidate => candidate.id === item.id) === index), [groups]);
  const navigationGroups = useMemo(() => {
    const byId = new Map(availableItems.map(item => [item.id, item]));
    const favorites = favoriteIds.map(id => byId.get(id)).filter((item): item is {id:string;label:string;href:string|undefined} => Boolean(item));
    const recent = recentIds.filter(id => !favoriteIds.includes(id)).map(id => byId.get(id)).filter((item): item is {id:string;label:string;href:string|undefined} => Boolean(item));
    return [
      ...(favorites.length ? [{ label: '常用功能', description: '你收藏的入口', items: favorites }] : []),
      ...(recent.length ? [{ label: '最近访问', description: '刚刚打开过', items: recent }] : []),
      ...groups,
    ];
  }, [availableItems, favoriteIds, recentIds, groups]);
  const mobileQuickItems = useMemo(() => {
    const byId = new Map(availableItems.map(item => [item.id, item]));
    const ids = [
      'overview', 'opsStudio', 'reviewCenter',
      ...favoriteIds,
      ...recentIds,
      'accounts', 'communication', 'feedback', 'settings',
    ];
    return [...new Set(ids)]
      .map(id => byId.get(id))
      .filter((item): item is { id: string; label: string; href: string | undefined } => Boolean(item))
      .slice(0, 8);
  }, [availableItems, favoriteIds, recentIds]);
  const referenceNavItems = useMemo(() => (
    ['overview', 'opsStudio', 'reviewCenter', 'accounts', 'board', 'communication', 'analytics', 'settings']
      .map(id => availableItems.find(item => item.id === id))
      .filter((item): item is { id: string; label: string; href: string | undefined } => Boolean(item))
  ), [availableItems]);
  const quickbarRef = useRef<HTMLElement>(null);

  const matchingItems = useMemo(() => {
    const value = query.trim().toLocaleLowerCase();
    if (!value) return flatItems;
    return flatItems.filter(item => [
      item.label,
      item.group,
      descriptionFor(item.id),
      TAB_ALIASES[item.id] ?? '',
      item.id,
    ].join(' ').toLocaleLowerCase().includes(value));
  }, [flatItems, query]);

  const current = tabs.find(item => item[0] === activeTab);
  const currentGroup = groupFor(activeTab);
  const todoCountFor = (id: string) => todoCounts?.[id] ?? 0;

  // D3 光学高光指令栏：滚动暂停（scrollPause 给 <html> 加 .fx-scrolling，dg.css 据此暂停光束）。
  useEffect(() => { ensureFxScrollPause(); }, []);

  // 与总览使用同一组待办口径；仅在后台前台可见时刷新，失败时不伪报 0。
  useEffect(() => {
    let alive = true;
    let inFlight = false;
    const loadTodoCounts = async () => {
      if (!alive || inFlight || document.visibilityState !== 'visible') return;
      inFlight = true;
      try {
        const results = await Promise.allSettled([
          supabase.from('love_wall_posts').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          supabase.from('song_posts').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          supabase.from('game_profiles').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          supabase.from('reports').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          supabase.from('feedbacks').select('id', { count: 'exact', head: true }).in('status', ['open', 'in_progress']),
          supabase.from('zhi_work_orders').select('id', { count: 'exact', head: true }).in('status', ['awaiting_confirm', 'confirmed', 'in_progress']),
          supabase.from('appeals').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          supabase.from('moderation_hits').select('id', { count: 'exact', head: true }).is('resolved_at', null),
          supabase.from('authorized_request_queue').select('id', { count: 'exact', head: true }).eq('status', 'selected'),
          supabase.from('posts').select('id', { count: 'exact', head: true }).eq('moderation_status', 'hidden'),
          isSuper
            ? supabase.from('recruit_applications').select('id', { count: 'exact', head: true }).eq('status', 'pending')
            : Promise.resolve({ count: 0, error: null }),
        ]);
        if (!alive) return;
        const countAt = (index: number) => {
          const item = results[index];
          return item.status === 'fulfilled' && !item.value.error ? item.value.count ?? 0 : 0;
        };
        const reviewTotal = countAt(0) + countAt(1) + countAt(2) + countAt(3) + countAt(4) + countAt(6);
        setTodoCounts({
          loveWall: countAt(0),
          songWall: countAt(1),
          game: countAt(2),
          moderate: countAt(3) + countAt(9),
          feedback: countAt(4),
          zhiOrders: countAt(5),
          reviewCenter: reviewTotal,
          security: countAt(7),
          authorizedRequests: countAt(8),
          recruit: countAt(10),
          opsStudio: reviewTotal + countAt(5) + countAt(7) + countAt(8) + countAt(10),
        });
      } catch {
        // 保持上一次成功结果；首次读取失败时不显示误导性的零数量。
      } finally {
        inFlight = false;
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void loadTodoCounts();
    };
    void loadTodoCounts();
    const timer = window.setInterval(() => void loadTodoCounts(), 60_000);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    try { localStorage.setItem('qznb-admin-collapsed-groups', JSON.stringify(collapsedGroups)); } catch { /* storage may be disabled */ }
  }, [collapsedGroups]);

  useEffect(() => {
    try { localStorage.setItem('qznb-admin-favorites', JSON.stringify(favoriteIds)); } catch { /* storage may be disabled */ }
  }, [favoriteIds]);

  useEffect(() => {
    try { localStorage.setItem('qznb-admin-recent', JSON.stringify(recentIds)); } catch { /* storage may be disabled */ }
  }, [recentIds]);

  // wo55-112：最近搜索词持久化（最多 8 条，去重、最新在前）。
  useEffect(() => {
    try { localStorage.setItem('qznb-admin-recent-searches', JSON.stringify(recentSearches)); } catch { /* storage may be disabled */ }
  }, [recentSearches]);

  // wo55-146：最近搜索时间持久化（词→ISO 时间）。
  useEffect(() => {
    try { localStorage.setItem('qznb-admin-recent-search-times', JSON.stringify(recentSearchTimes)); } catch { /* storage may be disabled */ }
  }, [recentSearchTimes]);

  // wo55-234：置顶搜索词持久化（最多 3 条）。
  useEffect(() => {
    try { localStorage.setItem('qznb-admin-pinned-searches', JSON.stringify(pinnedSearches)); } catch { /* storage may be disabled */ }
  }, [pinnedSearches]);

  // wo55-145：搜索范围选择持久化。
  useEffect(() => {
    try { localStorage.setItem('qznb-admin-search-scopes', JSON.stringify(searchScopes)); } catch { /* storage may be disabled */ }
  }, [searchScopes]);

  useEffect(() => {
    try { localStorage.setItem('qznb-admin-sidebar-collapsed', sidebarCollapsed ? '1' : '0'); } catch { /* storage may be disabled */ }
  }, [sidebarCollapsed]);

  useEffect(() => {
    const onPreferencesChanged = (event: Event) => {
      const detail = (event as CustomEvent<AdminPreferences>).detail;
      if (detail) setPreferences(detail);
    };
    window.addEventListener(ADMIN_PREFERENCES_EVENT, onPreferencesChanged);
    return () => window.removeEventListener(ADMIN_PREFERENCES_EVENT, onPreferencesChanged);
  }, []);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        setScrollProgress(Math.min(1, Math.max(0, window.scrollY / max)));
        setShowBackTop(window.scrollY > 640);
      });
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [activeTab]);

  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.admin-workspace-content');
    if (!root) return undefined;
    const clearMarks = () => root.querySelectorAll('[data-admin-privacy-hit="true"]').forEach(node => {
      node.removeAttribute('data-admin-privacy-hit');
    });
    if (!preferences.privacyMask) {
      clearMarks();
      return undefined;
    }
    let timer = 0;
    const scan = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        clearMarks();
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const pattern = /(?:[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:\+?86[- ]?)?1[3-9]\d{9})/i;
        let node = walker.nextNode();
        while (node) {
          if (pattern.test(node.textContent ?? '')) {
            const parent = node.parentElement;
            if (parent && !parent.closest('button, a, script, style')) {
              parent.setAttribute('data-admin-privacy-hit', 'true');
            }
          }
          node = walker.nextNode();
        }
      }, 120);
    };
    scan();
    const observer = new MutationObserver(scan);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      clearMarks();
    };
  }, [preferences.privacyMask, activeTab]);

  useEffect(() => {
    const value = query.trim();
    if (!paletteOpen || value.length < 2) {
      setRecordResults([]);
      setRecordSearching(false);
      return undefined;
    }
    let alive = true;
    setRecordSearching(true);
    const timer = window.setTimeout(() => {
      const safe = value.replace(/[%_\\,()]/g, ' ').trim();
      if (!safe) {
        setRecordResults([]);
        setRecordSearching(false);
        return;
      }
      const pattern = `%${safe}%`;
      const empty = Promise.resolve({ data: [], error: null });
      // wo55-145：禁用分类的查询不发请求（对应项直接给空结果，下标与 rows(index) 的映射不变）。
      const enabled = (scopeKey: string) => searchScopes[scopeKey] !== false;
      void Promise.allSettled([
        enabled('members') ? supabase.from('profiles').select('id, display_name, username, role, created_at').or(`display_name.ilike.${pattern},username.ilike.${pattern}`).limit(4) : empty,
        enabled('posts') ? supabase.from('posts').select('id, content, created_at, moderation_status').ilike('content', pattern).order('created_at', { ascending: false }).limit(4) : empty,
        enabled('feedbacks') ? supabase.from('feedbacks').select('id, kind, content, status, created_at').ilike('content', pattern).order('created_at', { ascending: false }).limit(4) : empty,
        enabled('events') ? supabase.from('events').select('id, title, event_at, created_at').ilike('title', pattern).order('event_at', { ascending: false }).limit(4) : empty,
        enabled('workOrders') ? (isSuper
          ? supabase.from('zhi_work_orders').select('id, title, content, status, created_at').or(`title.ilike.${pattern},content.ilike.${pattern}`).order('created_at', { ascending: false }).limit(4)
          : empty) : empty,
        enabled('love') ? supabase.from('love_wall_posts').select('id, content, recipient_name, status, created_at').or(`content.ilike.${pattern},recipient_name.ilike.${pattern}`).order('created_at', { ascending: false }).limit(4) : empty,
        enabled('song') ? supabase.from('song_posts').select('id, title, description, status, created_at').or(`title.ilike.${pattern},description.ilike.${pattern}`).order('created_at', { ascending: false }).limit(4) : empty,
        enabled('reports') ? supabase.from('reports').select('id, reason, target_type, status, created_at').or(`reason.ilike.${pattern},target_type.ilike.${pattern}`).order('created_at', { ascending: false }).limit(4) : empty,
        enabled('board') ? supabase.from('board_messages').select('id, title, content, created_at').or(`title.ilike.${pattern},content.ilike.${pattern}`).order('created_at', { ascending: false }).limit(4) : empty,
        enabled('invite') ? supabase.from('invite_codes').select('id, nickname, role, use_count, max_uses, created_at').ilike('nickname', pattern).order('created_at', { ascending: false }).limit(4) : empty,
        enabled('game') ? supabase.from('game_profiles').select('id, game_name, game_uid, rank, status, created_at').or(`game_name.ilike.${pattern},game_uid.ilike.${pattern},rank.ilike.${pattern}`).order('created_at', { ascending: false }).limit(4) : empty,
        enabled('logs') ? supabase.from('admin_audit_logs').select('id, action, actor, target, created_at').or(`action.ilike.${pattern},actor.ilike.${pattern},target.ilike.${pattern}`).order('created_at', { ascending: false }).limit(4) : empty,
        enabled('musicDownloads') ? supabase.from('music_download_logs').select('id, song_name, artist, site_username, status, created_at').or(`song_name.ilike.${pattern},artist.ilike.${pattern},site_username.ilike.${pattern}`).order('created_at', { ascending: false }).limit(4) : empty,
        // 招聘两张表不对管理员直接开放读：申请与职位一律走管理端同款
        // SECURITY DEFINER 列表 RPC，拿到列表后再在前端按同一清洗词过滤。
        enabled('recruit') ? (isSuper ? supabase.rpc('admin_list_recruit_applications', { p_limit: 100 }) : empty) : empty,
        enabled('recruit') ? (isSuper ? supabase.rpc('admin_list_recruit_positions') : empty) : empty,
        // 问答表不对任何角色直接开放读：走超管专属列表 RPC，前端过滤。
        enabled('quiz') ? (isSuper ? supabase.rpc('couple_quiz_admin_list', { p_limit: 50 }) : empty) : empty,
        // 审批表在 admin_private 下不对前端开放：走超管专属列表 RPC，前端过滤。
        enabled('approvals') ? (isSuper ? supabase.rpc('admin_sensitive_action_requests') : empty) : empty,
      ]).then(results => {
        if (!alive) return;
        const rows = <T,>(index: number): T[] => {
          const item = results[index];
          return item.status === 'fulfilled' && !item.value.error && Array.isArray(item.value.data)
            ? item.value.data as T[]
            : [];
        };
        // RPC 列表没有服务端搜索参数：用同一清洗词在前端做包含匹配。
        const needle = safe.toLocaleLowerCase();
        const rpcRows = <T,>(index: number, haystack: (row: T) => string): T[] =>
          rows<T>(index).filter(row => haystack(row).toLocaleLowerCase().includes(needle));
        const recruitApps = rpcRows<{ id: number; name: string | null; qq_email: string | null; intro: string | null; position_title: string | null; status: string | null; created_at: string | null }>(13, row =>
          `${row.name ?? ''} ${row.qq_email ?? ''} ${row.intro ?? ''} ${row.position_title ?? ''}`);
        const recruitPositions = rpcRows<{ id: number; title: string | null; department: string | null; is_open: boolean | null; created_at: string | null }>(14, row =>
          `${row.title ?? ''} ${row.department ?? ''}`).slice(0, Math.max(0, 4 - recruitApps.length));
        const next: RecordResult[] = [
          ...rows<{ id: string; display_name: string | null; username: string | null; role: string | null; created_at: string }>(0).map(row => ({
            id: `profile-${row.id}`,
            label: row.display_name || row.username || '未命名成员',
            group: '成员记录',
            description: `${row.username ? `@${row.username} · ` : ''}${row.role ?? 'member'}`,
            tab: 'accounts',
            memberQuery: row.username || row.display_name || '',
            createdAt: row.created_at,
          })),
          ...rows<{ id: string; content: string | null; moderation_status: string | null; created_at: string }>(1).map(row => ({
            id: `post-${row.id}`,
            label: (row.content || '无文字动态').slice(0, 56),
            group: '动态记录',
            description: `审核状态：${row.moderation_status ?? 'visible'}`,
            tab: 'moderate',
            createdAt: row.created_at,
          })),
          ...rows<{ id: string; kind: string | null; content: string | null; status: string | null; created_at: string }>(2).map(row => ({
            id: `feedback-${row.id}`,
            label: (row.content || '反馈').slice(0, 56),
            group: '反馈记录',
            description: `${row.kind ?? '反馈'} · ${row.status ?? ''}`,
            tab: 'feedback',
            createdAt: row.created_at,
          })),
          ...rows<{ id: string; title: string | null; created_at: string }>(3).map(row => ({
            id: `event-${row.id}`,
            label: row.title || '未命名活动',
            group: '活动记录',
            description: '打开活动管理',
            tab: 'events',
            createdAt: row.created_at,
          })),
          ...rows<{ id: string; title: string | null; status: string | null; created_at: string }>(4).map(row => ({
            id: `work-order-${row.id}`,
            label: row.title || '未命名工单',
            group: '工单记录',
            description: `状态：${row.status ?? ''}`,
            tab: 'zhiOrders',
            createdAt: row.created_at,
          })),
          ...rows<{ id: string; content: string | null; recipient_name: string | null; status: string | null; created_at: string }>(5).map(row => ({
            id: `love-${row.id}`,
            label: (row.content || '表白内容').slice(0, 56),
            group: '表白记录',
            description: `收件人：${row.recipient_name ?? '—'} · ${row.status ?? ''}`,
            tab: 'loveWall',
            createdAt: row.created_at,
          })),
          ...rows<{ id: string; title: string | null; description: string | null; status: string | null; created_at: string }>(6).map(row => ({
            id: `song-${row.id}`,
            label: (row.title || row.description || '歌声投稿').slice(0, 56),
            group: '歌声记录',
            description: `状态：${row.status ?? ''}`,
            tab: 'songWall',
            createdAt: row.created_at,
          })),
          ...rows<{ id: number; reason: string | null; target_type: string | null; status: string | null; created_at: string }>(7).map(row => ({
            id: `report-${row.id}`,
            label: (row.reason || '举报').slice(0, 56),
            group: '举报记录',
            description: `${row.target_type ?? ''} · ${row.status ?? ''}`,
            tab: 'moderate',
            createdAt: row.created_at,
          })),
          ...rows<{ id: number; title: string | null; content: string | null; created_at: string }>(8).map(row => ({
            id: `board-${row.id}`,
            label: (row.title || row.content || '公告').slice(0, 56),
            group: '公告记录',
            description: '打开公告管理',
            tab: 'board',
            createdAt: row.created_at,
          })),
          ...rows<{ id: number; nickname: string | null; role: string | null; use_count: number | null; max_uses: number | null; created_at: string }>(9).map(row => ({
            id: `invite-${row.id}`,
            label: row.nickname ? `邀请码 · ${row.nickname}` : `邀请码 #${row.id}`,
            group: '邀请码记录',
            description: `${row.role ?? ''} · 已用 ${row.use_count ?? 0}/${row.max_uses ?? '—'}`,
            tab: 'invite',
            createdAt: row.created_at,
          })),
          ...rows<{ id: number; game_name: string | null; game_uid: string | null; rank: string | null; status: string | null; created_at: string }>(10).map(row => ({
            id: `game-${row.id}`,
            label: (row.game_name || row.game_uid || '段位记录').slice(0, 56),
            group: '段位记录',
            description: `段位：${row.rank ?? '—'} · ${row.status ?? ''}`,
            tab: 'game',
            createdAt: row.created_at,
          })),
          ...rows<{ id: number; action: string | null; actor: string | null; target: string | null; created_at: string }>(11).map(row => ({
            id: `log-${row.id}`,
            label: row.action || '日志',
            group: '日志记录',
            description: `操作人：${row.actor ?? '—'} · 目标：${row.target ?? '—'}`,
            tab: 'logs',
            createdAt: row.created_at,
          })),
          ...rows<{ id: number; song_name: string | null; artist: string | null; site_username: string | null; status: string | null; created_at: string }>(12).map(row => ({
            id: `musicdl-${row.id}`,
            label: `${row.song_name ?? '未知歌曲'}${row.artist ? ` - ${row.artist}` : ''}`.slice(0, 56),
            group: '音乐下载记录',
            description: `${row.site_username ?? ''} · ${row.status ?? ''}`,
            tab: 'musicDownloads',
            createdAt: row.created_at,
          })),
          ...recruitApps.slice(0, 4).map(row => ({
            id: `recruit-app-${row.id}`,
            label: `${row.name ?? '应聘者'} · ${row.position_title ?? ''}`.slice(0, 56),
            group: '招聘记录',
            description: `申请 ${row.position_title ?? ''} · ${row.status ?? ''}`,
            tab: 'recruit',
            createdAt: row.created_at,
          })),
          ...recruitPositions.map(row => ({
            id: `recruit-position-${row.id}`,
            label: (row.title || '职位').slice(0, 56),
            group: '招聘记录',
            description: `${row.department ?? ''} · ${row.is_open ? '在招' : '已关闭'}`,
            tab: 'recruit',
            createdAt: row.created_at,
          })),
          ...rpcRows<{ id: string; to_name: string | null; from_name: string | null; status: string | null; created_at: string | null }>(15, row =>
            `${row.to_name ?? ''} ${row.from_name ?? ''}`).slice(0, 4).map(row => ({
            id: `quiz-${row.id}`,
            label: `${row.from_name ?? '小陈'} → ${row.to_name ?? ''} 的问答`.slice(0, 56),
            group: '问答记录',
            description: `状态：${row.status ?? ''}`,
            tab: 'coupleQuiz',
            createdAt: row.created_at,
          })),
          ...rpcRows<{ id: string; action_type: string | null; target_name: string | null; reason: string | null; status: string | null; created_at: string | null }>(16, row =>
            `${row.target_name ?? ''} ${row.reason ?? ''} ${row.action_type ?? ''}`).slice(0, 4).map(row => ({
            id: `approval-${row.id}`,
            label: row.action_type === 'delete_member_account' ? '永久删除成员账号' : '设置角色',
            group: '审批记录',
            description: `${row.target_name ?? ''} · ${row.status ?? ''} · ${(row.reason ?? '').slice(0, 28)}`,
            tab: 'approvals',
            createdAt: row.created_at,
          })),
        ];
        setRecordResults(next);
        setRecordSearching(false);
      });
    }, 260);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [paletteOpen, query, isSuper, searchScopes]);

  useEffect(() => {
    const activeGroup = groupFor(activeTab);
    setCollapsedGroups(previous => previous[activeGroup]
      ? { ...previous, [activeGroup]: false }
      : previous);
  }, [activeTab]);

  // 切页后兜底：新内容挂载后再立即归零一次，防止残留滚动把页标题
  // 顶进 sticky 顶栏下（switchTab 里的 scrollTo 在 React 尚未提交新
  // 内容时也可能被后续渲染顶回去）。instant 盖掉全局 smooth。
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeTab]);

  // 手机侧栏抽屉打开时锁住背后页面滚动（以前只写 body 的 overflow，
  // html{overflow-x:hidden} 让视口改由 html 接管，锁不住；见 useScrollLock）。
  useScrollLock(mobileOpen);

  useEffect(() => {
    const active = quickbarRef.current?.querySelector<HTMLElement>('.admin-mobile-quick-item.is-active');
    active?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [activeTab]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = Boolean(target?.closest('input, textarea, select, [contenteditable="true"]'));
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(open => !open);
        setQuery('');
        return;
      }
      if (event.key === 'Escape') {
        setPaletteOpen(false);
        setMobileOpen(false);
        return;
      }
      if (typing || event.metaKey || event.ctrlKey) return;
      if (event.key === '/') {
        // 工单 #55 第 3 批 wo55-077：未在输入框打字时按 / 打开命令面板并聚焦搜索框，
        // 与 Ctrl/⌘ K 同行为；输入框内按 / 正常输入（上面 typing 守卫已放行）。
        event.preventDefault();
        setQuery('');
        setPaletteOpen(true);
        return;
      }
      if (event.altKey && /^[1-8]$/.test(event.key)) {
        const id = favoriteIds[Number(event.key) - 1];
        if (id) {
          event.preventDefault();
          choose(id);
        }
        return;
      }
      if (event.key === '?') {
        event.preventDefault();
        setQuery('快捷键');
        setPaletteOpen(true);
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'g') {
        goSequenceAt.current = Date.now();
        return;
      }
      if (Date.now() - goSequenceAt.current < 900) {
        const destinations: Record<string, string> = {
          o: 'overview',
          p: 'opsStudio',
          d: 'analytics',
          a: 'accounts',
          r: 'reviewCenter',
          f: 'feedback',
          l: 'logs',
          s: 'settings',
          c: 'communication',
          n: 'notifications',
          b: 'broadcast',
        };
        const id = destinations[key];
        if (id) {
          event.preventDefault();
          goSequenceAt.current = 0;
          choose(id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [favoriteIds]);

  // 命令面板打开时锁住背后页面滚动（焦点陷阱逻辑不变，只把 body-only 的锁换成双锁）。
  useScrollLock(paletteOpen);

  useEffect(() => {
    if (!paletteOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    commandInput.current?.focus();

    const trapFocus = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const focusable = commandDialog.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', trapFocus);
    return () => {
      document.removeEventListener('keydown', trapFocus);
      const target = previousFocus?.isConnected ? previousFocus : commandTrigger.current;
      target?.focus();
    };
  }, [paletteOpen]);

  // wo55-162：换搜索词时分组过滤自动恢复全部类型，避免新结果被旧过滤藏掉。
  // wo55-233：视图切换同样恢复默认全部。
  useEffect(() => { setActiveIndex(0); setRecordGroupFilter(null); setResultView('all'); }, [query]);

  function toggleFavorite(id: string) {
    setFavoriteIds(previous => previous.includes(id) ? previous.filter(value => value !== id) : [...previous, id].slice(-8));
  }

  // wo55-245：最近打开的页签最多记 8 条（原来 5 条），与命令面板历史共用
  // 同一份 recentIds；只在 choose() 切页签时记（见 recordRecent 调用处）。
  function recordRecent(id: string) {
    setRecentIds(previous => [id, ...previous.filter(value => value !== id)].slice(0, 8));
  }

  // wo55-112：记一条最近搜索（去重、最新在前、最多 8 条；不足 2 字不记，
  // 与记录搜索的触发口径一致）。只在用户执行搜索时调用，不在输入时记。
  // wo55-146：记搜索词时同步记下搜索时间（词→ISO 时间），供搜索历史导出用。
  function recordRecentSearch(term: string) {
    const value = term.trim();
    if (value.length < 2) return;
    setRecentSearches(previous => [value, ...previous.filter(item => item !== value)].slice(0, 8));
    setRecentSearchTimes(previous => ({ ...previous, [value]: new Date().toISOString() }));
  }

  // wo55-234：置顶 / 取消置顶一条最近搜索词（最多 3 条；超了用站内弹窗提示，
  // 不用原生 alert）。置顶只改展示顺序，不改最近搜索本身；点词仍重搜。
  async function togglePinnedSearch(term: string) {
    if (pinnedSearches.includes(term)) {
      setPinnedSearches(previous => previous.filter(item => item !== term));
      return;
    }
    if (pinnedSearches.length >= 3) {
      await alertDialog('最多置顶 3 条，取消置顶一条后再置顶。');
      return;
    }
    setPinnedSearches(previous => [...previous, term]);
  }
  // wo55-234：最近搜索展示顺序——已置顶的词（按置顶顺序）在最前，
  // 其余最近搜索词按原顺序跟在后面。
  const orderedRecentSearches = useMemo(() => {
    const pinned = pinnedSearches.filter(term => recentSearches.includes(term));
    const rest = recentSearches.filter(term => !pinnedSearches.includes(term));
    return [...pinned, ...rest];
  }, [recentSearches, pinnedSearches]);

  // wo55-113：清空最近搜索（站内确认；只清搜索记录，不动最近访问）。
  // wo55-146：清空时一并清除搜索时间记录，两者保持同步。
  async function clearRecentSearches() {
    if (!(await confirmDialog('确定要清空最近搜索吗？只清除搜索记录，不影响最近访问。', { confirmText: '清空' }))) return;
    setRecentSearches([]);
    setRecentSearchTimes({});
  }

  // wo55-245 命令面板「最近打开的页签」：复用已有的 recentIds（本机
  // localStorage qznb-admin-recent，最多 8 条，只在 choose() 切页签时记）；
  // 已下线的页签 id 过滤掉，不显示死入口。
  const recentTabItems = useMemo(() => {
    const byId = new Map(availableItems.map(item => [item.id, item]));
    return recentIds.map(id => byId.get(id)).filter((item): item is { id: string; label: string; href: string | undefined } => Boolean(item));
  }, [availableItems, recentIds]);

  // wo55-245 清空最近打开的页签（站内确认；只清页签记录，不动最近搜索）。
  async function clearRecentTabs() {
    if (!(await confirmDialog('确定要清空最近打开的页签吗？只清除页签记录，不影响最近搜索。', { confirmText: '清空' }))) return;
    setRecentIds([]);
  }

  // wo55-146：导出最近搜索历史 CSV（搜索词 + 搜索时间；老词没有时间时该列留空，不编造）。
  function exportRecentSearchesCsv() {
    if (!recentSearches.length) return;
    const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [
      ['搜索词', '搜索时间'].map(csvCell).join(','),
      ...recentSearches.map(term => [
        term,
        recentSearchTimes[term] ? new Date(recentSearchTimes[term]).toLocaleString() : '',
      ].map(csvCell).join(',')),
    ];
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `最近搜索历史-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // wo55-150：导出当前命令面板搜索结果 CSV（分类、标题、说明、目标页签；目标页签取 tabs 里的页签名）。
  // wo55-162：导出以当前分组过滤后的可见结果为准。
  // wo55-233：导出以视图切换后的可见记录为准（仅快捷动作视图下无记录可导）。
  // wo55-297：导出以「只搜最近 7 天」过滤后的可见记录为准（visibleRecordResults 已串联该过滤）。
  function exportRecordResultsCsv() {
    if (!visibleRecordResults.length) return;
    const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const tabLabel = (tab: string) => tabs.find(item => item[0] === tab)?.[1] ?? tab;
    const lines = [
      ['分类', '标题', '说明', '目标页签'].map(csvCell).join(','),
      ...visibleRecordResults.map(item => [item.group, item.label, item.description, tabLabel(item.tab)].map(csvCell).join(',')),
    ];
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `搜索结果-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function choose(id: string) {
    recordRecentSearch(query);
    recordRecent(id);
    const href = ADMIN_EXTERNAL_LINKS[id];
    if (href) {
      // 外部入口（命令面板回车/点击走这里）：新窗口打开，不切页签。
      window.open(href, '_blank', 'noopener,noreferrer');
    } else {
      onSelect(id);
    }
    setPaletteOpen(false);
    setMobileOpen(false);
    setQuery('');
  }

  const commandActions = useMemo<CommandAction[]>(() => {
    const all: CommandAction[] = [
      {
        id: 'action-refresh', label: '刷新当前页', group: '快捷动作', description: '重新挂载当前后台页面并读取最新数据',
        run: () => { onRefresh?.(); setPaletteOpen(false); setQuery(''); },
      },
      {
        id: 'action-ops', label: '打开运营指挥台', group: '快捷动作', description: '巡检、简报、导出与 150 个运营工具',
        run: () => choose('opsStudio'),
      },
      {
        id: 'action-copy-link', label: '复制当前页链接', group: '快捷动作', description: '链接带当前页签，刷新后仍停在本页',
        run: () => {
          void navigator.clipboard?.writeText(window.location.href).catch(() => undefined);
          setPaletteOpen(false); setQuery('');
        },
      },
      {
        id: 'action-density', label: preferences.density === 'compact' ? '切换舒适密度' : '切换紧凑密度',
        group: '快捷动作', description: '只改变当前浏览器后台排版',
        run: () => {
          setPreferences(updateAdminPreferences({ density: preferences.density === 'compact' ? 'comfort' : 'compact' }));
          setPaletteOpen(false); setQuery('');
        },
      },
      {
        id: 'action-privacy', label: preferences.privacyMask ? '关闭隐私遮罩' : '开启隐私遮罩',
        group: '快捷动作', description: '模糊邮箱、手机号和联系方式',
        run: () => {
          setPreferences(updateAdminPreferences({ privacyMask: !preferences.privacyMask }));
          setPaletteOpen(false); setQuery('');
        },
      },
      {
        id: 'action-focus', label: preferences.focusMode ? '关闭专注模式' : '开启专注模式',
        group: '快捷动作', description: '弱化导航，突出当前处理区',
        run: () => {
          setPreferences(updateAdminPreferences({ focusMode: !preferences.focusMode }));
          setPaletteOpen(false); setQuery('');
        },
      },
      {
        id: 'action-top', label: '回到页面顶部', group: '快捷动作', description: '快速返回当前页标题区',
        run: () => {
          window.scrollTo({ top: 0, behavior: preferences.reduceMotion ? 'instant' : 'smooth' });
          setPaletteOpen(false); setQuery('');
        },
      },
      {
        id: 'action-fullscreen', label: '切换全屏', group: '快捷动作', description: '适合桌面连续处理审核队列',
        run: () => {
          if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
          else void document.documentElement.requestFullscreen?.().catch(() => undefined);
          setPaletteOpen(false); setQuery('');
        },
      },
      {
        id: 'action-shortcuts', label: '快捷键说明', group: '快捷动作',
        description: 'Ctrl/⌘ K 或 / 搜索；? 打开说明；g 后接 o/p/d/a/r/f/l/s/c/n/b 跳页；Alt+1–8 打开常用功能',
        run: () => setQuery('快捷键'),
      },
      // 工单 #55 第 3 批 wo55-079：命令面板直达动作，均复用 choose(tabId) 切页并关闭面板、清空搜索词。
      {
        id: 'action-goto-todo', label: '跳转待办聚合', group: '快捷动作', description: '打开审核中心，集中处理全部待办队列',
        run: () => choose('reviewCenter'),
      },
      {
        id: 'action-goto-analytics', label: '跳转数据分析', group: '快捷动作', description: '打开数据分析，看趋势和增长',
        run: () => choose('analytics'),
      },
      {
        id: 'action-goto-logs', label: '跳转操作日志', group: '快捷动作', description: '打开操作日志，审查管理操作记录',
        run: () => choose('logs'),
      },
      {
        id: 'action-goto-accounts', label: '跳转成员管理', group: '快捷动作', description: '打开账号管理，管理成员账号与角色',
        run: () => choose('accounts'),
      },
      ...FONT_SIZES.map((size): CommandAction => ({
        id: `action-font-size-${size}`,
        label: `字体：${size === 13 ? '小' : size === 14 ? '标准' : size === 16 ? '大' : '特大'}${fontSize === size ? '（当前）' : ''}`,
        group: '快捷动作',
        description: '后台字号大小跟主站同一档位，只改变当前浏览器',
        run: () => {
          applyFontSize(size, { writeBodyFontSize: false });
          setFontSize(size);
          setPaletteOpen(false);
          setQuery('');
        },
      })),
    ];
    const value = query.trim().toLocaleLowerCase();
    if (!value) return all.slice(0, 6);
    return all.filter(item => `${item.label} ${item.group} ${item.description}`.toLocaleLowerCase().includes(value));
  }, [onRefresh, preferences, query, fontSize]);

  function chooseRecord(result: RecordResult) {
    if (result.memberQuery) onMemberSearchChange(result.memberQuery);
    choose(result.tab);
  }

  // wo55-233：视图切换后的可见快捷动作与可见导航匹配（仅记录视图下两者为空；
  // 动作与记录在面板里是分开渲染的两份列表，过滤应用到各自的渲染列表上，
  // 键盘导航与空状态与渲染用同一份可见列表）。
  const visibleCommandActions = resultView === 'records' ? [] : commandActions;
  const visibleMatchingItems = resultView === 'all' ? matchingItems : [];

  function handleCommandKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    // wo55-162：键盘导航按分组过滤后的可见结果计数（与渲染同一份列表）。
    // wo55-233：导航按视图切换后的可见列表计数。
    const total = visibleCommandActions.length + visibleRecordResults.length + visibleMatchingItems.length;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex(index => Math.min(index + 1, Math.max(0, total - 1)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex(index => Math.max(index - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      // wo55-112：回车执行搜索时记一条最近搜索。
      recordRecentSearch(query);
      if (visibleCommandActions[activeIndex]) visibleCommandActions[activeIndex].run();
      else if (visibleRecordResults[activeIndex - visibleCommandActions.length]) {
        chooseRecord(visibleRecordResults[activeIndex - visibleCommandActions.length]);
      } else if (visibleMatchingItems[activeIndex - visibleCommandActions.length - visibleRecordResults.length]) {
        choose(visibleMatchingItems[activeIndex - visibleCommandActions.length - visibleRecordResults.length].id);
      }
    }
  }

  function toggleNavigation() {
    setMobileOpen(open => !open);
  }

  return (
    <div className={['admin-workspace', 'admin-pro-shell', 'is-reference-dashboard', mobileOpen ? 'is-mobile-open' : '', sidebarCollapsed ? 'is-collapsed' : ''].filter(Boolean).join(' ')}>
      <div className="admin-scroll-progress" aria-hidden="true" style={{ transform: `scaleX(${scrollProgress})` }} />
      {mobileOpen && <button type="button" className="admin-sidebar-scrim" aria-label="关闭导航" onClick={() => setMobileOpen(false)} />}
      <aside className="admin-sidebar" aria-label="管理后台导航">
        <div className="admin-sidebar-brand">
          <BrandMark className="admin-brand-logo" size={38} />
          <div className="admin-brand-copy">
            <strong>{BRAND_NAME}</strong>
            <span>ADMIN CONSOLE</span>
          </div>
          <button type="button" className="admin-sidebar-close" aria-label="关闭导航" onClick={() => setMobileOpen(false)}>
            <AdminIcon name="close" size={17} />
          </button>
        </div>

        <nav className="admin-sidebar-nav">
          {navigationGroups.map(group => (
            <section className="admin-nav-group" key={group.label}>
              <button
                type="button"
                className="admin-nav-group-title"
                aria-expanded={!collapsedGroups[group.label]}
                onClick={() => setCollapsedGroups(previous => ({
                  ...previous, [group.label]: !previous[group.label],
                }))}
              >
                <span className="admin-nav-group-heading">
                  <strong>{group.label}</strong>
                  <small>{group.description}</small>
                </span>
                {group.items.reduce((sum, item) => sum + todoCountFor(item.id), 0) > 0 && (
                  <span className="admin-nav-group-badge">
                    {Math.min(99, group.items.reduce((sum, item) => sum + todoCountFor(item.id), 0))}
                  </span>
                )}
                <AdminIcon name="chevron" size={13} />
              </button>
              <div className={['admin-nav-group-items', collapsedGroups[group.label] ? 'is-group-collapsed' : ''].join(' ')}>
                {group.items.map(item => {
                  const navInner = (<>
                      <span className="admin-nav-icon"><AdminIcon name={item.id} size={16} /></span>
                      <span className="admin-nav-label">{item.label}</span>
                      {todoCountFor(item.id) > 0 && (
                        <span
                          aria-label={`${todoCountFor(item.id)} 项待处理`}
                          title={`${todoCountFor(item.id)} 项待处理`}
                          style={{
                            marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            minWidth: 18, height: 18,
                            padding: '0 5px', borderRadius: 999,
                            background: '#d94b5b', color: '#fff', fontSize: 10.5, fontWeight: 800,
                            lineHeight: 1, flexShrink: 0, fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {todoCountFor(item.id) > 99 ? '99+' : todoCountFor(item.id)}
                        </span>
                      )}
                  </>);
                  return (
                  <div className="admin-nav-item-row" key={`${group.label}-${item.id}`}>
                    {item.href ? (
                      <a
                        className="admin-nav-item"
                        href={item.href}
                        target="_blank"
                        rel="noreferrer"
                        title={`${item.label}（新窗口打开）`}
                        onClick={() => { recordRecent(item.id); setMobileOpen(false); }}>
                        {navInner}
                      </a>
                    ) : (
                      <button type="button"
                        className={['admin-nav-item', activeTab === item.id ? 'is-active' : ''].join(' ')}
                        aria-current={activeTab === item.id ? 'page' : undefined}
                        title={item.label}
                        onClick={() => choose(item.id)}>
                        {navInner}
                      </button>
                    )}
                    <button type="button" className={['admin-nav-pin', favoriteIds.includes(item.id) ? 'is-pinned' : ''].join(' ')}
                      aria-label={`${favoriteIds.includes(item.id) ? '取消常用' : '设为常用'}：${item.label}`}
                      aria-pressed={favoriteIds.includes(item.id)} title={favoriteIds.includes(item.id) ? '取消常用' : '设为常用'}
                      onClick={() => toggleFavorite(item.id)}>
                      <AdminIcon name="star" size={13} />
                    </button>
                  </div>
                  );
                })}
              </div>
            </section>
          ))}
        </nav>

        <div className="admin-sidebar-footer">
          <div className="admin-sidebar-account">
            <span className="admin-sidebar-avatar">{isSuper ? '超' : '管'}</span>
            <span className="admin-sidebar-account-copy">
              <strong>{isSuper ? '超级管理员' : '内容管理员'}</strong>
              <small>安全会话已验证</small>
            </span>
          </div>
          <button type="button" className="admin-sidebar-collapse" aria-pressed={sidebarCollapsed}
            onClick={() => setSidebarCollapsed(value => !value)}>
            <AdminIcon name="chevron" size={16} />
            <span>{sidebarCollapsed ? '展开侧栏' : '收起侧栏'}</span>
          </button>
          <button type="button" className="admin-sidebar-logout" onClick={onLogout}>
            <AdminIcon name="logout" size={16} />
            <span>退出管理后台</span>
          </button>
        </div>
      </aside>

      <div className="admin-workspace-main">
        <header className="admin-console-topbar admin-reference-topbar">
          <div className="admin-reference-brand">
            <BrandMark className="admin-reference-brand-mark" size={34} />
            <div>
              <strong>{BRAND_NAME}</strong>
              <small>ADMIN CONSOLE</small>
            </div>
          </div>
          {/* ProLayout 顶栏：当前页标题 + 所属分组（桌面端显示，手机端隐藏，见 styles-admin-pro.css）。 */}
          <span className="admin-pro-topbar-title">
            {current?.[1] ?? '工作台'}
            <small>{currentGroup}</small>
          </span>
          <button type="button" className="admin-console-icon-button admin-reference-app-trigger"
            aria-label={mobileOpen ? '关闭应用菜单' : '打开应用菜单'} aria-expanded={mobileOpen}
            onClick={toggleNavigation}>
            <AdminIcon name="menu" size={17} />
            <span>应用</span>
          </button>
          <nav className="admin-reference-topnav" aria-label="常用管理功能">
            {referenceNavItems.map(item => (
              <button type="button" key={item.id}
                className={['admin-reference-topnav-item', activeTab === item.id ? 'is-active' : ''].join(' ')}
                aria-label={item.label} aria-current={activeTab === item.id ? 'page' : undefined}
                title={item.label} onClick={() => choose(item.id)}>
                <AdminIcon name={item.id} size={17} />
                <span className="admin-reference-topnav-label">{ADMIN_TAB_SHORT_LABELS[item.id] ?? item.label}</span>
              </button>
            ))}
          </nav>
          <div className="admin-console-spacer" />
          <button ref={commandTrigger} type="button" className="admin-command-trigger admin-reference-search"
            aria-label="搜索管理功能" aria-haspopup="dialog" aria-expanded={paletteOpen}
            onClick={() => { setQuery(''); setPaletteOpen(true); }}>
            <AdminIcon name="search" size={16} />
            <span>搜功能 / 记录</span>
            <kbd>Ctrl K</kbd>
          </button>
          <span className="admin-console-role">{isSuper ? '超级管理员' : '内容管理员'}</span>
          <span className="admin-reference-avatar" aria-label={isSuper ? '超级管理员' : '内容管理员'}>
            {isSuper ? '超' : '管'}
          </span>
          {/* 设置页签仅超管可见，内容管理员点齿轮会进空白页（审计 FIX-4-2），
              因此齿轮本身只对超管渲染。 */}
          {isSuper && (
            <button type="button" className="admin-console-icon-button admin-reference-settings"
              aria-label="设置" title="设置" onClick={() => choose('settings')}>
              <AdminIcon name="settings" size={17} />
            </button>
          )}
          <button type="button" className="admin-console-logout" onClick={onLogout} aria-label="退出管理员后台">
            <AdminIcon name="logout" size={16} />
            <span>退出</span>
          </button>
        </header>

        <main className="admin-workspace-content">
          <div key={activeTab}>
            <AdminPageHeader
              headingClassName={['admin-page-heading', activeTab === 'overview' ? 'is-dashboard-heading' : ''].filter(Boolean).join(' ')}
              breadcrumb={['管理后台', currentGroup, current?.[1] ?? '工作台']}
              eyebrow={<>
                <span className="admin-page-group-chip">{currentGroup}</span>
                <span>{new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date())}</span>
              </>}
              title={current?.[1] ?? '工作台'}
              description={descriptionFor(activeTab)}
              extra={isSuper ? (
                <form className="admin-member-search" onSubmit={event => { event.preventDefault(); onMemberSearchSubmit(); }}>
                  <label htmlFor="admin-member-search">快速定位成员</label>
                  <div className="admin-member-search-control">
                    <AdminIcon name="search" size={16} />
                    <input id="admin-member-search" value={memberSearch}
                      onChange={event => onMemberSearchChange(event.target.value)}
                      placeholder="姓名、用户名、邮箱或 ID" />
                    <button type="submit">定位</button>
                  </div>
                </form>
              ) : undefined}
              actions={<>
                <button type="button" onClick={() => onRefresh?.()}>刷新本页</button>
                <button type="button" aria-pressed={favoriteIds.includes(activeTab)} onClick={() => toggleFavorite(activeTab)}>
                  {favoriteIds.includes(activeTab) ? '已常用' : '设为常用'}
                </button>
                <button type="button" onClick={() => { void navigator.clipboard?.writeText(window.location.href).catch(() => undefined); }}>
                  复制链接
                </button>
                {activeTab !== 'opsStudio' && (
                  <button type="button" onClick={() => choose('opsStudio')}>运营工具</button>
                )}
              </>}
            />
          </div>
          <div className="admin-workspace-inner">
            {children}
          </div>
        </main>

        <footer className="admin-console-footer">
          <span>{BRAND_NAME} · 管理控制台</span>
          <span>管理功能与站点数据保持原有权限边界</span>
        </footer>
      </div>

      <nav ref={quickbarRef} className="admin-mobile-quickbar" aria-label="移动端快捷导航">
        {mobileQuickItems.map(item => {
          const quickInner = (<>
              <span className="admin-mobile-quick-icon" style={{ position: 'relative' }}>
                <AdminIcon name={item.id} size={18} />
                {todoCountFor(item.id) > 0 && (
                  <span
                    aria-label={`${todoCountFor(item.id)} 项待处理`}
                    style={{
                      position: 'absolute', top: -6, right: -10, minWidth: 16, height: 16, padding: '0 4px',
                      borderRadius: 999, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                      background: '#d94b5b', color: '#fff', fontSize: 9.5, fontWeight: 800,
                      lineHeight: 1, fontVariantNumeric: 'tabular-nums',
                    }}
                  >{todoCountFor(item.id) > 99 ? '99+' : todoCountFor(item.id)}</span>
                )}
              </span>
              <span>{ADMIN_TAB_SHORT_LABELS[item.id] ?? item.label}</span>
          </>);
          return item.href ? (
            <a key={item.id}
              className="admin-mobile-quick-item"
              href={item.href}
              target="_blank"
              rel="noreferrer"
              title={`${item.label}（新窗口打开）`}
              onClick={() => recordRecent(item.id)}>
              {quickInner}
            </a>
          ) : (
            <button type="button" key={item.id}
              className={['admin-mobile-quick-item', activeTab === item.id ? 'is-active' : ''].join(' ')}
              aria-current={activeTab === item.id ? 'page' : undefined}
              onClick={() => choose(item.id)}>
              {quickInner}
            </button>
          );
        })}
        <button type="button" className="admin-mobile-quick-item"
          aria-expanded={mobileOpen} onClick={() => setMobileOpen(open => !open)}>
          <span className="admin-mobile-quick-icon"><AdminIcon name="menu" size={18} /></span>
          <span>更多</span>
        </button>
      </nav>

      {showBackTop && (
        <button type="button" className="admin-back-top" aria-label="回到顶部"
          onClick={() => window.scrollTo({ top: 0, behavior: preferences.reduceMotion ? 'instant' : 'smooth' })}>
          ↑
        </button>
      )}

      {paletteOpen && (
        <div className="admin-command-overlay" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setPaletteOpen(false); }}>
          <section ref={commandDialog} className="admin-command-palette dg-specular-frame" role="dialog" aria-modal="true" aria-label="搜索管理功能">
            <span className="dg-specular-beam" aria-hidden="true" />
            <div className="admin-command-input-wrap">
              <AdminIcon name="search" size={18} />
              <input ref={commandInput} value={query} aria-label="搜索管理功能、动作或记录" onChange={event => setQuery(event.target.value)}
                onKeyDown={handleCommandKeyDown} placeholder="搜功能、拼音首字母、动作，或输入 2 字以上搜记录…" />
              {/* wo55-183 清空搜索词：仅搜索词非空时显示；点即清空，换词的
                  useEffect（wo55-162）自动把分组过滤恢复为全部类型、恢复默认视图。 */}
              {query !== '' && (
                <button type="button" data-wo="wo55-183" aria-label="清空搜索词" title="清空搜索词"
                  onClick={() => { setQuery(''); commandInput.current?.focus(); }}
                  style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 18, lineHeight: 1, color: '#7a6a55', padding: '4px 6px', flexShrink: 0 }}>×</button>
              )}
              <kbd>ESC</kbd>
            </div>
            {/* 工单 #55 第 3 批 wo55-080：常驻快捷键提示，与实际行为一致。 */}
            <p style={{ margin: 0, padding: '8px 16px 0', fontSize: 12, color: '#7a6a55' }}>
              / 搜索 · Ctrl/⌘ K 搜索 · g 字母跳页 · Alt+数字开收藏 · ? 帮助
            </p>
            {/* wo55-145 搜索范围开关：按记录分类点选启用/禁用，禁用分类的查询不发请求；选择存 localStorage，默认全启用。
                wo55-163 搜索范围记忆上次选择：上面 searchScopes 的存取逻辑（初始化读 qznb-admin-search-scopes、
                变化时写回）就是 wo55-145 已落地的记忆实现，本批只补可见文案「记住上次范围」，让行为可被核对。 */}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', padding: '10px 16px 0' }} role="group" aria-label="搜索范围">
              <span style={{ fontSize: 12, color: '#7a6a55' }}>搜索范围：已启用 {enabledScopeCount} / {SEARCH_SCOPES.length} 类 · 记住上次范围，下次打开自动恢复</span>
              {/* wo55-184 一键全部启用 / 全部禁用搜索范围；选择仍存 qznb-admin-search-scopes。 */}
              <button type="button" className="mini ghost" data-wo="wo55-184" onClick={() => setAllSearchScopes(true)}
                title="把全部 16 类搜索范围都打开">全部启用</button>
              <button type="button" className="mini ghost" data-wo="wo55-184" onClick={() => setAllSearchScopes(false)}
                title="把全部 16 类搜索范围都关闭">全部禁用</button>
              {SEARCH_SCOPES.map(scope => (
                <button key={scope.key} type="button"
                  className={['admin-pro-chip', searchScopes[scope.key] !== false ? 'is-active' : ''].join(' ')}
                  aria-pressed={searchScopes[scope.key] !== false}
                  onClick={() => setSearchScopes(previous => ({ ...previous, [scope.key]: !(previous[scope.key] !== false) }))}
                  title={searchScopes[scope.key] !== false ? `点按禁用${scope.label}搜索` : `点按启用${scope.label}搜索`}>
                  {scope.label}
                </button>
              ))}
            </div>
            {/* wo55-112/113：最近搜索 chips（点一个词即重新执行该搜索）+ 一键清空。
                wo55-146：最近搜索区加「导出搜索历史 CSV」；无历史时按钮禁用并提示。
                wo55-234：每条词后加置顶 / 取消置顶小按钮（最多 3 条），置顶词排在最前并带已置顶标记。 */}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', padding: '10px 16px 0' }} role="group" aria-label="最近搜索">
              <span style={{ fontSize: 12, color: '#7a6a55' }}>最近搜索</span>
              {recentSearches.length === 0 && <span style={{ fontSize: 12, color: '#7a6a55' }}>暂无最近搜索</span>}
              {orderedRecentSearches.map(term => {
                const pinned = pinnedSearches.includes(term);
                return (
                  <span key={term} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                    <button type="button" className="admin-pro-chip"
                      onClick={() => { setQuery(term); setActiveIndex(0); commandInput.current?.focus(); }}>{term}{pinned ? ' · 已置顶' : ''}</button>
                    {/* wo55-234：置顶 / 取消置顶（点词本身仍重搜，置顶按钮只改顺序）。 */}
                    <button type="button" className="mini ghost" data-wo="wo55-234"
                      aria-pressed={pinned} aria-label={pinned ? `取消置顶${term}` : `置顶${term}`}
                      title={pinned ? '取消置顶' : '置顶到最前（最多 3 条）'}
                      onClick={() => void togglePinnedSearch(term)}>{pinned ? '取消置顶' : '置顶'}</button>
                  </span>
                );
              })}
              {recentSearches.length > 0 && (
                <button type="button" className="mini ghost" onClick={() => void clearRecentSearches()}>清空</button>
              )}
              <button type="button" className="mini ghost" disabled={!recentSearches.length} onClick={exportRecentSearchesCsv}
                title={recentSearches.length ? '导出最近搜索词与搜索时间为 CSV' : '暂无搜索历史可导出'}>导出搜索历史 CSV</button>
            </div>
            {/* wo55-245 命令面板「最近打开的页签」历史：复用 recentIds（本机
                localStorage qznb-admin-recent，最多 8 条，只在切页签时记）；
                无搜索词时显示，点选直接跳转（走 choose，与面板内点选一致），
                带一键清空；只清页签记录，不动最近搜索。 */}
            {query.trim() === '' && (
              <div data-wo="wo55-245" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', padding: '10px 16px 0' }} role="group" aria-label="最近打开的页签">
                <span style={{ fontSize: 12, color: '#7a6a55' }}>最近打开的页签</span>
                {recentTabItems.length === 0 && <span style={{ fontSize: 12, color: '#7a6a55' }}>暂无最近打开的页签</span>}
                {recentTabItems.map(item => (
                  <button key={item.id} type="button" className="admin-pro-chip"
                    onClick={() => choose(item.id)} title={`打开${item.label}`}>{item.label}</button>
                ))}
                {recentTabItems.length > 0 && (
                  <button type="button" className="mini ghost" onClick={() => void clearRecentTabs()}>清空</button>
                )}
              </div>
            )}
            <div className="admin-command-results">
              {/* wo55-233：搜索结果视图切换（全部 / 仅记录 / 仅快捷动作；默认全部。
                  仅记录只显示记录，快捷动作与导航匹配都不显示；仅快捷动作只显示
                  快捷动作项；分组计数与导出都以切换后的可见结果为准。 */}
              {query.trim().length >= 2 && (
                <div data-wo="wo55-233" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }} role="group" aria-label="搜索结果视图切换">
                  <span style={{ fontSize: 12, color: '#7a6a55' }}>视图：</span>
                  {([
                    ['all', '全部'],
                    ['records', '仅记录'],
                    ['actions', '仅快捷动作'],
                  ] as const).map(([value, label]) => (
                    <button key={value} type="button"
                      className={['admin-pro-chip', resultView === value ? 'is-active' : ''].join(' ')}
                      aria-pressed={resultView === value}
                      onClick={() => { setResultView(value); setActiveIndex(0); }}>
                      {label}
                    </button>
                  ))}
                  {/* wo55-297 只搜最近 7 天：打开时只显示创建时间在近 7 天内的记录
                      （创建时间取各表/RPC 返回的 created_at；无创建时间的记录开启
                      时不显示）；分组计数、导出、键盘导航与渲染都以过滤后的结果为准。 */}
                  <button type="button"
                    className={['admin-pro-chip', recentOnly ? 'is-active' : ''].join(' ')}
                    data-wo="wo55-297" aria-pressed={recentOnly}
                    onClick={() => { setRecentOnly(value => !value); setActiveIndex(0); }}
                    title={recentOnly ? '点按恢复搜全部时间' : '点按只搜近 7 天内创建的记录'}>
                    只搜最近 7 天
                  </button>
                  {recentOnly && <span style={{ fontSize: 12, color: '#7a6a55' }}>只显示近 7 天内创建的记录（按创建时间）</span>}
                  {/* wo55-328 排序切换：相关度默认 / 最新在前 / 最早在前；按钮文案
                      写清当前排序（is-active 即当前项）；无创建时间的记录按时间
                      排序时排最后；与范围开关、视图切换、只搜最近 7 天叠加。 */}
                  <span style={{ fontSize: 12, color: '#7a6a55' }}>排序：</span>
                  {([
                    ['relevance', '相关度默认'],
                    ['newest', '最新在前'],
                    ['oldest', '最早在前'],
                  ] as const).map(([value, label]) => (
                    <button key={value} type="button"
                      className={['admin-pro-chip', searchSort === value ? 'is-active' : ''].join(' ')}
                      data-wo="wo55-328" aria-pressed={searchSort === value}
                      onClick={() => { setSearchSort(value); setActiveIndex(0); }}
                      title={value === 'relevance' ? '当前按相关度排序：各类按搜索范围顺序、类内最新在前' : value === 'newest' ? '当前按创建时间倒序，无创建时间的记录排最后' : '当前按创建时间正序，无创建时间的记录排最后'}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
              {/* wo55-150 搜索结果导出 CSV：导出当前 recordResults（分类、标题、说明、目标页签）；无结果时禁用并提示。
                  wo55-162：导出与计数都以分组过滤后的可见结果为准。
                  wo55-233：导出与计数都以视图切换后的可见记录为准。 */}
              {query.trim().length >= 2 && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <button type="button" className="mini ghost" disabled={!visibleRecordResults.length}
                    onClick={exportRecordResultsCsv}
                    title={visibleRecordResults.length ? '导出当前搜索结果为 CSV' : '暂无搜索结果可导出'}>
                    导出搜索结果 CSV{visibleRecordResults.length ? `（${visibleRecordResults.length} 条）` : ''}
                  </button>
                  {!recordSearching && visibleRecordResults.length > 0 && <span style={{ fontSize: 12, color: '#7a6a55' }}>共 {visibleRecordResults.length} 条记录{recordGroupFilter ? `（只看${recordGroupFilter}，全部 ${recentRecordResults.length} 条）` : ''}{recentOnly ? ' · 只搜最近 7 天' : ''}{searchSort === 'newest' ? ' · 按最新在前排序' : searchSort === 'oldest' ? ' · 按最早在前排序' : ''}</span>}
                </div>
              )}
              {/* wo55-162 分组计数：结果顶部显示各类型命中数（如表白记录 3 · 举报记录 2），点类型只看该类，再点恢复全部；只显示有命中的类型。 */}
              {query.trim().length >= 2 && !recordSearching && recordGroupCounts.length > 0 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }} role="group" aria-label="搜索结果按类型分组计数">
                  <span style={{ fontSize: 12, color: '#7a6a55' }}>分组计数：</span>
                  {recordGroupCounts.map(entry => (
                    <button key={entry.label} type="button"
                      className={['admin-pro-chip', recordGroupFilter === entry.label ? 'is-active' : ''].join(' ')}
                      aria-pressed={recordGroupFilter === entry.label}
                      onClick={() => setRecordGroupFilter(current => current === entry.label ? null : entry.label)}
                      title={recordGroupFilter === entry.label ? '点按恢复看全部类型' : `点按只看${entry.label}`}>
                      {entry.label} {entry.count}
                    </button>
                  ))}
                </div>
              )}
              {/* wo55-233：仅记录视图下不渲染快捷动作（与键盘导航同一份可见列表）。 */}
              {visibleCommandActions.map((item, index) => (
                <button type="button" key={item.id}
                  className={['admin-command-result', index === activeIndex ? 'is-active' : ''].join(' ')}
                  onMouseEnter={() => setActiveIndex(index)}
                  // wo55-112：点快捷动作同样是一次搜索执行，记一条最近搜索。
                  onClick={() => { recordRecentSearch(query); item.run(); }}>
                  <span className="admin-command-result-icon"><AdminIcon name="opsStudio" size={16} /></span>
                  <span className="admin-command-result-copy"><strong>{item.label}</strong><small>{item.group} · {item.description}</small></span>
                  <AdminIcon name="chevron" size={15} />
                </button>
              ))}
              {recordSearching && <div className="admin-command-empty">正在搜索全部记录…</div>}
              {/* wo55-162：渲染分组过滤后的可见结果，与键盘导航同一份列表。
                  wo55-233：仅快捷动作视图下这份为空。 */}
              {visibleRecordResults.map((item, index) => {
                const absoluteIndex = visibleCommandActions.length + index;
                return (
                  <button type="button" key={item.id}
                    className={['admin-command-result', absoluteIndex === activeIndex ? 'is-active' : ''].join(' ')}
                    onMouseEnter={() => setActiveIndex(absoluteIndex)}
                    onClick={() => chooseRecord(item)}>
                    <span className="admin-command-result-icon"><AdminIcon name={item.tab} size={16} /></span>
                    <span className="admin-command-result-copy"><strong>{item.label}</strong><small>{item.group} · {item.description}</small></span>
                    <AdminIcon name="chevron" size={15} />
                  </button>
                );
              })}
              {/* wo55-233：导航匹配只在全部视图下渲染（仅记录 / 仅快捷动作视图下不显示）。 */}
              {visibleMatchingItems.map((item, index) => {
                const absoluteIndex = visibleCommandActions.length + visibleRecordResults.length + index;
                return (
                  <button type="button" key={item.id}
                    className={['admin-command-result', absoluteIndex === activeIndex ? 'is-active' : ''].join(' ')}
                    onMouseEnter={() => setActiveIndex(absoluteIndex)}
                    onClick={() => choose(item.id)}>
                    <span className="admin-command-result-icon"><AdminIcon name={item.id} size={16} /></span>
                    <span className="admin-command-result-copy"><strong>{item.label}</strong><small>{item.group} · {descriptionFor(item.id)}</small></span>
                    <AdminIcon name={item.href ? 'external' : 'chevron'} size={15} />
                  </button>
                );
              })}
              {!visibleCommandActions.length && !visibleRecordResults.length && !visibleMatchingItems.length && !recordSearching && (
                <div className="admin-command-empty">没有找到匹配的功能、动作或记录</div>
              )}
            </div>
            <div className="admin-command-foot"><span>↑ ↓ 选择</span><span>Enter 执行/打开</span><span>/ 搜索</span><span>? 快捷键</span><span>Esc 关闭</span></div>
          </section>
        </div>
      )}
    </div>
  );
}
