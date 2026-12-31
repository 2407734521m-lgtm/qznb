import { supabase } from './supabase';
import { PERMISSION_ERROR_MESSAGE, isPermissionErrorMessage } from './errorMessage';
import { assertRejectReason } from './recruitHelpers';

// 纯函数（日期、收藏、时间线、部门配色）放在 recruitHelpers 里，不依赖 supabase，
// 这样 node 单测环境也能跑；这里 re-export，页面照旧从本文件引用。
export {
  RECRUIT_PHOTO_MAX_BYTES,
  RECRUIT_PHOTO_TYPES,
  RECRUIT_REJECT_REASONS,
  applicationTimelineSteps,
  assertRejectReason,
  buildTeamRoster,
  departmentColor,
  describeQuotaRequestError,
  formatCloseDeadline,
  formatDateTime,
  formatHolderNames,
  isFavoritePositionId,
  isPositionFull,
  isRecruitClosed,
  isRejectReasonValid,
  isValidQuotaIncreaseCount,
  loadFavoritePositionIds,
  parseHolderNames,
  parseSalaryRange,
  positionOccupied,
  positionRemaining,
  toggleFavoritePositionId,
  validateRecruitPhotoFile,
  validateRecruitPin,
} from './recruitHelpers';
export type { ParsedSalaryRange, TimelineApplicationInput, TimelineStep } from './recruitHelpers';

export const RECRUIT_COMPANY = '瑞氏集团有限公司';

// 新表不在生成的 Database 类型里，与站内已有新表的做法一致，用 any 调用。
const db = supabase as any;

export interface RecruitPosition {
  id: number;
  created_at: string;
  title: string;
  department: string;
  quota: number;
  salary_min: number | null;
  salary_max: number | null;
  description: string;
  requirements: string;
  is_open: boolean;
  sort_order: number;
  /** 已入职的任职人姓名（库里 holder_names，后台可改；占名额）。 */
  holder_names: string[];
}

export interface RecruitPositionAdmin extends RecruitPosition {
  approved_count: number;
  pending_count: number;
  total_count: number;
}

export interface RecruitApplication {
  id: number;
  created_at: string;
  position_id: number;
  position_title: string;
  name: string;
  qq_email: string;
  phone: string;
  intro: string;
  experience: string;
  status: 'pending' | 'approved' | 'rejected' | 'dismissed';
  admin_note: string;
  reviewed_at: string | null;
  email_sent_at: string | null;
  email_status: string;
  interview_at: string | null;
  interview_note: string;
  /** 入职照片在 avatars 桶里的路径（recruit/<uuid>/…），没传为空字符串。 */
  photo_path: string;
  /** 是否为别人代填（后台管理界面显示是后续工作，这批只存字段）。 */
  is_proxy?: boolean;
  recommender_email?: string | null;
  recommender_name?: string | null;
  /** 候选人邮箱是否已验证：候选人收码为 true，推荐人代验为 false。 */
  candidate_email_verified?: boolean;
}

export interface RecruitMyApplication {
  id: number;
  position_id: number;
  position_title: string;
  status: 'pending' | 'approved' | 'rejected' | 'dismissed';
  created_at: string;
  reviewed_at: string | null;
  admin_note: string;
  interview_at: string | null;
  interview_note: string;
  /** 入职照片在 avatars 桶里的路径，没传为空字符串。 */
  photo_path: string;
}

export interface RecruitStats {
  total_positions: number;
  open_positions: number;
  total_applications: number;
  pending: number;
  approved: number;
  rejected: number;
  by_position: {
    position_id: number;
    title: string;
    quota: number;
    approved: number;
    pending: number;
    total: number;
  }[];
}

export const QQ_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/i;

export const STATUS_LABEL: Record<RecruitApplication['status'], string> = {
  pending: '待审核',
  approved: '已通过',
  rejected: '未通过',
  dismissed: '已离职',
};

