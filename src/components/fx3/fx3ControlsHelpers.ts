/**
 * 第三轮批次2控件组纯函数助手：Disclosure 展开状态 / MultiStepLoader 阶段映射 /
 * HoverBorderGradient 光晕强度 / FileUpload 文件分区。全部无副作用，供单测与组件共用。
 */

/* ---------------- Disclosure（132） ---------------- */

/**
 * 折叠面板单开切换：点已开的那个收起，点别的换开那个。
 * 与设置页原有 `old === panel ? null : panel` 语义一致，只是抽成纯函数复用。
 */
export function toggleDisclosureKey<T extends string>(current: T | null, key: T): T | null {
  return current === key ? null : key;
}

/** 折叠箭头旋转角（度）：收起朝右 0°，展开顺时针转到朝下 90°。 */
export function disclosureChevronDeg(open: boolean): number {
  return open ? 90 : 0;
}

/**
 * 展开/收起动画时长（毫秒）：展开 300、收起 240（DESIGN §6 面板 200–320ms 区间）；
 * 减动效时压到 60ms，只保留状态可辨识的极短过渡，不直接瞬切。
 */
export function disclosureDurationMs(open: boolean, reduceMotion: boolean): number {
  if (reduceMotion) return 60;
  return open ? 300 : 240;
}

/* ---------------- MultiStepLoader（160） ---------------- */

/** 相册上传阶段：与 AlbumDetail 现有 await 边界一一对应，不新增上传步骤。 */
export type AlbumUploadPhase = 'idle' | 'prepare' | 'compress' | 'upload' | 'save' | 'done';

/** 相册上传五步文案（选图后准备 → 压缩 → 上传 → 保存记录 → 完成）。 */
export const ALBUM_UPLOAD_STEPS = ['准备照片', '压缩图片', '上传照片', '保存到相册', '完成'] as const;

/** 阶段 → 当前步下标（0 起）；idle 视为停在第一步（组件只在 busy 时挂载）。 */
export function albumUploadStepIndex(phase: AlbumUploadPhase): number {
  switch (phase) {
    case 'prepare': return 0;
    case 'compress': return 1;
    case 'upload': return 2;
    case 'save': return 3;
    case 'done': return 4;
    default: return 0;
  }
}

export interface AlbumUploadProgressInput {
  phase: AlbumUploadPhase;
  /** 当前文件下标（0 起） */
  fileIndex: number;
  /** 本批文件总数 */
  fileTotal: number;
  /** 当前文件上传百分比 0–100（uploadWithProgress 回调值） */
  filePct: number;
}

/**
 * 单张文件在本批内的完成比例（0–1）：准备 0、压缩 0.05、上传按 pct 线性占 0.05–0.95、
 * 保存 0.98、完成 1。压缩/保存没有真实百分比，用阶段权重近似，上传段用真实 pct。
 */
export function albumFileProgress(phase: AlbumUploadPhase, filePct: number): number {
  const pct = Number.isFinite(filePct) ? Math.min(100, Math.max(0, filePct)) : 0;
  switch (phase) {
    case 'compress': return 0.05;
    case 'upload': return 0.05 + 0.9 * (pct / 100);
    case 'save': return 0.98;
    case 'done': return 1;
    default: return 0;
  }
}

/** 整批上传总进度 0–1：已完成文件整份计入 + 当前文件阶段比例；done 恒为 1。 */
export function albumUploadOverallProgress(input: AlbumUploadProgressInput): number {
  if (input.phase === 'done') return 1;
  const total = Number.isFinite(input.fileTotal) ? Math.max(0, Math.floor(input.fileTotal)) : 0;
  if (total <= 0) return 0;
  const index = Number.isFinite(input.fileIndex) ? Math.min(total - 1, Math.max(0, Math.floor(input.fileIndex))) : 0;
  const value = (index + albumFileProgress(input.phase, input.filePct)) / total;
  return Math.min(1, Math.max(0, value));
}

/** 进度条填充比例夹紧到 0–1（transform: scaleX 用），非法值按 0。 */
export function multiStepBarScale(progress: number): number {
  if (!Number.isFinite(progress)) return 0;
  return Math.min(1, Math.max(0, progress));
}

/* ---------------- HoverBorderGradient（172） ---------------- */

export interface HoverBorderGlowInput {
  hovered: boolean;
  pressed: boolean;
  focused: boolean;
}

/**
 * 边框渐变光晕强度 0–1：静息 0.35（触屏无 hover 也常驻微光），
 * hover/聚焦升到 0.75，按压升到 1（触屏等价反馈），按压优先于 hover。
 */
export function hoverBorderGlowIntensity(input: HoverBorderGlowInput): number {
  if (input.pressed) return 1;
  if (input.hovered || input.focused) return 0.75;
  return 0.35;
}

/* ---------------- FileUpload（183） ---------------- */

/** 最小文件形状：分区判定只看 name/type/size，单测可传普通对象。 */
export interface AlbumFileLike {
  name: string;
  type: string;
  size: number;
}

/**
 * 相册图片判定：与 AlbumDetail 原有 `f.type.startsWith('image/')` 完全一致。
 * 真正的格式白名单仍由 media.uploadMediaWithProgress 在上传时兜底校验，这里不放宽也不收紧。
 */
export function isAlbumImageType(type: string): boolean {
  return typeof type === 'string' && type.startsWith('image/');
}

export interface AlbumFilePartition<T extends AlbumFileLike> {
  accepted: T[];
  rejected: T[];
}

/** 把一批文件按相册图片规则分区（保持原顺序）：accepted 进上传，rejected 只在预览里标“已跳过”。 */
export function partitionAlbumFiles<T extends AlbumFileLike>(files: readonly T[]): AlbumFilePartition<T> {
  const accepted: T[] = [];
  const rejected: T[] = [];
  for (const file of files) {
    if (isAlbumImageType(file.type)) accepted.push(file);
    else rejected.push(file);
  }
  return { accepted, rejected };
}

/** 浏览器能直接 <img> 预览的图片类型；HEIC 等不能解码的类型在预览里只显示文件 chip。 */
const PREVIEWABLE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

export function canPreviewImageType(type: string): boolean {
  return PREVIEWABLE_IMAGE_TYPES.has(type);
}

/** 文件大小文案：B / KB / MB 一位小数；非法或负数按 0 B。 */
export function formatFileSize(bytes: number): string {
  const value = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (value < 1024) return `${Math.round(value)} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}
