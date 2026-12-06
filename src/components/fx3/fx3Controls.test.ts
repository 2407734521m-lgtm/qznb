import { describe, expect, it } from 'vitest';
import {
  ALBUM_UPLOAD_STEPS,
  albumFileProgress,
  albumUploadOverallProgress,
  albumUploadStepIndex,
  canPreviewImageType,
  disclosureChevronDeg,
  disclosureDurationMs,
  formatFileSize,
  hoverBorderGlowIntensity,
  isAlbumImageType,
  multiStepBarScale,
  partitionAlbumFiles,
  toggleDisclosureKey,
} from './fx3ControlsHelpers';

describe('toggleDisclosureKey（折叠单开切换）', () => {
  it('点未开的面板打开它', () => {
    expect(toggleDisclosureKey(null, 'font')).toBe('font');
    expect(toggleDisclosureKey('font', 'chat')).toBe('chat');
  });

  it('点已开的面板收起', () => {
    expect(toggleDisclosureKey('font', 'font')).toBeNull();
  });
});

describe('disclosureChevronDeg / disclosureDurationMs（箭头与时长）', () => {
  it('收起 0°、展开 90°', () => {
    expect(disclosureChevronDeg(false)).toBe(0);
    expect(disclosureChevronDeg(true)).toBe(90);
  });

  it('展开 300ms、收起 240ms，落在 DESIGN 面板区间', () => {
    expect(disclosureDurationMs(true, false)).toBe(300);
    expect(disclosureDurationMs(false, false)).toBe(240);
  });

  it('减动效压到 60ms', () => {
    expect(disclosureDurationMs(true, true)).toBe(60);
    expect(disclosureDurationMs(false, true)).toBe(60);
  });
});

describe('albumUploadStepIndex（上传阶段映射）', () => {
  it('五阶段与五步文案一一对应', () => {
    expect(ALBUM_UPLOAD_STEPS).toHaveLength(5);
    expect(albumUploadStepIndex('prepare')).toBe(0);
    expect(albumUploadStepIndex('compress')).toBe(1);
    expect(albumUploadStepIndex('upload')).toBe(2);
    expect(albumUploadStepIndex('save')).toBe(3);
    expect(albumUploadStepIndex('done')).toBe(4);
  });

  it('idle 停在第一步', () => {
    expect(albumUploadStepIndex('idle')).toBe(0);
  });
});

describe('albumFileProgress（单张阶段比例）', () => {
  it('准备 0、压缩 0.05、保存 0.98、完成 1', () => {
    expect(albumFileProgress('prepare', 0)).toBe(0);
    expect(albumFileProgress('compress', 0)).toBe(0.05);
    expect(albumFileProgress('save', 100)).toBe(0.98);
    expect(albumFileProgress('done', 100)).toBe(1);
  });

  it('上传段按真实 pct 线性走 0.05–0.95', () => {
    expect(albumFileProgress('upload', 0)).toBeCloseTo(0.05);
    expect(albumFileProgress('upload', 50)).toBeCloseTo(0.5);
    expect(albumFileProgress('upload', 100)).toBeCloseTo(0.95);
  });

  it('pct 越界与非法值夹紧', () => {
    expect(albumFileProgress('upload', 140)).toBeCloseTo(0.95);
    expect(albumFileProgress('upload', -20)).toBeCloseTo(0.05);
    expect(albumFileProgress('upload', Number.NaN)).toBeCloseTo(0.05);
  });
});