export function salaryText(p: Pick<RecruitPosition, 'salary_min' | 'salary_max'>): string {
  if (p.salary_min == null && p.salary_max == null) return '面议';
  if (p.salary_min != null && p.salary_max != null) return `${p.salary_min}–${p.salary_max}元/月`;
  if (p.salary_min != null) return `${p.salary_min}元/月起`;
  return `最高${p.salary_max}元/月`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

/** 公开职位列表（只读开放中的职位）。 */
export async function listOpenPositions(): Promise<RecruitPosition[]> {
  const { data, error } = await db
    .from('recruit_positions')
    .select('id,created_at,title,department,quota,salary_min,salary_max,description,requirements,is_open,sort_order,holder_names')
    .eq('is_open', true)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as RecruitPosition[];
}

/** 各职位已通过（已招）人数。 */
export async function getPositionCounts(): Promise<Record<number, number>> {
  const { data, error } = await db.rpc('recruit_position_counts');
  if (error) throw new Error(error.message);
  const map: Record<number, number> = {};
  for (const row of (data ?? []) as { position_id: number; approved_count: number }[]) {
    map[row.position_id] = Number(row.approved_count || 0);
  }
  return map;
}

export async function getOpenPosition(id: number): Promise<RecruitPosition | null> {
  const { data, error } = await db
    .from('recruit_positions')
    .select('id,created_at,title,department,quota,salary_min,salary_max,description,requirements,is_open,sort_order,holder_names')
    .eq('id', id)
    .eq('is_open', true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data ?? null) as RecruitPosition | null;
}

export interface SubmitApplicationInput {
  positionId: number;
  name: string;
  qqEmail: string;
  phone: string;
  intro: string;
  experience: string;
  /** 邮箱验证码（6 位）：先在 recruit-verify 里发码，提交时由服务端原子消费。 */
  code?: string;
  /** 免码 token（功能 A）：已验证过的邮箱 30 天内可替代 code，二选一。 */
  verifyToken?: string;
  /** 为别人聘请（代填）：打开后必填推荐人邮箱与名字。代填不用验证码、
   * 不用 token，直接提交；候选人 QQ 邮箱选填（可为空）。 */
  isProxy?: boolean;
  recommenderEmail?: string;
  recommenderName?: string;
  /** 入职照片（可选，已按头像流程压好图）；有它时走 multipart 提交。 */
  photo?: File | null;
  /** 入职照片的 128 小图（makeThumbFile 生成），与原图一起发给服务端。 */
  photoThumb?: File | null;
}

export interface SubmitApplicationResult {
  ok: boolean;
  id?: number;
  reason?: string;
  avatarCheck?: 'ok' | 'missing' | 'unavailable';
  confirmationEmailSent?: boolean;
  /** 服务端存好的入职照片路径，没传照片时为空字符串。 */
  photoPath?: string;
  /** 本次验码成功后签发的免码 token（30 天有效），前端存到本设备。 */
  verifyToken?: string;
  verifyExpiresAt?: string;
}

/** 招聘邮箱验证码的用途：apply 应聘提交 / position_request 申请新增岗位 / pin_reset 重设专属代码 / register 注册应聘者账号。 */
export type RecruitVerifyPurpose = 'apply' | 'position_request' | 'pin_reset' | 'register';

/**
 * 请求招聘邮箱验证码（6 位）：走 recruit-verify 发码。服务端不透露发送成败，
 * 限流（60 秒冷却、每小时每邮箱最多 5 次）也在服务端做，前端只展示倒计时。
 */
export async function requestRecruitVerifyCode(qqEmail: string, purpose: RecruitVerifyPurpose): Promise<void> {
  const { data, error } = await supabase.functions.invoke('recruit-verify', {
    body: { action: 'request_code', qqEmail, purpose },
  });
  if (error) throw new Error(error.message);
  if (!data || data.ok !== true) throw new Error('验证码暂时无法发送，请稍后重试。');
}

// ---------- 免码 token（功能 A） ----------
// 验码成功后服务端签发的验证 token（30 天有效、邮箱级），只认本设备/浏览器：
// 存 localStorage，换设备、清浏览器数据后要重新验一次码，不然别人知道
// QQ 邮箱就能冒用应聘。服务端每次提交都重验 token（哈希 + 邮箱 + 未过期），
// 前端传的“已验证”标志一律不作数。

export interface RecruitVerifiedToken {
  qqEmail: string;
  verifyToken: string;
  expiresAt: string;
}

const VERIFIED_TOKEN_STORAGE_KEY = 'qz_recruit_verified';

/** 读本设备存的免码 token：邮箱对不上、或本地已过期，都按没有处理。 */
export function loadVerifiedRecruitToken(qqEmail: string): RecruitVerifiedToken | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(VERIFIED_TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RecruitVerifiedToken>;
    if (parsed.qqEmail !== qqEmail.trim().toLowerCase()) return null;
    if (typeof parsed.verifyToken !== 'string' || !parsed.verifyToken) return null;
    if (!parsed.expiresAt || Date.parse(parsed.expiresAt) <= Date.now()) return null;
    return { qqEmail: parsed.qqEmail, verifyToken: parsed.verifyToken, expiresAt: parsed.expiresAt };
  } catch {
    return null;
  }
}

/** 存免码 token 到本设备。存不进也不拦提交：下次再收一次码。 */
export function saveVerifiedRecruitToken(token: RecruitVerifiedToken): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(VERIFIED_TOKEN_STORAGE_KEY, JSON.stringify(token));
  } catch {
    // 存不进也不拦提交。
  }
}

