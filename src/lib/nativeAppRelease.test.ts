import { describe, expect, it } from 'vitest';
import {
  formatFileSize,
  isValidSha256,
  normalizeSha256,
  validateNativeReleaseForm,
  type NativeReleaseFormInput,
} from './nativeAppRelease';

const BASE: NativeReleaseFormInput = {
  versionName: '1.0',
  versionCodeText: '2',
  apkUrl: 'https://qianzhi.pw/app/qingchun-dangan-native.apk',
  updateNotes: '首个原生版。',
  forceUpdate: false,
  minCodeText: '0',
  apkSha256: 'a'.repeat(64),
  fileSizeText: '17825792',
};

describe('validateNativeReleaseForm', () => {
  it('accepts a valid form', () => {
    expect(validateNativeReleaseForm(BASE, 1)).toBeNull();
  });

  it('accepts uppercase sha256 (backend lowercases it)', () => {
    expect(validateNativeReleaseForm({ ...BASE, apkSha256: 'A'.repeat(64) }, 1)).toBeNull();
  });

  it('rejects a version code not greater than the current one', () => {
    expect(validateNativeReleaseForm(BASE, 2)).toBe('新版本序号必须是大于当前版本的正整数。');
    expect(validateNativeReleaseForm({ ...BASE, versionCodeText: '0' }, 0)).toBe('新版本序号必须是大于当前版本的正整数。');
  });

  it('rejects a bad version name', () => {
    expect(validateNativeReleaseForm({ ...BASE, versionName: '' }, 1)).toBe('请填写 1～40 个字符的版本名称。');
    expect(validateNativeReleaseForm({ ...BASE, versionName: 'x'.repeat(41) }, 1)).toBe('请填写 1～40 个字符的版本名称。');
  });

  it('rejects a non-https apk url', () => {
    expect(validateNativeReleaseForm({ ...BASE, apkUrl: 'http://example.com/a.apk' }, 1)).toBe('安装包地址必须使用 HTTPS。');
  });

  it('rejects min_code above the new version code', () => {
    expect(validateNativeReleaseForm({ ...BASE, minCodeText: '3' }, 1)).toBe('最低可用序号必须是 0 到新版本序号之间的整数。');
  });

  it('rejects a short or non-hex sha256', () => {
    expect(validateNativeReleaseForm({ ...BASE, apkSha256: 'abc' }, 1)).toBe('SHA-256 必须是 64 位十六进制字符（0–9、a–f）。');
    expect(validateNativeReleaseForm({ ...BASE, apkSha256: 'g'.repeat(64) }, 1)).toBe('SHA-256 必须是 64 位十六进制字符（0–9、a–f）。');
  });

  it('rejects a non-positive file size', () => {
    expect(validateNativeReleaseForm({ ...BASE, fileSizeText: '0' }, 1)).toBe('文件大小必须是大于 0 的整数（字节）。');
    expect(validateNativeReleaseForm({ ...BASE, fileSizeText: '' }, 1)).toBe('文件大小必须是大于 0 的整数（字节）。');
  });

  it('rejects overlong update notes', () => {
    expect(validateNativeReleaseForm({ ...BASE, updateNotes: 'x'.repeat(4001) }, 1)).toBe('更新说明不能超过 4000 个字符。');
  });
});

describe('sha256 helpers', () => {
  it('normalizes case and whitespace', () => {
    expect(normalizeSha256('  AB12 ')).toBe('ab12');
    expect(isValidSha256('F'.repeat(64))).toBe(true);
    expect(isValidSha256('f'.repeat(63))).toBe(false);
  });
});

describe('formatFileSize', () => {
  it('formats bytes, KB and MB', () => {
    expect(formatFileSize(0)).toBe('—');
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(2048)).toBe('2 KB');
    expect(formatFileSize(17825792)).toBe('17 MB');
  });
});
