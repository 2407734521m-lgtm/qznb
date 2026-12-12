export type AdminOpsCategory =
  | 'command'
  | 'members'
  | 'content'
  | 'review'
  | 'comms'
  | 'exports'
  | 'health'
  | 'security'
  | 'personal'
  | 'class';

export interface AdminOpsTool {
  id: string;
  title: string;
  category: AdminOpsCategory;
  description: string;
  action: string;
  keywords: string;
}

export const ADMIN_OPS_CATEGORIES: Array<{ id: AdminOpsCategory | 'all' | 'favorites' | 'recent'; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'favorites', label: '收藏' },
  { id: 'recent', label: '最近使用' },
  { id: 'command', label: '今日指挥' },
  { id: 'members', label: '成员运营' },
  { id: 'content', label: '内容运营' },
  { id: 'review', label: '审核治理' },
  { id: 'comms', label: '沟通触达' },
  { id: 'exports', label: '报表导出' },
  { id: 'health', label: '系统健康' },
  { id: 'security', label: '安全权限' },
  { id: 'personal', label: '个人效率' },
  { id: 'class', label: '班级活动' },
];

const tool = (
  id: string,
  title: string,
  category: AdminOpsCategory,
  description: string,
  action = id,
  keywords = '',
): AdminOpsTool => ({ id, title, category, description, action, keywords });