/** 清掉本设备存的免码 token（传邮箱时只清对得上的那条，不传则全清）。 */
export function clearVerifiedRecruitToken(qqEmail?: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!qqEmail) {
      localStorage.removeItem(VERIFIED_TOKEN_STORAGE_KEY);
      return;
    }
    const raw = localStorage.getItem(VERIFIED_TOKEN_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<RecruitVerifiedToken>;
    if (parsed.qqEmail === qqEmail.trim().toLowerCase()) {
      localStorage.removeItem(VERIFIED_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

/** 确认本设备存的免码 token 是否仍有效（调 recruit-verify check，服务端重验）。 */
export async function checkRecruitVerifiedToken(qqEmail: string, verifyToken: string): Promise<boolean> {
  try {
    const { data, error } = await supabase.functions.invoke('recruit-verify', {
      body: { action: 'check', qqEmail, verify_token: verifyToken },
    });
    if (error) return false;
    return data?.valid === true;
  } catch {
    return false;
  }
}

/**
 * 提交申请：走服务端 recruit-apply 函数，先验证邮箱（免码 token 或 6 位
 * 验证码，错码/过期/已消费直接拦下，不写申请行），再校验 QQ 有没有头像。
 * 没头像直接拒绝并返回原因；名额与重复投递校验仍在 submit_recruit_application RPC 里。
 * 带照片时走 multipart：原图 + 128 小图一起发，服务端按魔数再验一次类型与大小，
 * 存入 avatars 桶 recruit/<uuid>/…；审核通过后按 QQ 邮箱找站内账号、没头像时设为头像。
 * 代填（isProxy）时带推荐人邮箱与名字，不用验证码、不用 token，直接提交；
 * 候选人 QQ 邮箱选填（可为空）。自己应聘验码成功后服务端回的免码 token
 * 在结果里返回。
 */
export async function submitApplicationChecked(input: SubmitApplicationInput): Promise<SubmitApplicationResult> {
  // 代填不用验证码、不用 token，不发 verify 字段；自己应聘才发二选一。
  const verifyFields: Record<string, unknown> = input.isProxy
    ? {}
    : input.verifyToken
      ? { verifyToken: input.verifyToken }
      : { code: input.code ?? '' };
  const proxyFields: Record<string, unknown> = input.isProxy
    ? {
        isProxy: true,
        recommenderEmail: input.recommenderEmail ?? '',
        recommenderName: input.recommenderName ?? '',
      }
    : {};
  const body: Record<string, unknown> | FormData = input.photo
    ? (() => {
        const form = new FormData();
        form.append('positionId', String(input.positionId));
        form.append('name', input.name);
        form.append('qqEmail', input.qqEmail);
        form.append('phone', input.phone);
        form.append('intro', input.intro);
        form.append('experience', input.experience);
        for (const [key, value] of Object.entries({ ...verifyFields, ...proxyFields })) {
          form.append(key, String(value));
        }
        form.append('photo', input.photo as File);
        if (input.photoThumb) form.append('photoThumb', input.photoThumb);
        return form;
      })()
    : {
        positionId: input.positionId,
        name: input.name,
        qqEmail: input.qqEmail,
        phone: input.phone,
        intro: input.intro,
        experience: input.experience,
        ...verifyFields,
        ...proxyFields,
      };
  const { data, error } = await supabase.functions.invoke('recruit-apply', { body });
  if (error) throw new Error(error.message);
  const result = data as SubmitApplicationResult;
  if (result && typeof result === 'object') {
    // 服务端字段是 snake_case，转成前端驼峰。
    if (typeof (result as unknown as { verify_token?: unknown }).verify_token === 'string') {
      result.verifyToken = (result as unknown as { verify_token: string }).verify_token;
    }
    if (typeof (result as unknown as { verify_expires_at?: unknown }).verify_expires_at === 'string') {
      result.verifyExpiresAt = (result as unknown as { verify_expires_at: string }).verify_expires_at;
    }
  }
  return result;
}

export function describeSubmitError(message: string): string {
  if (message.includes('position full')) return '这个职位已经招满了，暂时不能再报名。';
  if (message.includes('position closed')) return '这个职位已经关闭报名了。';
  if (message.includes('recruit closed')) return '招聘已结束，不能再报名。';
  if (message.includes('already applied')) return '这个 QQ 邮箱已经投过这个职位了，请等待审核结果。';
  if (message.includes('bad email')) return 'QQ 邮箱格式不对，请检查一下。';
  if (message.includes('bad name')) return '请填写姓名（20 字以内）。';
  if (message.includes('proxy limit')) return '24 小时内最多帮别人应聘 3 次，请明天再试。';
  if (message.includes('proxy same email')) return '推荐人邮箱不能和候选人邮箱相同。';
  if (message.includes('bad verify email')) return '验证邮箱不对，请重新验证。';
  return '提交失败，请稍后重试。';
}

/** recruit-apply 返回的原因：RPC 原样错误走上面的映射，没头像那句中文与验证码错误直接显示。 */
export function describeApplyResultError(reason: string): string {
  if (!reason) return '提交失败，请稍后重试。';
  if (reason.includes('verify_token_invalid')) return '验证已过期，请重新获取验证码。';
  if (reason.includes('验证码错误或已过期')) return '验证码错误或已过期，请重新获取验证码。';
  if (
    reason.includes('position full') ||
    reason.includes('position closed') ||
    reason.includes('recruit closed') ||
    reason.includes('already applied') ||
    reason.includes('bad email') ||
    reason.includes('bad name') ||
    reason.includes('proxy limit') ||
    reason.includes('proxy same email') ||
    reason.includes('bad verify email')
  ) {
    return describeSubmitError(reason);
  }
  return reason;
}

/** 公开读招聘关闭时间：没设返回 null。 */
export async function getRecruitCloseAt(): Promise<string | null> {
  const { data, error } = await db.rpc('public_recruit_close_at');
  if (error) throw new Error(error.message);
  return (data ?? null) as string | null;
}

/** 管理端：设定 / 清除招聘关闭时间（传 null 清除、重新开放）。返回设定后的值。 */
export async function adminSetRecruitCloseAt(closeAt: string | null): Promise<string | null> {
  const { data, error } = await db.rpc('admin_set_recruit_close_at', {
    p_close_at: closeAt,
  });
  if (error) throw new Error(error.message);
  return (data ?? null) as string | null;
}

export function describeCloseAtError(message: string): string {
  if (isPermissionErrorMessage(message)) return PERMISSION_ERROR_MESSAGE;
  if (message.includes('forbidden')) return '需要超级管理员权限。';
  return '保存关闭时间失败，请稍后重试。';
}

/**
 * 注册时验码：消费 register 用途的 6 位码，成功返回免码 token（30 天有效）。
 * recruit-verify 验码失败时回 HTTP 400，前端按“验证码错误或已过期”提示
 * （邮箱格式已在调用前用 QQ_EMAIL_RE 拦过，400 只剩错码/过期/超次三种情况）。
 */
export async function verifyRecruitRegisterCode(
  qqEmail: string,
  code: string,
): Promise<{ verifyToken: string; verifyExpiresAt: string }> {
  const { data, error } = await supabase.functions.invoke('recruit-verify', {
    body: { action: 'verify_code', qqEmail, purpose: 'register', code },
  });
  if (error) throw new Error('验证码错误或已过期，请重新获取验证码。');
  if (!data || data.ok !== true || typeof data.verify_token !== 'string') {
    throw new Error(
      typeof data?.error === 'string' && data.error
        ? data.error
        : '验证码错误或已过期，请重新获取验证码。',
    );
  }
  return {
    verifyToken: data.verify_token as string,
    verifyExpiresAt: data.expires_at as string,
  };
}

/** 请求招聘进度查询验证码。服务端不会透露该邮箱是否存在申请记录。 */
export async function requestRecruitProgressCode(qqEmail: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke('recruit-progress', {
    body: { action: 'request_code', qqEmail },
  });
  if (error) throw new Error(error.message);
  if (!data || data.ok !== true) throw new Error('验证码暂时无法发送，请稍后重试。');
}

/** 验证邮箱验证码后读取申请进度；验证码由服务端一次性消费。 */
export async function myApplications(qqEmail: string, code: string): Promise<RecruitMyApplication[]> {
  const { data, error } = await supabase.functions.invoke('recruit-progress', {
    body: { action: 'verify_code', qqEmail, code },
  });
  if (error) throw new Error(error.message);
  if (!data || data.ok !== true || !Array.isArray(data.applications)) {
    throw new Error('验证码错误或已过期，请重新申请验证码。');
  }
  return data.applications as RecruitMyApplication[];
}

/** 管理端：统计。 */
export async function adminRecruitStats(): Promise<RecruitStats> {
  const { data, error } = await db.rpc('admin_recruit_stats');
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return row as RecruitStats;
}

/** 管理端：全部职位（含关闭的）与各状态人数。 */
export async function adminListPositions(): Promise<RecruitPositionAdmin[]> {
  const { data, error } = await db.rpc('admin_list_recruit_positions');
  if (error) throw new Error(error.message);
  return (data ?? []) as RecruitPositionAdmin[];
}

export interface UpsertPositionInput {
  id: number | null;
  title: string;
  department: string;
  quota: number;
  salaryMin: number | null;
  salaryMax: number | null;
  description: string;
  requirements: string;
  isOpen: boolean;
  sortOrder: number;
  holderNames: string[];
}

/** 管理端：新增 / 编辑职位。 */
export async function adminUpsertPosition(input: UpsertPositionInput): Promise<number> {
  const { data, error } = await db.rpc('admin_upsert_recruit_position', {
    p_id: input.id,
    p_title: input.title,
    p_department: input.department,
    p_quota: input.quota,
    p_salary_min: input.salaryMin,
    p_salary_max: input.salaryMax,
    p_description: input.description,
    p_requirements: input.requirements,
    p_is_open: input.isOpen,
    p_sort_order: input.sortOrder,
    p_holder_names: input.holderNames,
  });
  if (error) throw new Error(error.message);
  return data as number;
}

export function describeUpsertPositionError(message: string): string {
  if (isPermissionErrorMessage(message)) return PERMISSION_ERROR_MESSAGE;
  if (message.includes('bad holders')) return '任职人名字不对：每人 20 字以内，多个名字用顿号隔开。';
  if (message.includes('forbidden')) return '需要超级管理员权限。';
  return '保存失败：' + (message || '请稍后重试。');
}

/** 管理端：申请列表。 */
export async function adminListApplications(
  positionId: number | null,
  status: string,
): Promise<RecruitApplication[]> {
  const { data, error } = await db.rpc('admin_list_recruit_applications', {
    p_position_id: positionId,
    p_status: status === 'all' ? null : status,
    p_limit: 100,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as RecruitApplication[];
}

export interface ReviewResult {
  id: number;
  position_id: number;
  position_title: string;
  name: string;
  qq_email: string;
  status: 'approved' | 'rejected';
}

/** 管理端：审核通过 / 驳回。满员时服务端拒绝通过。通过时可一并记面试时间与说明。 */
export async function adminReviewApplication(
  id: number,
  status: 'approved' | 'rejected',
  note: string,
  interviewAt: string | null = null,
  interviewNote = '',
): Promise<ReviewResult> {
  // 驳回理由必填：先在前端拦一道，服务端 RPC 同样校验（绕过前端也拦得住）。
  assertRejectReason(status, note);
  const { data, error } = await db.rpc('admin_review_recruit_application', {
    p_id: id,
    p_status: status,
    p_note: note,
    p_interview_at: interviewAt,
    p_interview_note: interviewNote,
  });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return row as ReviewResult;
}

export interface BatchReviewResult {
  processed: number;
  skipped: number;
  stopped_full: boolean;
  results: { id: number; result: 'done' | 'skipped' | 'full' }[];
}

/** 管理端：批量审核多份申请。名额满了的那份及之后同职位的份会被跳过，不超员。 */
export async function adminReviewApplicationsBatch(
  ids: number[],
  status: 'approved' | 'rejected',
  note: string,
): Promise<BatchReviewResult> {
  // 批量驳回理由必填：先在前端拦一道，服务端 RPC 在动任何一行之前同样校验。
  assertRejectReason(status, note);
  const { data, error } = await db.rpc('admin_review_recruit_applications_batch', {
    p_ids: ids,
    p_status: status,
    p_note: note,
  });
  if (error) throw new Error(error.message);
  return data as BatchReviewResult;
}

export function describeBatchReviewError(message: string): string {
  if (isPermissionErrorMessage(message)) return PERMISSION_ERROR_MESSAGE;
  if (message.includes('forbidden')) return '需要超级管理员权限。';
  if (message.includes('reject reason required')) return '驳回须填写理由，请先填写统一驳回理由。';
  if (message.includes('reject reason too long')) return '驳回理由过长，请控制在 500 字以内。';
  if (message.includes('bad ids')) return '请选择要审核的申请。';
  if (message.includes('bad status')) return '审核状态不正确。';
  return '批量审核失败，请稍后重试。';
}

/** 管理端：通过后补填 / 修改面试时间（传 null 可清除）。 */
export async function adminSetRecruitInterview(
  id: number,
  interviewAt: string | null,
  interviewNote: string,
): Promise<{ id: number; interview_at: string | null; interview_note: string }> {
  const { data, error } = await db.rpc('admin_set_recruit_interview', {
    p_id: id,
    p_interview_at: interviewAt,
    p_interview_note: interviewNote,
  });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return row as { id: number; interview_at: string | null; interview_note: string };
}

export function describeInterviewError(message: string): string {
  if (isPermissionErrorMessage(message)) return PERMISSION_ERROR_MESSAGE;
  if (message.includes('not approved')) return '只有已通过的申请才能安排面试。';
  if (message.includes('forbidden')) return '需要超级管理员权限。';
  return '保存面试时间失败，请稍后重试。';
}

export function describeReviewError(message: string): string {
  if (isPermissionErrorMessage(message)) return PERMISSION_ERROR_MESSAGE;
  if (message.includes('position full')) return '这个职位已经招满了，无法再通过。';
  if (message.includes('already reviewed')) return '这条申请已经审核过了。';
  if (message.includes('forbidden')) return '需要超级管理员权限。';
  return '审核失败，请稍后重试。';
}

// ---------- 申请新增岗位 ----------

export type PositionRequestStatus = 'pending' | 'approved' | 'rejected';

export interface RecruitPositionRequest {
  id: number;
  created_at: string;
  title: string;
  department: string;
  salary_min: number | null;
  salary_max: number | null;
  description: string;
  qq_email: string;
  status: PositionRequestStatus;
  admin_note: string;
  reviewed_at: string | null;
  created_position_id: number | null;
}

export const POSITION_REQUEST_STATUS_LABEL: Record<PositionRequestStatus, string> = {
  pending: '待审核',
  approved: '已通过',
  rejected: '未通过',
};

export interface SubmitPositionRequestInput {
  title: string;
  department: string;
  salaryMin: number | null;
  salaryMax: number | null;
  description: string;
  qqEmail: string;
  /** 邮箱验证码（6 位）：先在 recruit-verify 里发码，提交时由服务端原子消费。 */
  code?: string;
  /** 免码 token（功能 A）：已验证过的邮箱 30 天内可替代 code，二选一。 */
  verifyToken?: string;
}

export interface SubmitPositionRequestResult {
  id: number;
  /** 本次验码成功后签发的免码 token（30 天有效），前端存到本设备。 */
  verifyToken?: string;
  verifyExpiresAt?: string;
}

/**
 * 游客申请新增岗位：走 recruit-position-request 薄函数，先验邮箱验证码
 * 再调 submit_recruit_position_request RPC。同名岗位已在招、或同名申请还在
 * 待审，服务端直接拒绝。直调 RPC 已收回 anon 授权，绕过验证码调不进来。
 */
export async function submitPositionRequest(input: SubmitPositionRequestInput): Promise<SubmitPositionRequestResult> {
  const { data, error } = await supabase.functions.invoke('recruit-position-request', {
    body: {
      title: input.title,
      department: input.department,
      salaryMin: input.salaryMin,
      salaryMax: input.salaryMax,
      description: input.description,
      qqEmail: input.qqEmail,
      ...(input.verifyToken ? { verify_token: input.verifyToken } : { code: input.code ?? '' }),
    },
  });
  if (error) throw new Error(error.message);
  if (!data || data.ok !== true) {
    throw new Error(typeof data?.reason === 'string' && data.reason ? data.reason : '提交失败，请稍后重试。');
  }
  return {
    id: data.id as number,
    ...(typeof data.verify_token === 'string' ? { verifyToken: data.verify_token as string } : {}),
    ...(typeof data.verify_expires_at === 'string'
      ? { verifyExpiresAt: data.verify_expires_at as string }
      : {}),
  };
}

export function describePositionRequestError(message: string): string {
  if (message.includes('verify_token_invalid')) return '验证已过期，请重新获取验证码。';
  if (message.includes('验证码错误或已过期')) return '验证码错误或已过期，请重新获取验证码。';
  if (message.includes('position exists')) return '这个岗位已经在招聘了，不用再申请。';
  if (message.includes('already requested')) return '这个岗位已经有人申请过了，正在审核中，请耐心等一下。';
  if (message.includes('bad email')) return 'QQ 邮箱格式不对，请检查一下。';
  if (message.includes('bad title')) return '请填写岗位名称（30 字以内）。';
  if (message.includes('bad department')) return '部门名称不对（20 字以内）。';
  if (message.includes('bad salary')) return '薪资范围格式不对，例如 6000–9000。';
  if (message.includes('bad text')) return '岗位描述太长了（2000 字以内）。';
  return '提交失败，请稍后重试。';
}

/** 管理端：新增岗位申请列表（status 传 'all' 查全部）。 */
export async function adminListPositionRequests(status: string): Promise<RecruitPositionRequest[]> {
  const { data, error } = await db.rpc('admin_list_recruit_position_requests', {
    p_status: status === 'all' ? null : status,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as RecruitPositionRequest[];
}

export interface ReviewPositionRequestResult {
  id: number;
  title: string;
  status: PositionRequestStatus;
  created_position_id: number | null;
}

/** 管理端：审核新增岗位申请。通过时服务端自动新建该职位（名额 1 人）。 */
export async function adminReviewPositionRequest(
  id: number,
  status: 'approved' | 'rejected',
  note: string,
): Promise<ReviewPositionRequestResult> {
  const { data, error } = await db.rpc('admin_review_recruit_position_request', {
    p_id: id,
    p_status: status,
    p_note: note,
  });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return row as ReviewPositionRequestResult;
}

export function describePositionRequestReviewError(message: string): string {
  if (isPermissionErrorMessage(message)) return PERMISSION_ERROR_MESSAGE;
  if (message.includes('already reviewed')) return '这条申请已经审核过了。';
  if (message.includes('request not found')) return '这条申请找不到了。';
  if (message.includes('position exists')) return '这个岗位已经在职位列表里了。';
  if (message.includes('forbidden')) return '需要超级管理员权限。';
  return '审核失败，请稍后重试。';
}

// ---------- 申请增加名额（扩招） ----------
// 与「申请新增岗位」（recruit_position_requests）分开：扩招指向一个已存在的
// 满员职位，通过后只给该职位加名额，不建新职位。提交走公开 Edge Function
// recruit-quota，先调 recruit-verify 验邮箱验证码再落库；验证码那条线
// （recruit_apply_challenges + recruit-verify）尚未合并落地前，
// 请求验证码与提交都会被服务端拒绝，不留口子。

export type QuotaRequestStatus = 'pending' | 'approved' | 'rejected';

export interface RecruitQuotaRequest {
  id: number;
  created_at: string;
  position_id: number;
  position_title: string;
  department: string;
  current_quota: number;
  requested_additional: number;
  reason: string;
  qq_email: string;
  status: QuotaRequestStatus;
  admin_note: string;
  reviewed_at: string | null;
  quota_before: number | null;
  quota_after: number | null;
}

export const QUOTA_REQUEST_STATUS_LABEL: Record<QuotaRequestStatus, string> = {
  pending: '待审核',
  approved: '已通过',
  rejected: '未通过',
};

/** 申请扩招：向申请人的 QQ 邮箱发验证码（与应聘提交共用 recruit-verify）。 */
export async function requestRecruitQuotaCode(qqEmail: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke('recruit-verify', {
    body: { action: 'request_code', qqEmail, purpose: 'quota_increase' },
  });
  if (error) throw new Error(error.message);
  if (!data || data.ok !== true) throw new Error('验证码暂时无法发送，请稍后重试。');
}

export interface SubmitQuotaRequestInput {
  positionId: number;
  requestedAdditional: number;
  reason: string;
  qqEmail: string;
  code: string;
}

export interface SubmitQuotaRequestResult {
  ok: boolean;
  id?: number;
  reason?: string;
}

/** 提交扩招请求：走服务端 recruit-quota 函数，先验邮箱验证码再提交。 */
export async function submitQuotaRequestChecked(input: SubmitQuotaRequestInput): Promise<SubmitQuotaRequestResult> {
  const { data, error } = await supabase.functions.invoke('recruit-quota', {
    body: {
      positionId: input.positionId,
      requestedAdditional: input.requestedAdditional,
      reason: input.reason,
      qqEmail: input.qqEmail,
      code: input.code,
    },
  });
  if (error) throw new Error(error.message);
  return data as SubmitQuotaRequestResult;
}

/** 管理端：扩招请求列表（status 传 'all' 查全部）。 */
export async function adminListQuotaRequests(status: string): Promise<RecruitQuotaRequest[]> {
  const { data, error } = await db.rpc('admin_list_recruit_quota_requests', {
    p_status: status === 'all' ? null : status,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as RecruitQuotaRequest[];
}

export interface ReviewQuotaRequestResult {
  id: number;
  position_id: number;
  position_title: string;
  status: QuotaRequestStatus;
  quota_before: number | null;
  quota_after: number | null;
}

/** 管理端：审核扩招请求。通过时服务端把该职位的名额加上请求的人数。 */
export async function adminReviewQuotaRequest(
  id: number,
  status: 'approved' | 'rejected',
  note: string,
): Promise<ReviewQuotaRequestResult> {
  const { data, error } = await db.rpc('admin_review_recruit_quota_request', {
    p_id: id,
    p_status: status,
    p_note: note,
  });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return row as ReviewQuotaRequestResult;
}

export function describeQuotaRequestReviewError(message: string): string {
  if (isPermissionErrorMessage(message)) return PERMISSION_ERROR_MESSAGE;
  if (message.includes('already reviewed')) return '这条申请已经审核过了。';
  if (message.includes('request not found')) return '这条申请找不到了。';
  if (message.includes('position not found')) return '这个职位找不到了。';
  if (message.includes('forbidden')) return '需要超级管理员权限。';
  return '审核失败，请稍后重试。';
}

/** 管理端：审核后发邮件（录用通知 / 婉拒）。 */
export async function sendRecruitEmail(
  applicationId: number,
  kind: 'offer' | 'rejection',
): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await supabase.functions.invoke('recruit-notify', {
    body: { applicationId, kind },
  });
  if (error) return { ok: false, error: error.message };
  if (data && typeof data === 'object' && 'error' in data) {
    return { ok: false, error: String((data as { error: unknown }).error) };
  }
  return { ok: true };
}

// ---------- 分享 ----------

/** 分享职位：优先调系统分享，不支持时复制链接。返回分享 / 已复制 / 失败。 */
export async function sharePosition(
  title: string,
  positionId: number,
): Promise<'shared' | 'copied' | 'failed'> {
  const url = `${window.location.origin}/#/jobs/${positionId}`;
  const text = `${RECRUIT_COMPANY}正在招聘「${title}」，来看看。`;
  try {
    const nav = navigator as Navigator & { share?: (data: ShareData) => Promise<void> };
    if (typeof nav.share === 'function') {
      await nav.share({ title: `${RECRUIT_COMPANY}招聘：${title}`, text, url });
      return 'shared';
    }
  } catch {
    // 用户在系统分享里点了取消，也按失败处理，不报错。
    return 'failed';
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      return 'copied';
    }
  } catch {
    // 走下面的兜底复制。
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = url;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    return 'copied';
  } catch {
    return 'failed';
  }
}

// ---------- 应聘者账号（功能 C） ----------
// QQ 邮箱 + 专属代码登录：会话 token 存本设备 localStorage（30 天有效），
// 每次查档案、换头像服务端都重验会话，前端不藏权限。头像默认 QQ 头像地址，
// avatar_path 有值时服务端给 1 小时有效的签名链接（avatars 桶是私有的）。

/** QQ 头像地址：应聘时已验过这个 QQ 换过头像，没上传头像时就用它。 */
export function qqAvatarUrl(qqEmail: string): string {
  const qq = qqEmail.trim().split('@')[0];
  return `https://q1.qlogo.cn/g?b=qq&nk=${encodeURIComponent(qq)}&s=100`;
}

export interface ApplicantSession {
  qqEmail: string;
  sessionToken: string;
  expiresAt: string;
}

const APPLICANT_SESSION_STORAGE_KEY = 'qz_recruit_session';

/** 读本设备存的应聘者登录会话：过期按没有处理。 */
export function loadApplicantSession(): ApplicantSession | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(APPLICANT_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ApplicantSession>;
    if (typeof parsed.qqEmail !== 'string' || typeof parsed.sessionToken !== 'string') return null;
    if (!parsed.expiresAt || Date.parse(parsed.expiresAt) <= Date.now()) return null;
    return { qqEmail: parsed.qqEmail, sessionToken: parsed.sessionToken, expiresAt: parsed.expiresAt };
  } catch {
    return null;
  }
}

/** 存应聘者登录会话到本设备。 */
export function saveApplicantSession(session: ApplicantSession): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(APPLICANT_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // 存不进也不拦登录：刷新后重新登录。
  }
}

/** 清掉本设备存的应聘者登录会话（退出登录）。 */
export function clearApplicantSession(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(APPLICANT_SESSION_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export interface ApplicantProfileApplication {
  id: number;
  position_id: number;
  position_title: string;
  status: 'pending' | 'approved' | 'rejected' | 'dismissed';
  created_at: string;
}

export interface ApplicantProfile {
  qqEmail: string;
  name: string;
  avatarPath: string | null;
  avatarUrl: string | null;
  applications: ApplicantProfileApplication[];
  currentPositions: string[];
}

/** recruit-applicant-auth 返回的错误串映射成中文，服务端原样中文直接显示。 */
export function describeApplicantAuthError(message: string): string {
  if (!message) return '操作失败，请稍后重试。';
  if (message.startsWith('bad pin: ')) return message.slice('bad pin: '.length);
  if (message.includes('verify_token_invalid')) return '验证已过期，请重新获取验证码。';
  if (message.includes('pin already set')) return '你已经设过专属代码了，可以直接用邮箱和代码登录，忘记代码可以重设。';
  return message;
}

async function invokeApplicantAuth(body: Record<string, unknown> | FormData): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.functions.invoke('recruit-applicant-auth', { body });
  if (error) throw new Error(error.message);
  return (data ?? {}) as Record<string, unknown>;
}

/** 提交聘请成功后设专属代码：凭功能 A 的免码 token 验身份。 */
export async function setApplicantPin(input: { qqEmail: string; pin: string; verifyToken: string }): Promise<void> {
  const data = await invokeApplicantAuth({
    action: 'set_pin',
    qq_email: input.qqEmail,
    pin: input.pin,
    verify_token: input.verifyToken,
  });
  if (data.ok !== true) {
    throw new Error(typeof data.reason === 'string' && data.reason ? data.reason : '设置失败，请稍后重试。');
  }
}

/** QQ 邮箱 + 专属代码登录，成功返回会话（30 天有效）。 */
export async function loginApplicant(input: { qqEmail: string; pin: string }): Promise<ApplicantSession> {
  const data = await invokeApplicantAuth({ action: 'login', qq_email: input.qqEmail, pin: input.pin });
  if (data.ok !== true) {
    throw new Error(typeof data.reason === 'string' && data.reason ? data.reason : '邮箱或代码不正确。');
  }
  return {
    qqEmail: data.qq_email as string,
    sessionToken: data.session_token as string,
    expiresAt: data.expires_at as string,
  };
}

/** 忘记专属代码：往 QQ 邮箱发 6 位重设验证码（purpose pin_reset）。 */
export async function requestApplicantPinResetCode(qqEmail: string): Promise<void> {
  await requestRecruitVerifyCode(qqEmail, 'pin_reset');
}

/** 忘记代码时走验证码重设：先验代码强度再消费码，未设过代码的也能用这条设代码。 */
export async function resetApplicantPin(input: { qqEmail: string; code: string; pin: string }): Promise<void> {
  const data = await invokeApplicantAuth({
    action: 'reset_pin',
    qq_email: input.qqEmail,
    code: input.code,
    pin: input.pin,
  });
  if (data.ok !== true) {
    throw new Error(typeof data.reason === 'string' && data.reason ? data.reason : '重设失败，请稍后重试。');
  }
}

/** 查我的档案：申请列表、现任职位、头像（服务端重验会话）。 */
export async function getApplicantProfile(sessionToken: string): Promise<ApplicantProfile> {
  const data = await invokeApplicantAuth({ action: 'profile', session_token: sessionToken });
  if (data.ok !== true) {
    throw new Error(typeof data.reason === 'string' && data.reason ? data.reason : '登录已过期，请重新登录。');
  }
  return {
    qqEmail: data.qq_email as string,
    name: (data.name as string) ?? '',
    avatarPath: (data.avatar_path as string | null) ?? null,
    avatarUrl: (data.avatar_url as string | null) ?? null,
    applications: (data.applications as ApplicantProfileApplication[]) ?? [],
    currentPositions: (data.current_positions as string[]) ?? [],
  };
}

/** 换头像：JPG/PNG/WebP ≤2MB（前端先按入职照片口径拦一遍，服务端按魔数再验）。 */
export async function updateApplicantAvatar(
  sessionToken: string,
  photo: File,
): Promise<{ avatarPath: string; avatarUrl: string | null }> {
  const form = new FormData();
  form.append('action', 'update_avatar');
  form.append('session_token', sessionToken);
  form.append('photo', photo);
  const data = await invokeApplicantAuth(form);
  if (data.ok !== true) {
    throw new Error(typeof data.reason === 'string' && data.reason ? data.reason : '头像更换失败，请稍后重试。');
  }
  return {
    avatarPath: data.avatar_path as string,
    avatarUrl: (data.avatar_url as string | null) ?? null,
  };
}

// ---------- 本人辞职 ----------
// 个人中心里辞去已担任的职位：本人自愿、立即生效，不用管理员审批。
// 服务端 recruit-resign 凭会话 token 验身份，核对该邮箱在该职位下确有
// 已通过申请（没有就拒绝），名字在 holder_names 里就一并移除，已通过
// 申请改成“已离职”（留档不删），名额随即空出；同时往 admin_audit_logs 记一条。

export interface ResignPositionResult {
  positionId: number;
  positionTitle: string;
  name: string;
  removedFromHolders: boolean;
}

/** 本人辞职：调 recruit-resign，成功返回辞去的职位。 */
export async function resignPosition(input: {
  sessionToken: string;
  positionId: number;
}): Promise<ResignPositionResult> {
  const { data, error } = await supabase.functions.invoke('recruit-resign', {
    body: { session_token: input.sessionToken, position_id: input.positionId },
  });
  if (error) throw new Error(error.message);
  if (!data || data.ok !== true) {
    throw new Error(
      typeof (data as { reason?: unknown })?.reason === 'string' && (data as { reason: string }).reason
        ? (data as { reason: string }).reason
        : '辞职失败，请稍后重试。',
    );
  }
  return {
    positionId: data.position_id as number,
    positionTitle: data.position_title as string,
    name: (data.name as string) ?? '',
    removedFromHolders: (data.removed_from_holders as boolean) ?? false,
  };
}

export function describeResignError(message: string): string {
  if (!message) return '辞职失败，请稍后重试。';
  if (message.includes('not holding this position')) return '你没有担任这个职位。';
  if (message.includes('position not found')) return '这个职位找不到了。';
  if (message.includes('bad position')) return '职位不对，请刷新页面重试。';
  return message;
}
