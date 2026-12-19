// Android 原生版（Compose）发布管理的数据层。
//
// 后端：native_app_releases 表 + 8 个 native_app_* 镜像键（见迁移
// supabase/migrations/20261219132407_native_app_releases.sql）。
// 发布走 admin_publish_native_app_release()、历史走
// admin_list_native_app_releases()，权限由函数内的 my_role() 检查，
// 前端只做展示与调用，不写死管理员名单。
// 客户端不直读 native_app_releases 表（RLS 零策略），镜像键只对管理
// 员会话可读（与 app_* / admin_app_* 键同款口径）。

export const NATIVE_APP_SETTINGS_KEYS = [
  'native_app_version_name',
  'native_app_version_code',
  'native_app_apk_url',
  'native_app_update_notes',
  'native_app_force_update',
  'native_app_min_code',
  'native_app_sha256',
  'native_app_file_size',
] as const;

export interface NativeAppRelease {
  id: number;
  version_name: string;
  version_code: number;
  apk_url: string;
  update_notes: string;
  force_update: boolean;
  min_code: number;
  apk_sha256: string;
  file_size_bytes: number;
  published_at: string;
}

export interface NativeReleaseFormInput {
  versionName: string;
  versionCodeText: string;
  apkUrl: string;
  updateNotes: string;
  forceUpdate: boolean;
  minCodeText: string;
  apkSha256: string;
  fileSizeText: string;
}

/** SHA-256 统一成小写去空格后的形式，与后端校验口径一致。 */
export function normalizeSha256(raw: string): string {
  return (raw ?? '').trim().toLowerCase();
}

export function isValidSha256(raw: string): boolean {
  return /^[0-9a-f]{64}$/.test(normalizeSha256(raw));
}

/** 文件大小展示：B / KB / MB 两档，保留一位小数去尾零。 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(/\.0$/, '')} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`;
}

/**
 * 前端校验，与 admin_publish_native_app_release() 的后端校验逐项对齐：
 * 名字 1–40 字；序号为大于当前镜像值的正整数；APK 地址 HTTPS 且 ≤1000 字；
 * 最低序号在 0 到新序号之间；说明 ≤4000 字；SHA-256 为 64 位十六进制；
 * 文件大小为大于 0 的整数。返回第一条错误文案，通过返回 null。
 */
export function validateNativeReleaseForm(
  input: NativeReleaseFormInput,
  currentCode: number,
): string | null {
  const name = (input.versionName ?? '').trim();
  if (!name || name.length > 40) return '请填写 1～40 个字符的版本名称。';
  if (!/^\d+$/.test((input.versionCodeText ?? '').trim())) return '新版本序号必须是大于当前版本的正整数。';
  const code = Number(input.versionCodeText.trim());
  if (!Number.isSafeInteger(code) || code <= currentCode) return '新版本序号必须是大于当前版本的正整数。';
  const url = (input.apkUrl ?? '').trim();
  if (!/^https:\/\//i.test(url) || url.length > 1000) return '安装包地址必须使用 HTTPS。';
  const minCodeText = (input.minCodeText ?? '').trim();
  if (!/^\d+$/.test(minCodeText)) return '最低可用序号必须是 0 到新版本序号之间的整数。';
  const minCode = Number(minCodeText);
  if (!Number.isSafeInteger(minCode) || minCode < 0 || minCode > code) return '最低可用序号必须是 0 到新版本序号之间的整数。';
  if ((input.updateNotes ?? '').length > 4000) return '更新说明不能超过 4000 个字符。';
  if (!isValidSha256(input.apkSha256 ?? '')) return 'SHA-256 必须是 64 位十六进制字符（0–9、a–f）。';
  if (!/^\d+$/.test((input.fileSizeText ?? '').trim())) return '文件大小必须是大于 0 的整数（字节）。';
  const fileSize = Number(input.fileSizeText.trim());
  if (!Number.isSafeInteger(fileSize) || fileSize <= 0) return '文件大小必须是大于 0 的整数（字节）。';
  return null;
}