export const ADMIN_OPS_TOOLS: AdminOpsTool[] = [
  // 今日指挥：把分散队列变成可执行的优先级与简报。
  tool('ops-refresh', '一键全量巡检', 'command', '重新读取成员、内容、审核、反馈、工单与系统计数。', 'refresh', '巡检 刷新 健康'),
  tool('ops-priority', '待办优先级排序', 'command', '按数量、等待时间和风险把待办排成处理顺序。', 'priority', '待办 排序 紧急'),
  tool('ops-overdue', '超时待办识别', 'command', '找出等待最久的举报、反馈、表白、歌声与申诉。', 'overdue', '超时 SLA 积压'),
  tool('ops-daily-brief', '今日运营简报', 'command', '生成可直接复制的今日运营摘要。', 'dailyBrief', '日报 简报 汇总'),
  tool('ops-handover', '管理员交接摘要', 'command', '生成交接说明，包含待办、风险和下一步。', 'handover', '交接 值班'),
  tool('ops-checklist', '今日值班清单', 'command', '按当前积压生成可勾选的值班清单。', 'checklist', '清单 值班 todo'),
  tool('ops-risk-list', '运营风险清单', 'command', '列出积压、异常增长、备份与安全风险。', 'riskList', '风险 异常'),
  tool('ops-focus-three', '今日重点三件事', 'command', '从全部队列里挑出最值得先处理的三件事。', 'focusThree', '重点 优先'),
  tool('ops-health-score', '后台健康分', 'command', '按待办、超时、内容活跃和系统状态计算健康分。', 'healthScore', '健康分 评分'),
  tool('ops-anomaly', '异常突增检测', 'command', '比较今日与近 7 天平均，提示突增或骤降。', 'anomaly', '异常 突增 趋势'),
  tool('ops-quiet-hours', '触达时段建议', 'command', '按当前时间给出公告、弹窗和邮件发送建议。', 'quietHours', '静默时段 发送时间'),
  tool('ops-copy-daily', '复制日报文本', 'command', '生成适合发到聊天里的纯文本日报。', 'copyDaily', '复制 日报 分享'),

  // 成员运营：只使用管理员可见的最小资料，不导出邮箱和电话。
  tool('member-join-rate', '成员加入率', 'members', '计算已加入成员占注册成员的比例。', 'metric:joinRate', '加入率 转化'),
  tool('member-new-7d', '近 7 天新成员', 'members', '统计近 7 天注册人数。', 'metric:newMembers7d', '新成员 注册'),
  tool('member-new-30d', '近 30 天新成员', 'members', '统计近 30 天注册人数。', 'metric:newMembers30d', '新成员 注册'),
  tool('member-not-joined', '未加入成员名单', 'members', '列出尚未加入班级的成员显示名。', 'memberList:notJoined', '未加入 名单'),
  tool('member-no-avatar', '无头像成员', 'members', '统计并列出没有头像的成员。', 'memberList:noAvatar', '头像 资料完整'),
  tool('member-no-bio', '无简介成员', 'members', '统计并列出没有个人简介的成员。', 'memberList:noBio', '简介 资料完整'),
  tool('member-no-real-name', '未填真实姓名', 'members', '统计并列出未填写真实姓名的成员。', 'memberList:noRealName', '真实姓名 资料'),
  tool('member-profile-score', '资料完整度审计', 'members', '按头像、简介、真实姓名和加入状态计算完整度。', 'profileScore', '完整度 审计'),
  tool('member-role-distribution', '角色分布', 'members', '统计普通成员、管理员与超级管理员数量。', 'roleDistribution', '角色 权限'),
  tool('member-growth-rate', '成员增长速度', 'members', '比较近 7 天与近 30 天日均新增。', 'growthRate', '增长 趋势'),
  tool('member-welcome-copy', '新成员欢迎文案', 'members', '生成可复制的新成员欢迎私信。', 'template:welcome', '欢迎 私信'),
  tool('member-profile-reminder', '资料完善提醒文案', 'members', '生成提醒补头像和简介的文案。', 'template:profileReminder', '提醒 资料'),
  tool('member-join-reminder', '未加入提醒文案', 'members', '生成提醒完成加入班级的文案。', 'template:joinReminder', '提醒 加入'),
  tool('member-roster-csv', '成员汇总 CSV', 'members', '导出显示名、用户名、角色、加入状态和注册时间。', 'export:memberCsv', '导出 csv 名单'),
  tool('member-roster-md', '成员汇总 Markdown', 'members', '导出适合存档的成员 Markdown 表格。', 'export:memberMd', '导出 markdown 名单'),
  tool('member-random-pick', '随机抽一位成员', 'members', '从成员名单中随机抽取一位，适合活动点名。', 'randomMember', '随机 点名 抽奖'),

  // 内容运营：总量、增量、结构与选题建议。
  tool('content-posts-today', '今日动态', 'content', '统计今天新增的班级动态。', 'metric:postsToday', '动态 今日'),
  tool('content-posts-7d', '近 7 天动态', 'content', '统计近 7 天新增动态。', 'metric:posts7d', '动态 趋势'),
  tool('content-daily-today', '今日日常帖', 'content', '统计今天新增的日常帖子。', 'metric:dailyToday', '日常 今日'),
  tool('content-comments-7d', '近 7 天评论', 'content', '统计近 7 天新增评论。', 'metric:comments7d', '评论 互动'),
  tool('content-photos-7d', '近 7 天照片', 'content', '统计近 7 天新增相册照片。', 'metric:photos7d', '照片 相册'),
  tool('content-featured', '精选动态数量', 'content', '统计当前精选动态数量。', 'metric:featuredPosts', '精选 推荐'),
  tool('content-pinned', '置顶动态数量', 'content', '统计当前置顶动态数量。', 'metric:pinnedPosts', '置顶'),
  tool('content-hidden', '隐藏动态数量', 'content', '统计被审核隐藏的动态数量。', 'metric:hiddenPosts', '隐藏 审核'),
  tool('content-deleted', '已删除动态数量', 'content', '统计软删除动态数量，便于回收站治理。', 'metric:deletedPosts', '删除 回收站'),
  tool('content-no-image-rate', '无图动态占比', 'content', '计算没有图片的动态占比。', 'noImageRate', '图片 占比'),
  tool('content-activity-score', '内容活跃度评分', 'content', '综合动态、评论、照片和留言计算活跃度。', 'contentScore', '活跃度 评分'),
  tool('content-gap', '内容缺口建议', 'content', '根据近 7 天结构指出最缺的内容类型。', 'contentGap', '缺口 建议'),
  tool('content-topic-ideas', '班级选题灵感', 'content', '按星期和当前内容结构生成选题。', 'topicIdeas', '选题 灵感'),
  tool('content-board-title', '公告标题生成', 'content', '根据输入主题生成多个公告标题。', 'boardTitles', '公告 标题'),
  tool('content-event-copy', '活动文案生成', 'content', '根据输入主题生成活动介绍文案。', 'eventCopy', '活动 文案'),
  tool('content-weekly-plan', '一周内容排期', 'content', '生成一周班级内容发布排期。', 'weeklyPlan', '排期 计划'),

  // 审核治理：积压、分类、模板与文本预检。
  tool('review-reports', '待处理举报', 'review', '统计待处理举报并给出处理入口。', 'metric:reportsPending', '举报 待处理'),
  tool('review-appeals', '待处理申诉', 'review', '统计待处理申诉。', 'metric:appealsPending', '申诉 待处理'),
  tool('review-feedback', '待处理反馈', 'review', '统计开放状态的成员反馈。', 'metric:feedbackOpen', '反馈 待处理'),
  tool('review-hits', '敏感词命中未处理', 'review', '统计尚未处理的敏感词命中。', 'metric:moderationHits', '敏感词 命中'),
  tool('review-love-age', '表白墙最久等待', 'review', '查看表白墙待审内容等待了多久。', 'oldest:love', '表白 等待'),
  tool('review-song-age', '歌声墙最久等待', 'review', '查看歌声墙待审内容等待了多久。', 'oldest:song', '歌声 等待'),
  tool('review-sla', '审核 SLA 估算', 'review', '按积压和等待时间估算审核健康程度。', 'reviewSla', 'SLA 时效'),
  tool('review-report-reasons', '举报原因分类', 'review', '聚合最近举报的目标类型与原因关键词。', 'reportReasons', '举报 分类'),
  tool('review-feedback-kinds', '反馈类型分类', 'review', '聚合反馈类型分布。', 'feedbackKinds', '反馈 分类'),
  tool('review-approve-template', '审核通过回复模板', 'review', '生成温和的审核通过回复。', 'template:approve', '模板 通过'),
  tool('review-reject-template', '审核驳回回复模板', 'review', '生成说明原因的审核驳回回复。', 'template:reject', '模板 驳回'),
  tool('review-appeal-template', '申诉回复模板', 'review', '生成申诉处理回复模板。', 'template:appeal', '模板 申诉'),
  tool('review-text-risk', '文本风险预检', 'review', '检查输入文本中的链接、联系方式和敏感表达。', 'textRisk', '文本 风险 敏感词'),
  tool('review-contact-scan', '联系方式扫描', 'review', '识别输入文本中的手机号、QQ、微信和邮箱。', 'contactScan', '联系方式 隐私'),
  tool('review-duplicate-lines', '重复文本检测', 'review', '找出输入文本中的重复行。', 'duplicateLines', '重复 检测'),
  tool('review-oldest-queue', '最老待审定位', 'review', '找出全部队列里等待最久的一项。', 'oldestQueue', '最老 待审'),

  // 沟通触达：发送前检查与多渠道文案。
  tool('comms-announcement-check', '公告文案检查', 'comms', '检查公告长度、链接、行动指令和可读性。', 'copyCheck:announcement', '公告 检查'),
  tool('comms-popup-check', '弹窗文案检查', 'comms', '检查弹窗是否过长、是否适合手机阅读。', 'copyCheck:popup', '弹窗 检查'),
  tool('comms-email-subject', '邮件主题检查', 'comms', '检查邮件主题长度和吸引力。', 'copyCheck:email', '邮件 主题'),
  tool('comms-notification-copy', '站内通知文案', 'comms', '根据输入主题生成站内通知。', 'template:notification', '通知 文案'),
  tool('comms-maintenance-copy', '维护通知文案', 'comms', '生成维护开始与恢复通知。', 'template:maintenance', '维护 通知'),
  tool('comms-update-copy', '更新通知文案', 'comms', '生成网站或 App 更新通知。', 'template:update', '更新 通知'),
  tool('comms-event-reminder', '活动提醒文案', 'comms', '生成活动开始前提醒。', 'template:eventReminder', '活动 提醒'),
  tool('comms-review-result', '审核结果通知', 'comms', '生成审核结果通知文案。', 'template:reviewResult', '审核 通知'),
  tool('comms-reading-time', '文案阅读时长', 'comms', '估算输入文案的阅读时间。', 'readingTime', '阅读时长 字数'),
  tool('comms-variable-preview', '模板变量预览', 'comms', '把 {name}、{date} 等变量替换成示例值。', 'variablePreview', '变量 模板 预览'),
  tool('comms-link-extract', '链接提取与检查', 'comms', '提取文案中的链接并提示风险域名。', 'linkExtract', '链接 检查'),
  tool('comms-channel-convert', '多渠道文案转换', 'comms', '把同一主题转换成公告、私信和邮件版本。', 'channelConvert', '多渠道 转换'),

  // 报表导出：所有导出都在浏览器本地生成。
  tool('export-snapshot-json', '运营快照 JSON', 'exports', '导出完整运营快照 JSON。', 'export:snapshotJson', '导出 json 快照'),
  tool('export-snapshot-csv', '运营快照 CSV', 'exports', '导出指标名称与数值 CSV。', 'export:snapshotCsv', '导出 csv 快照'),
  tool('export-snapshot-md', '运营快照 Markdown', 'exports', '导出运营快照 Markdown 报告。', 'export:snapshotMd', '导出 markdown 报告'),
  tool('export-todo-csv', '待办清单 CSV', 'exports', '导出各队列待办数量和优先级。', 'export:todoCsv', '导出 待办 csv'),
  tool('export-content-csv', '内容统计 CSV', 'exports', '导出内容总量与近 7 天增量。', 'export:contentCsv', '导出 内容 csv'),
  tool('export-member-summary-csv', '成员汇总指标 CSV', 'exports', '导出成员结构与完整度指标。', 'export:memberSummaryCsv', '导出 成员 csv'),
  tool('export-review-csv', '审核汇总 CSV', 'exports', '导出审核队列与等待时间。', 'export:reviewCsv', '导出 审核 csv'),
  tool('export-diagnostic-json', '系统诊断 JSON', 'exports', '导出浏览器、网络、时区和后台状态诊断。', 'export:diagnosticJson', '导出 诊断 json'),
  tool('export-handover-md', '交接报告 Markdown', 'exports', '导出管理员交接报告。', 'export:handoverMd', '导出 交接 markdown'),
  tool('export-daily-md', '日报 Markdown', 'exports', '导出今日运营日报。', 'export:dailyMd', '导出 日报 markdown'),
  tool('export-weekly-template', '周报生成', 'exports', '按当前数据生成周报草稿。', 'weeklyReport', '周报 报告'),
  tool('export-monthly-template', '月报生成', 'exports', '按当前数据生成月报草稿。', 'monthlyReport', '月报 报告'),

  // 系统健康：真实探活与浏览器诊断，不伪报跨域状态码。
  tool('health-main', '主站可达性', 'health', '检测 qianzhi.pw 在当前浏览器中的可达性与耗时。', 'probe:main', '主站 探活'),
  tool('health-admin', '后台可达性', 'health', '检测 admin.qianzhi.pw 可达性与耗时。', 'probe:admin', '后台 探活'),
  tool('health-music', '音乐站可达性', 'health', '检测 music.qianzhi.pw 可达性与耗时。', 'probe:music', '音乐站 探活'),
  tool('health-cards', '贺卡站可达性', 'health', '检测 cards.qianzhi.pw 可达性与耗时。', 'probe:cards', '贺卡站 探活'),
  tool('health-love', '情侣问答站可达性', 'health', '检测 love.qianzhi.pw 可达性与耗时。', 'probe:love', '问答站 探活'),
  tool('health-db-latency', '数据库延迟', 'health', '用一次轻量查询测量数据库响应时间。', 'dbLatency', '数据库 延迟'),
  tool('health-session', '当前会话状态', 'health', '查看登录会话是否存在及过期时间。', 'sessionStatus', '会话 登录'),
  tool('health-role', '角色权限自检', 'health', '确认当前管理员角色与可见功能范围。', 'roleCheck', '角色 权限'),
  tool('health-browser', '浏览器兼容检查', 'health', '检查触控、剪贴板、全屏和存储能力。', 'browserCheck', '浏览器 兼容'),
  tool('health-network', '网络状态检查', 'health', '查看在线状态、网络类型和估算速度。', 'networkCheck', '网络 状态'),
  tool('health-storage', '本地缓存用量', 'health', '估算后台本地偏好与缓存占用。', 'storageUsage', '缓存 存储'),
  tool('health-sw', 'Service Worker 状态', 'health', '查看离线缓存控制状态。', 'serviceWorker', 'sw 离线 缓存'),
  tool('health-timezone', '时区与时钟校准', 'health', '核对设备时区与 Asia/Shanghai 时间。', 'timezoneCheck', '时区 时间'),
  tool('health-viewport', '屏幕与触控适配', 'health', '查看视口、像素比和触控点数量。', 'viewportCheck', '屏幕 触控 手机'),

  // 安全权限：本地检查，不保存输入的密码或链接。
  tool('security-super-list', '超级管理员功能清单', 'security', '列出仅超级管理员可见的后台功能。', 'superFeatureList', '超管 权限 清单'),
  tool('security-admin-list', '内容管理员功能清单', 'security', '列出普通内容管理员可见的后台功能。', 'adminFeatureList', '管理员 权限 清单'),
  tool('security-sensitive-actions', '敏感操作清单', 'security', '列出删号、改角色、导出等高风险操作。', 'sensitiveActions', '敏感操作 风险'),
  tool('security-password-strength', '密码强度检查', 'security', '在本地检查输入密码强度，不保存、不发送。', 'passwordStrength', '密码 强度'),
  tool('security-phishing-link', '钓鱼链接检查', 'security', '检查输入链接的域名、协议和混淆字符。', 'phishingCheck', '钓鱼 链接 安全'),
  tool('security-url-parse', 'URL 解析器', 'security', '拆解链接的协议、域名、路径和参数。', 'urlParse', 'url 解析'),
  tool('security-login-checklist', '登录安全清单', 'security', '生成管理员登录安全自查清单。', 'loginChecklist', '登录 安全 清单'),
  tool('security-release-checklist', '发布前安全清单', 'security', '生成上线前权限、备份和回滚检查清单。', 'releaseChecklist', '发布 安全 清单'),
  tool('security-backup-checklist', '备份恢复清单', 'security', '生成备份核验与恢复演练清单。', 'backupChecklist', '备份 恢复 清单'),
  tool('security-audit-summary', '最近审计摘要', 'security', '聚合最近管理员操作类型。', 'auditSummary', '审计 日志'),
  tool('security-high-risk-count', '高风险操作统计', 'security', '统计最近审计中的高风险动作。', 'highRiskAudit', '高风险 审计'),
  tool('security-privacy-mask', '隐私遮罩模式', 'security', '一键模糊后台中的邮箱、电话和联系方式。', 'privacyMask', '隐私 遮罩 截图'),

  // 个人效率：偏好只保存在当前浏览器。
  tool('personal-density-compact', '紧凑密度', 'personal', '让后台列表和卡片更紧凑。', 'pref:density-compact', '密度 紧凑'),
  tool('personal-density-comfort', '舒适密度', 'personal', '恢复更宽松的后台间距。', 'pref:density-comfort', '密度 舒适'),
  tool('personal-large-text', '大字号模式', 'personal', '放大后台主要文字。', 'pref:large-text', '字号 大字'),
  tool('personal-high-contrast', '高对比模式', 'personal', '提高后台文字和边框对比度。', 'pref:high-contrast', '对比度 无障碍'),
  tool('personal-reduce-motion', '柔和动效', 'personal', '减少后台动画幅度，保留操作反馈。', 'pref:reduce-motion', '动效 减少动画'),
  tool('personal-full-motion', '完整动效', 'personal', '恢复后台完整动效。', 'pref:full-motion', '动效 动画'),
  tool('personal-focus-mode', '专注处理模式', 'personal', '弱化导航和无关区域，专注当前页面。', 'pref:focus-mode', '专注 模式'),
  tool('personal-reset-prefs', '重置后台偏好', 'personal', '清除密度、字号、对比度和动效偏好。', 'pref:reset', '重置 偏好'),
  tool('personal-shortcuts', '快捷键清单', 'personal', '查看后台键盘快捷键。', 'shortcuts', '快捷键 键盘'),
  tool('personal-fullscreen', '全屏后台', 'personal', '进入或退出浏览器全屏。', 'fullscreen', '全屏'),
  tool('personal-back-top', '回到页面顶部', 'personal', '快速滚动回当前后台页顶部。', 'backTop', '回到顶部 滚动'),
  tool('personal-print-report', '打印当前报告', 'personal', '打开浏览器打印，适合保存 PDF。', 'printReport', '打印 pdf'),

  // 班级活动：名单和文本工具，输入只在本地处理。
  tool('class-random-groups', '随机分组', 'class', '把名单输入框中的姓名随机分成小组。', 'randomGroups', '分组 随机'),
  tool('class-random-call', '随机点名', 'class', '从名单中随机抽取一位同学。', 'randomCall', '点名 随机'),
  tool('class-lottery', '抽奖器', 'class', '从名单中随机抽取中奖者。', 'lottery', '抽奖 随机'),
  tool('class-countdown', '倒计时计算', 'class', '计算到输入日期还有多少天。', 'countdown', '倒计时 日期'),
  tool('class-date-diff', '日期差计算', 'class', '计算两个日期之间相隔天数。', 'dateDiff', '日期差 计算'),
  tool('class-checkin-code', '活动签到码生成', 'class', '生成适合活动现场公布的签到码。', 'checkinCode', '签到码 活动'),
  tool('class-vote-stats', '投票结果统计', 'class', '统计每行一个选项的票数和占比。', 'voteStats', '投票 统计'),
  tool('class-dedupe-names', '报名名单去重', 'class', '去除名单中的重复姓名并保留顺序。', 'dedupeNames', '名单 去重'),
  tool('class-sort-names', '名单排序', 'class', '按中文拼音顺序整理名单。', 'sortNames', '名单 排序'),
  tool('class-seat-plan', '座位随机排布', 'class', '把名单随机排成座位表。', 'seatPlan', '座位 随机'),
  tool('class-anniversary', '纪念日计算', 'class', '计算班级纪念日已经过去多少天。', 'anniversary', '纪念日 日期'),
  tool('class-slogan', '班级口号生成', 'class', '根据输入关键词生成班级口号。', 'slogan', '口号 班级'),
  // 实用功能：直接产出名单、文件、文案或跳转，不做摆设。
  tool('practical-urgent', '处理最紧急待办', 'command', '按风险分找出最该先处理的队列并一键直达。', 'practical:urgent', '紧急 直达 待办'),
  tool('practical-today-plan', '今日处理计划', 'command', '按待办和活跃数据生成今天的处理顺序。', 'practical:todayPlan', '计划 今日 顺序'),
  tool('practical-incomplete', '复制未完善资料名单', 'members', '列出缺头像、简介或真实姓名的成员并复制名单。', 'practical:incomplete', '未完善 名单 复制'),
  tool('practical-not-joined', '复制未加入名单', 'members', '列出尚未加入班级的成员并复制名单。', 'practical:notJoined', '未加入 名单 复制'),
  tool('practical-usernames', '复制全部用户名', 'members', '一键复制全部成员用户名，每行一个。', 'practical:usernames', '用户名 复制 名单'),
  tool('practical-invite-check', '邀请码库存检查', 'members', '看启用中邀请码和新成员增速，提示是否要补码。', 'practical:inviteCheck', '邀请码 库存'),
  tool('practical-announcement', '生成今日公告草稿', 'comms', '结合今日数据和输入主题生成可复制公告。', 'practical:announcement', '公告 草稿 文案'),
  tool('practical-nudge', '生成催办文案', 'comms', '按未完善人数生成礼貌的催完善资料文案。', 'practical:nudge', '催办 提醒 文案'),
  tool('practical-links', '复制入口链接包', 'comms', '一键复制主站、后台、音乐、贺卡等入口纯文本链接。', 'practical:links', '链接 复制 入口'),
  tool('practical-export-members', '下载成员名单 CSV', 'exports', '直接下载成员名单，不含邮箱和电话。', 'practical:exportMembers', '下载 csv 成员'),
  tool('practical-export-queues', '下载待办清单', 'exports', '把各队列数量和等待时间下载成 Markdown。', 'practical:exportQueues', '下载 待办 markdown'),
  tool('practical-site-check', '站点入口巡检', 'health', '逐个探测主站、后台、音乐、贺卡、问答入口是否可达。', 'practical:siteCheck', '巡检 入口 可达'),
  tool('practical-content-advice', '内容活跃建议', 'content', '按近 7 天动态、评论、照片给出补内容建议。', 'practical:contentAdvice', '活跃 建议 内容'),
  tool('practical-config-export', '备份后台个人配置', 'personal', '下载收藏、最近、视图、待办和显示偏好 JSON。', 'practical:configExport', '备份 配置 导出'),
  tool('practical-config-import', '恢复后台个人配置', 'personal', '把备份 JSON 粘贴到文案输入框后运行即可恢复。', 'practical:configImport', '恢复 配置 导入'),
  tool('practical-clear-local', '清理指挥台本地记录', 'personal', '清收藏、最近、视图和个人待办，需输入确认词。', 'practical:clearLocal', '清理 本地 记录'),
];

