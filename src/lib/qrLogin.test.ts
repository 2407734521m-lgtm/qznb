// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  base64UrlEncode,
  buildQrApproveUrl,
  generatePkcePair,
  isValidCodeChallenge,
  isValidCodeVerifier,
  isValidQrAuthCode,
  isValidQrRequestId,
  parseQrApproveReqId,
  sha256Base64Url,
  QR_LOGIN_APPROVE_PATH,
} from './qrLogin';

describe('qrLogin helpers', () => {
  it('请求 id 只认标准 uuid', () => {
    expect(isValidQrRequestId('11111111-1111-4111-8111-111111111111')).toBe(true);
    expect(isValidQrRequestId('not-a-uuid')).toBe(false);
    expect(isValidQrRequestId('')).toBe(false);
    expect(isValidQrRequestId(null)).toBe(false);
    expect(isValidQrRequestId(123)).toBe(false);
  });

  it('授权码 / challenge / verifier 只认 43 位 base64url', () => {
    const good = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
    expect(isValidQrAuthCode(good)).toBe(true);
    expect(isValidCodeChallenge(good)).toBe(true);
    expect(isValidCodeVerifier(good)).toBe(true);
    expect(isValidQrAuthCode('short')).toBe(false);
    expect(isValidQrAuthCode('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw+cM')).toBe(false);
    expect(isValidQrAuthCode('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM=')).toBe(false);
  });

  it('扫码地址拼成 HashRouter 确认页地址', () => {
    expect(buildQrApproveUrl('https://qianzhi.pw', '11111111-1111-4111-8111-111111111111'))
      .toBe('https://qianzhi.pw/#/auth/qr-approve?req=11111111-1111-4111-8111-111111111111');
    expect(buildQrApproveUrl('https://qianzhi.pw/', '11111111-1111-4111-8111-111111111111'))
      .toBe('https://qianzhi.pw/#/auth/qr-approve?req=11111111-1111-4111-8111-111111111111');
    expect(QR_LOGIN_APPROVE_PATH).toBe('/auth/qr-approve');
  });

  it('确认页只认合法的 req 参数', () => {
    expect(parseQrApproveReqId('?req=11111111-1111-4111-8111-111111111111'))
      .toBe('11111111-1111-4111-8111-111111111111');
    expect(parseQrApproveReqId('req=11111111-1111-4111-8111-111111111111'))
      .toBe('11111111-1111-4111-8111-111111111111');
    expect(parseQrApproveReqId('?req=bogus')).toBe(null);
    expect(parseQrApproveReqId('?foo=1')).toBe(null);
    expect(parseQrApproveReqId('')).toBe(null);
  });

  it('base64url 编码不带 + / =', () => {
    expect(base64UrlEncode(new Uint8Array([0xfb, 0xff, 0xfe]))).toBe('-__-');
    expect(base64UrlEncode(new Uint8Array([]))).toBe('');
  });

  it('PKCE challenge 是 RFC 7636 附录 B 的已知向量', async () => {
    // verifier dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk
    // → challenge E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM
    expect(await sha256Base64Url('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'))
      .toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('生成的 PKCE 对自洽：challenge 就是 verifier 的 SHA-256', async () => {
    const { verifier, challenge } = await generatePkcePair();
    expect(isValidCodeVerifier(verifier)).toBe(true);
    expect(isValidCodeChallenge(challenge)).toBe(true);
    expect(verifier).not.toBe(challenge);
    expect(await sha256Base64Url(verifier)).toBe(challenge);
    const again = await generatePkcePair();
    expect(again.verifier).not.toBe(verifier);
  });
});
