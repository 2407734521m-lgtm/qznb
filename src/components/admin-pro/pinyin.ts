/**
 * 拼音首字母模糊匹配（自研轻量实现，不引新库）。
 * 覆盖 src/lib/adminOps.ts 里 150 个工具标题与关键词出现的全部 351 个汉字。
 * 匹配策略：先原文子串，再首字母子序列；任一命中即算匹配。
 * 首字母取常用读音；个别多音字按工具标题里的常见读法取。
 */

// 351 个汉字（与 INITIALS 一一对应，顺序一致）。
const CHARS =
  '一键全量巡检刷新健康待办优先级排序紧急超时识别积压今日运营简报汇总管理员交接摘要值班清单风险异常重点三件事后台分评突增测趋势触达段建议静默发送间复制文本享成加入率转化近天注册未名无头像资料完整介填真实姓度审计角色布权限长速欢迎案私信善提醒导出随机抽位奖动态帖论互照片相精选数推荐置顶隐藏核已删除回收站图占比内容活跃缺口题灵感公告标生周期划处举申诉反馈敏词命中表白墙最久等歌声估算效原因类型通过模板驳预联系方式扫描老定查弹窗邮主知维护更结果阅读字变览链取与多渠道换快统指诊断月可性探音乐贺卡情侣问答据库延迟当前会话状登录自浏器兼网络地缓存用储离线区钟校准屏幕控适配手功能操作密码强钓鱼安解析备份恢志高遮罩截凑舒大号对障碍柔和减少画专偏好捷盘到页面部滚打印组倒差签投票去座纪念直顺户邀请草稿催包下载个人挥记';

// 与 CHARS 同长：每位是对应汉字的拼音首字母。
const INITIALS =
  'yjqlxjsxjk' + // 一键全量巡检刷新健康
  'dbyxjpxjjc' + // 待办优先级排序紧急超
  'ssbjyjryyj' + // 时识别积压今日运营简
  'bhzglyjjzy' + // 报汇总管理员交接摘要要
  'zbqdfxyczd' + // 值班清单风险异常重点
  'sjshtfptzc' + // 三件事后台分评突增测
  'qscddjyjmf' + // 趋势触达段建议静默发
  'sjfzwbxcjr' + // 送间复制文本享成加入
  'lzhjtzcwmw' + // 率转化近天注册未名无
  'txzlwjztzs' + // 头像资料完整介填真实
  'xdsjjsbqxc' + // 姓度审计角色布权限长
  'shyasxstxd' + // 速欢迎案私信善提醒导
  'csjcwjdttl' + // 出随机抽位奖动态帖论
  'hzpxjxstjz' + // 互照片相精选数推荐置
  'dychyschsz' + // 顶隐藏核已删除回收站
  'tzbnrhyqkt' + // 图占比内容活跃缺口题
  'lgggbszqhc' + // 灵感公告标生周期划处
  'jssfkmcmzb' + // 举申诉反馈敏词命中表
  'bqzjdgsgsx' + // 白墙最久等歌声估算效
  'yylxtgmbb' + // 原因类型通过模板驳预（+下组首字 y 补齐 10 位见下行）
  'y' +
  'lxfssmldct' + // 联系方式扫描老定查弹
  'cyzzwhgjgy' + // 窗邮主知维护更结果阅
  'dzbllqydqd' + // 读字变览链取与多渠道
  'hktzzdykxt' + // 换快统指诊断月可性探
  'yyhkqlwdjk' + // 音乐贺卡情侣问答据库
  'ycdqhhzdlz' + // 延迟当前会话状登录自
  'lqjwldhcyc' + // 浏览器兼网络地缓存用储
  'lxqjzzpmks' + // 离线区钟校准屏幕控适
  'psgnczmmqd' + // 配手功能操作密码强钓
  'yajxbfhzgz' + // 鱼安解析备份恢志高遮
  'zjcsdhdzar' + // 罩截凑舒大号对障碍柔
  'hjshzphjpd' + // 和减少画专偏好捷盘到
  'ymbgdyzdcq' + // 页面部滚打印组倒差签
  'tpqzjnzshy' + // 投票去座纪念直顺户邀
  'qcgcbxzgrhj'; // 请草稿催包下载个人挥记

const INITIAL_MAP = new Map<string, string>();
for (let i = 0; i < CHARS.length && i < INITIALS.length; i += 1) {
  if (!INITIAL_MAP.has(CHARS[i])) INITIAL_MAP.set(CHARS[i], INITIALS[i]);
}

/** 文本转首字母串：汉字取表内首字母，其余字符原样保留（小写）。 */
export function toInitials(text: string): string {
  let out = '';
  for (const ch of text) {
    const initial = INITIAL_MAP.get(ch);
    out += initial ?? ch.toLocaleLowerCase();
  }
  return out;
}

/** 首字母子序列匹配：query 的每个字母按顺序出现在 initials 里。 */
export function initialsSubsequence(query: string, text: string): boolean {
  const initials = toInitials(text);
  let pos = 0;
  for (const ch of query) {
    const found = initials.indexOf(ch, pos);
    if (found === -1) return false;
    pos = found + 1;
  }
  return true;
}

/**
 * 命中判定：query 为空算命中；原文子串命中，或去空格后的
 * 首字母子序列命中。query 只含字母时走首字母通道，含汉字时走子串通道。
 */
export function fuzzyMatch(query: string, ...texts: string[]): boolean {
  const value = query.trim().toLocaleLowerCase();
  if (!value) return true;
  const joined = texts.join(' ');
  if (joined.toLocaleLowerCase().includes(value)) return true;
  const letters = value.replace(/[^a-z]/g, '');
  if (!letters || letters.length !== value.length) return false;
  return texts.some(text => initialsSubsequence(letters, text));
}

/** 供自查：表长是否对齐（不等长时首字母通道会整体错位）。 */
export function pinyinTableAligned(): boolean {
  return CHARS.length === INITIALS.length;
}