export function parseLines(value: string): string[] {
  return value
    .split(/[\n,，、;；]+/)
    .map(item => item.trim())
    .filter(Boolean);
}

export function dedupeLines(value: string): string[] {
  return [...new Set(parseLines(value))];
}

export function seededShuffle<T>(items: T[], seedText: string): T[] {
  const result = [...items];
  let seed = 2166136261;
  for (const char of seedText) {
    seed ^= char.charCodeAt(0);
    seed = Math.imul(seed, 16777619);
  }
  const random = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  for (let index = result.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    [result[index], result[target]] = [result[target], result[index]];
  }
  return result;
}

export function groupNames(names: string[], groupSize = 4, seed = 'class'): string[][] {
  const shuffled = seededShuffle(names, seed);
  const groups: string[][] = [];
  for (let index = 0; index < shuffled.length; index += Math.max(1, groupSize)) {
    groups.push(shuffled.slice(index, index + Math.max(1, groupSize)));
  }
  return groups;
}

export function voteStats(value: string): Array<{ name: string; count: number; percent: number }> {
  const counts = new Map<string, number>();
  for (const item of parseLines(value)) counts.set(item, (counts.get(item) ?? 0) + 1);
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count, percent: total ? Math.round(count / total * 1000) / 10 : 0 }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
}

