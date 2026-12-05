import { generateKeyPairSync, privateDecrypt, constants } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { RSAKey } from '../../../../vendor/migu-api-enhanced/src/utils/rsa-bigint';

// test/unit/onlineMusic/miguRsa.test.ts
// Executes the vendored BigInt RSA replacement itself (the module the login
// flows import), instead of re-deriving its construction inline.

describe('Migu BigInt RSA replacement', () => {
    it('encrypts with PKCS#1 v1.5 padding that a real private key opens', () => {
        const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 1024 });
        const jwk = publicKey.export({ format: 'jwk' });
        const modulusHex = Buffer.from(jwk.n!, 'base64url').toString('hex');
        const exponentHex = Buffer.from(jwk.e!, 'base64url').toString('hex');
        const rsa = new RSAKey();
        rsa.setPublic(modulusHex, exponentHex);
        const cipherHex = rsa.encrypt('13800000000');
        expect(cipherHex).toMatch(/^[0-9a-f]{256}$/);
        const decrypted = privateDecrypt(
            { key: privateKey, padding: constants.RSA_PKCS1_PADDING },
            Buffer.from(cipherHex!, 'hex'),
        );
        expect(decrypted.toString('utf8')).toBe('13800000000');
    });

    it('accepts the leading 00 pad byte upstream moduli carry', () => {
        const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 1024 });
        const jwk = publicKey.export({ format: 'jwk' });
        const modulusHex = `00${Buffer.from(jwk.n!, 'base64url').toString('hex')}`;
        const exponentHex = Buffer.from(jwk.e!, 'base64url').toString('hex');
        const rsa = new RSAKey();
        rsa.setPublic(modulusHex, exponentHex);
        const cipherHex = rsa.encrypt('password-with-symbols!@#');
        const decrypted = privateDecrypt(
            { key: privateKey, padding: constants.RSA_PKCS1_PADDING },
            Buffer.from(cipherHex!, 'hex'),
        );
        expect(decrypted.toString('utf8')).toBe('password-with-symbols!@#');
    });

    it('refuses messages that cannot fit the padding', () => {
        const rsa = new RSAKey();
        rsa.setPublic('c0ffee', '10001');
        expect(rsa.encrypt('13800000000')).toBeNull();
    });
});