describe('albumUploadOverallProgress（整批总进度）', () => {
  it('单张上传一半约 50%', () => {
    expect(albumUploadOverallProgress({ phase: 'upload', fileIndex: 0, fileTotal: 1, filePct: 50 })).toBeCloseTo(0.5);
  });

  it('多张时已完成文件整份计入', () => {
    // 第 3/4 张上传到 50%：(2 + 0.5) / 4
    expect(albumUploadOverallProgress({ phase: 'upload', fileIndex: 2, fileTotal: 4, filePct: 50 })).toBeCloseTo(0.625);
    // 第 2/4 张刚开始压缩：(1 + 0.05) / 4
    expect(albumUploadOverallProgress({ phase: 'compress', fileIndex: 1, fileTotal: 4, filePct: 0 })).toBeCloseTo(0.2625);
  });

  it('done 恒为 1，总数 0 为 0，下标越界夹紧', () => {
    expect(albumUploadOverallProgress({ phase: 'done', fileIndex: 0, fileTotal: 3, filePct: 0 })).toBe(1);
    expect(albumUploadOverallProgress({ phase: 'upload', fileIndex: 0, fileTotal: 0, filePct: 50 })).toBe(0);
    expect(albumUploadOverallProgress({ phase: 'save', fileIndex: 99, fileTotal: 2, filePct: 100 })).toBeCloseTo((1 + 0.98) / 2);
  });
});

describe('multiStepBarScale（进度条夹紧）', () => {
  it('0–1 原样，越界夹紧，非法值 0', () => {
    expect(multiStepBarScale(0.4)).toBe(0.4);
    expect(multiStepBarScale(1.4)).toBe(1);
    expect(multiStepBarScale(-0.2)).toBe(0);
    expect(multiStepBarScale(Number.NaN)).toBe(0);
  });
});

describe('hoverBorderGlowIntensity（光晕强度）', () => {
  it('静息常驻微光 0.35（触屏无 hover 也有）', () => {
    expect(hoverBorderGlowIntensity({ hovered: false, pressed: false, focused: false })).toBe(0.35);
  });

  it('hover/聚焦 0.75，按压 1 且按压优先', () => {
    expect(hoverBorderGlowIntensity({ hovered: true, pressed: false, focused: false })).toBe(0.75);
    expect(hoverBorderGlowIntensity({ hovered: false, pressed: false, focused: true })).toBe(0.75);
    expect(hoverBorderGlowIntensity({ hovered: true, pressed: true, focused: false })).toBe(1);
    expect(hoverBorderGlowIntensity({ hovered: false, pressed: true, focused: false })).toBe(1);
  });
});

describe('isAlbumImageType / partitionAlbumFiles（上传分区，与原 image/ 规则一致）', () => {
  it('image/* 接受，其余拒绝', () => {
    expect(isAlbumImageType('image/jpeg')).toBe(true);
    expect(isAlbumImageType('image/heic')).toBe(true);
    expect(isAlbumImageType('video/mp4')).toBe(false);
    expect(isAlbumImageType('')).toBe(false);
  });

  it('分区保持原顺序', () => {
    const files = [
      { name: 'a.jpg', type: 'image/jpeg', size: 10 },
      { name: 'b.mp4', type: 'video/mp4', size: 20 },
      { name: 'c.png', type: 'image/png', size: 30 },
      { name: 'd.txt', type: 'text/plain', size: 40 },
    ];
    const { accepted, rejected } = partitionAlbumFiles(files);
    expect(accepted.map(f => f.name)).toEqual(['a.jpg', 'c.png']);
    expect(rejected.map(f => f.name)).toEqual(['b.mp4', 'd.txt']);
  });

  it('空批次分区为空', () => {
    expect(partitionAlbumFiles([])).toEqual({ accepted: [], rejected: [] });
  });
});

describe('canPreviewImageType（缩略图可解码判定）', () => {
  it('常见网页图片可预览，HEIC 不可', () => {
    expect(canPreviewImageType('image/jpeg')).toBe(true);
    expect(canPreviewImageType('image/webp')).toBe(true);
    expect(canPreviewImageType('image/avif')).toBe(true);
    expect(canPreviewImageType('image/heic')).toBe(false);
    expect(canPreviewImageType('video/mp4')).toBe(false);
  });
});

describe('formatFileSize（大小文案）', () => {
  it('B / KB / MB 分档', () => {
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(2048)).toBe('2.0 KB');
    expect(formatFileSize(1536 * 1024)).toBe('1.5 MB');
  });

  it('非法值按 0 B', () => {
    expect(formatFileSize(0)).toBe('0 B');
    expect(formatFileSize(-5)).toBe('0 B');
    expect(formatFileSize(Number.NaN)).toBe('0 B');
  });
});