export function textStats(value: string) {
  const chars = [...value].length;
  const chinese = (value.match(/[\u3400-\u9fff]/g) ?? []).length;
  const words = value.trim() ? value.trim().split(/\s+/).length : 0;
  const sentences = value.split(/[。！？!?]+/).filter(item => item.trim()).length;
  const links = value.match(/https?:\/\/[^\s，。；;]+/gi) ?? [];
  const readingMinutes = Math.max(0.1, Math.round((chinese / 350 + Math.max(0, words - chinese) / 180) * 10) / 10);
  return { chars, chinese, words, sentences, links, readingMinutes };
}

export function scanTextRisk(value: string): string[] {
  const risks: string[] = [];
  if (/1[3-9]\d{9}/.test(value)) risks.push('包含疑似手机号');
  if (/(qq|QQ|企鹅)\s*[:：]?\s*\d{5,12}/.test(value)) risks.push('包含疑似 QQ 号');
  if (/(微信|vx|VX|wechat)\s*[:：]?\s*[A-Za-z][-_A-Za-z0-9]{5,19}/.test(value)) risks.push('包含疑似微信号');
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(value)) risks.push('包含邮箱地址');
  if (/https?:\/\//i.test(value)) risks.push('包含外部链接，发布前请确认域名');
  if (/(加我|私聊我|转账|付款|扫码|免费领取|刷单|兼职赚钱)/.test(value)) risks.push('包含引流或交易类表达');
  if (/(傻逼|去死|滚蛋|废物|垃圾人)/.test(value)) risks.push('包含明显攻击性表达');
  if (value.length > 500) risks.push('文本较长，手机端阅读负担较高');
  return risks;
}

