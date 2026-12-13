// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { thumbPathFor } from './media';

// 小图路径约定：原图与小图同桶同目录，只改文件名后缀；
// 展示层按此约定拼小图地址，旧图无小图时回落原图。
describe('thumbPathFor', () => {
  it('头像原图派生 _128 小图', () => {
    expect(thumbPathFor('abc-uid/550e8400-1234-4abc-8def-1234567890ab.jpg', '128'))
      .toBe('abc-uid/550e8400-1234-4abc-8def-1234567890ab_128.jpg');
  });

  it('照片原图派生 _480 小图', () => {
    expect(thumbPathFor('love/550e8400-1234-4abc-8def-1234567890ab.jpg', '480'))
      .toBe('love/550e8400-1234-4abc-8def-1234567890ab_480.jpg');
  });

  it('无扩展名直接加后缀', () => {
    expect(thumbPathFor('uid/photo', '480')).toBe('uid/photo_480.jpg');
  });

  it('GIF 动图不派生小图（canvas 会压成静帧）', () => {
    expect(thumbPathFor('uid/anim.gif', '480')).toBeNull();
  });

  it('视频不派生小图', () => {
    expect(thumbPathFor('uid/clip.mp4', '480')).toBeNull();
    expect(thumbPathFor('uid/clip.webm', '480')).toBeNull();
  });

  it('绝对 URL 与空路径不派生', () => {
    expect(thumbPathFor('https://qianzhi.pw/x-avatar.png', '128')).toBeNull();
    expect(thumbPathFor(null, '128')).toBeNull();
    expect(thumbPathFor(undefined, '128')).toBeNull();
  });
});