export function inspectUrl(value: string) {
  try {
    const url = new URL(value.trim());
    const risks: string[] = [];
    if (url.protocol !== 'https:') risks.push('不是 HTTPS');
    if (url.username || url.password) risks.push('链接中带有账号信息');
    if (/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)) risks.push('直接使用 IP 地址');
    if (url.hostname.includes('xn--')) risks.push('域名使用 punycode，可能混淆真实站点');
    if (/(bit\.ly|t\.cn|tinyurl\.com|shorturl|dwz\.cn)/i.test(url.hostname)) risks.push('短链接，真实去向不透明');
    if (!/(^|\.)qianzhi\.pw$/i.test(url.hostname)) risks.push('不是本站 qianzhi.pw 域名');
    return { ok: true as const, url, risks };
  } catch {
    return { ok: false as const, risks: ['不是有效的完整链接'] };
  }
}

export function passwordStrength(value: string) {
  let score = 0;
  if (value.length >= 8) score += 1;
  if (value.length >= 12) score += 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1;
  if (/\d/.test(value)) score += 1;
  if (/[^A-Za-z0-9]/.test(value)) score += 1;
  if (/(password|123456|qwerty|admin|qianzhi)/i.test(value)) score = Math.max(0, score - 2);
  const label = score <= 1 ? '很弱' : score === 2 ? '偏弱' : score === 3 ? '中等' : score === 4 ? '较强' : '很强';
  return { score, label };
}

export function csvEscape(value: unknown): string {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows: unknown[][]): string {
  return rows.map(row => row.map(csvEscape).join(',')).join('\n');
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '未知';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[index]}`;
}

export function ageLabel(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '暂无记录';
  const time = new Date(iso).getTime();
  if (!Number.isFinite(time)) return '时间未知';
  const minutes = Math.max(0, Math.floor((now - time) / 60000));
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时`;
  const days = Math.floor(hours / 24);
  return `${days} 天 ${hours % 24} 小时`;
}

export function daysBetween(start: string, end: string): number | null {
  const a = new Date(start).getTime();
  const b = new Date(end).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}
